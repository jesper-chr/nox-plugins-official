// A copy from Nox, made by a script. Don't change it here: Nox goes by its own. SHA-256 of the lines below: f011f565978fefcf75defbb5ce87b95607d4712e93d0b7d7ba07d8f63e0e613f
// The websites that a plugin can read through Nox: what a plugin.json says about one, which addresses it may ask for, in
// which headers a token may go, and where the user makes one. Our server does the asking (src/server/logins.ts), so a token
// never reaches a plugin.

/** How a website wants to get the token. `none`: it needs no login. */
export type LoginKind = 'bearer' | 'none' | { header: string }

/**
 * Only headers that are made for a token. A website could take another for something else, or repeat it in its answer. Those on
 * the second line are each for one website that wants its own.
 */
export const LOGIN_HEADERS = [
  'Authorization', 'Api-Key', 'X-Api-Key', 'X-Api-Token', 'X-Auth-Token', 'X-Access-Token',
  'X-Figma-Token', 'X-Goog-Api-Key', 'X-Redmine-API-Key', 'X-Rollbar-Access-Token', 'X-Shopify-Access-Token',
]

/** With our own spelling of the header, because capitals make no difference in one. Null for anything that is no kind of login. */
export function loginKindIn(value: unknown): LoginKind | null {
  if (value === 'bearer' || value === 'none') return value
  const { header } = (value ?? {}) as { header?: unknown }
  const known = LOGIN_HEADERS.find((name) => typeof header === 'string' && name.toLowerCase() === header.toLowerCase())
  return known === undefined ? null : { header: known }
}

/** Both from `loginKindIn`. `kept` is null for a token of which nobody knows the kind, and that is never the same. */
export const isSameKind = (kept: LoginKind | null, wanted: LoginKind): boolean => JSON.stringify(kept) === JSON.stringify(wanted)

/** One of the `connections` in a plugin.json. */
export interface Site {
  /** What the plugin calls it in `nox.get`. */
  name: string
  host: string
  /** The user may fill in the address of their own server in place of `host`. */
  ownServer: boolean
  login: LoginKind
  /** An address that only answers when the login works. Null when the author named none. */
  test: string | null
  /** Where the user makes a token. Null when the author named no page. */
  help: string | null
}

/** A website that Nox knows, so that its author has to say nothing about its login. */
interface Service {
  title: string
  /** What comes before every path. */
  api: (host: string) => string
  /** What every path starts with: the rest of the website is not made for programs. */
  start: string
  test: string
  /** Fills in the form for a token that can only read. */
  tokenPage: (host: string) => string
  /** What the user still has to do there. */
  hint: string
}

const SERVICES: Record<string, Service> = {
  'github.com': {
    title: 'GitHub',
    api: (host) => (host === 'github.com' ? 'https://api.github.com' : `https://${host}/api/v3`),
    start: '/',
    test: '/user',
    tokenPage: (host) => `https://${host}/settings/personal-access-tokens/new?name=Nox&actions=read`,
    hint: 'Under “Repository access” choose which repositories plugins may read.',
  },
  'gitlab.com': {
    title: 'GitLab',
    api: (host) => `https://${host}`,
    start: '/api/v4/',
    test: '/api/v4/personal_access_tokens/self',
    tokenPage: (host) => `https://${host}/-/user_settings/personal_access_tokens?name=Nox&scopes=read_api`,
    hint: 'The form is filled in already: it can only read.',
  },
}

/** Only for the website itself. A name below it, such as api.github.com, is a server with addresses of its own. */
const serviceAt = (asked: string): Service | null => (Object.hasOwn(SERVICES, asked) ? SERVICES[asked]! : null)

/** By whole names: notgithub.com is not GitHub, and neither is me.github.io, which anybody can have. Null when Nox doesn't know it. */
const domainOf = (host: string): string | null => Object.keys(SERVICES).find((domain) => `.${host}`.endsWith(`.${domain}`)) ?? null

/** Also for a name below it, which takes the same tokens. */
const ownerOf = (asked: string): Service | null => serviceAt(domainOf(asked) ?? '')

/** Whether Nox knows whose website this is, and what that does with what it is asked. `asked` is the host in plugin.json. */
export const isKnownSite = (asked: string): boolean => domainOf(asked) !== null

/** The same, but not for a name below it: then Nox also knows its addresses and its test. */
export const isMainSite = (asked: string): boolean => serviceAt(asked) !== null

/** What to call it when the user has to fill in the address of their own. */
export const siteTitle = (asked: string): string => ownerOf(asked)?.title ?? asked

export const tokenHint = (asked: string): string => ownerOf(asked)?.hint ?? 'Make one that can only read, if the website lets you choose.'

/** The host that is in use, and what plugin.json asked for: that says which kind of website it is. */
export interface SiteAddress {
  asked: string
  host: string
}

/** On the website itself, also for a name below it. */
export const tokenPage = ({ asked, host, help }: SiteAddress & Pick<Site, 'help'>): string | null => ownerOf(asked)?.tokenPage(domainOf(host) ?? host) ?? help

export const testPath = ({ asked, test }: SiteAddress & Pick<Site, 'test'>): string | null => serviceAt(asked)?.test ?? test

/** Without spaces, a fragment or a backslash: not everything reads an address with those in the same way. */
export function isSitePath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2000 && /^\/(?!\/)[\x21-\x7e]*$/.test(value) && !/[\\#]/.test(value)
}

/** The full address of a path. Null for one that leaves the part of the website that is made for programs. */
export function apiAddress(site: SiteAddress, path: string): string | null {
  const base = serviceAt(site.asked)?.api(site.host) ?? `https://${site.host}`
  return isSitePath(path) && isApiAddress(site, base + path) ? new URL(base + path).href : null
}

/** Also for where a website sends us on to. */
export function isApiAddress(site: SiteAddress, address: string): boolean {
  if (!URL.canParse(address)) return false
  const service = serviceAt(site.asked)
  const start = new URL((service?.api(site.host) ?? `https://${site.host}`) + (service?.start ?? '/'))
  // Parsed, so this looks at the address that is really asked.
  const { origin, pathname, username, password } = new URL(address)
  return origin === start.origin && pathname.startsWith(start.pathname) && username === '' && password === ''
}

/** A name on the internet, for an author to put in plugin.json: no address in numbers, no port, nothing on this PC. */
export function isPublicHost(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(value)
    && !/\.(?:localhost|local|internal|lan|home|test|invalid)$/.test(value)
}

/** The host in what the user typed or pasted, which can be a whole address. Null when there is none, or it isn't https. */
export function hostIn(typed: string): string | null {
  const text = typed.trim()
  const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`
  if (text === '' || /\s/.test(text) || !URL.canParse(address)) return null
  const { protocol, host, username } = new URL(address)
  return protocol === 'https:' && host !== '' && username === '' ? host : null
}

/** What a token can look like. Anything else would break the header that it goes in. */
export const isToken = (value: unknown): value is string => typeof value === 'string' && /^[\x21-\x7e]{1,4096}$/.test(value)
