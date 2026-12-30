// A copy from Nox, made by a script. Don't change it here: Nox goes by its own. SHA-256 of the lines below: 64b63980f094399686a110f7f4110bd463fba2d7d743e10d6d1b7223802630e5
// What a plugin's plugin.json may say. It comes from somebody we don't know, so nothing in it is taken for granted.
import { parseTheme, type ThemeColors } from './theme.ts'
import { isKnownSite, isMainSite, isPublicHost, isSitePath, LOGIN_HEADERS, loginKindIn, type Site } from './websites.ts'

/** The newest version of `nox` and its lists that this Nox has. Those of 1 are in plugin-api.ts. */
const API = 1
/** The oldest one that still works. It stays where it is when API goes up, or the plugins that are there would all be refused. */
const OLDEST_API = 1
/** An id becomes a part of addresses, folder names and pane names. */
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/
/** Of a connection. */
const SITE_NAME = /^[a-z0-9][a-z0-9-]{0,29}$/
/** More would make a card that nobody reads. */
const MAX_SITES = 5
/** Of the situations that its example can show. They stand beside each other above the panel. */
const MAX_EXAMPLES = 5
/** What a plugin can ask for, in the words that the user reads before allowing it. What each of them gives is in actions.ts. */
export const PERMISSIONS = {
  sessions: 'See the names, folders and activity of your Claude sessions and agents',
  shells: 'See your running commands in full, with their folders and ports. They can contain passwords',
  system: 'See how busy your PC is',
  open: 'Open a Claude session, or a port in your browser',
  repository: 'See the name and branch of your repository, not its files',
  show: 'Open its panel by itself',
  storage: 'Save its own data, hidden from other plugins',
  todos: 'Receive to-dos that Claude adds, with the name of the session',
} as const

export type Permission = keyof typeof PERMISSIONS

/** Where a plugin can say that it works, in the words that the user reads. Nox itself doesn't run on macOS yet. */
export const PLATFORMS = { windows: 'Windows', wsl: 'WSL', linux: 'Linux', macos: 'macOS' } as const

export type PlatformName = keyof typeof PLATFORMS

/** Would break a line, or turn the text around it the other way (bidi). */
const HIDDEN = /[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u

export interface Manifest {
  id: string
  name: string
  /** Can be empty. */
  description: string
  version: string
  /** At least one, in the order of PLATFORMS. */
  platforms: PlatformName[]
  permissions: Permission[]
  /** The websites that it wants to read. */
  sites: Site[]
  /** The names of the situations that its example.js has, for Settings. */
  examples: string[]
  /** Null for a plugin with a panel. A theme has nothing else, so it runs no code and asks for nothing. */
  theme: ThemeColors | null
}

/** In words for its author. */
export interface Problem {
  problem: string
}

export const isLine = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() === value && value !== '' && value.length <= max && !HIDDEN.test(value)

export const isPluginName = (value: unknown): value is string => isLine(value, 50)

export function parseManifest(text: string): Manifest | Problem {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    return { problem: `plugin.json is not valid JSON: ${(error as Error).message}` }
  }
  if (typeof value !== 'object' || value === null) return { problem: 'plugin.json has to be an object: { … }' }
  const { id, name, description = '', version, api, platforms: named, permissions = [], connections = {}, examples = [], type, scheme, colors } = value as Record<string, unknown>
  // Before the rest, which can be anything in a later version.
  if (typeof api === 'number' && api > API) return { problem: 'It needs a newer version of Nox' }
  if (typeof id !== 'string' || !ID.test(id)) {
    return { problem: '"id" in plugin.json has to be 1 to 64 small letters, digits and dashes, such as "my-plugin"' }
  }
  if (!isPluginName(name)) return { problem: '"name" in plugin.json has to be one line of 1 to 50 characters' }
  if (description !== '' && !isLine(description, 200)) {
    return { problem: '"description" in plugin.json has to be one line of at most 200 characters' }
  }
  if (typeof version !== 'string' || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) {
    return { problem: '"version" in plugin.json has to be three numbers, such as "1.0.0"' }
  }
  if (!Number.isInteger(api) || Number(api) < OLDEST_API) return { problem: `"api" in plugin.json has to be ${API}` }
  // Never taken for a panel when it says nothing: a panel is what runs code.
  if (type === undefined) return { problem: '"type" in plugin.json has to be "panel" or "theme"' }
  if (type !== 'panel' && type !== 'theme') return { problem: `It is of the type ${JSON.stringify(type).slice(0, 50)}, which this version of Nox doesn’t know` }
  const platforms = parsePlatforms(named)
  if ('problem' in platforms) return platforms
  if (!Array.isArray(permissions)) return { problem: '"permissions" in plugin.json has to be a list' }
  const unknown: unknown = permissions.find((permission) => !isPermission(permission))
  if (unknown !== undefined) return { problem: `plugin.json asks for a permission that this Nox doesn't have: ${JSON.stringify(unknown).slice(0, 50)}` }
  const sites = parseSites(connections)
  if ('problem' in sites) return sites
  if (!Array.isArray(examples) || examples.length > MAX_EXAMPLES || new Set(examples).size < examples.length || !examples.every((example) => isLine(example, 20))) {
    return { problem: `"examples" in plugin.json has to be a list of at most ${MAX_EXAMPLES} different names of 1 to 20 characters` }
  }
  if (type === 'theme') {
    if (permissions.length > 0 || sites.length > 0) return { problem: 'A theme only has colours, so there can be no "permissions" or "connections" in its plugin.json' }
    const theme = parseTheme(scheme, colors)
    return 'problem' in theme ? theme : { id, name, description, version, platforms, permissions: [], sites: [], examples: [], theme }
  }
  return { id, name, description, version, platforms, permissions: [...new Set(permissions as Permission[])], sites, examples: examples as string[], theme: null }
}

/** Nothing stands for "all": then a plugin would say that it works on a system that came after it, where nobody has tried it. */
function parsePlatforms(named: unknown): PlatformName[] | Problem {
  const all = Object.keys(PLATFORMS) as PlatformName[]
  if (!Array.isArray(named) || named.length === 0 || !named.every((name) => isLine(name, 30))) {
    return { problem: `"platforms" in plugin.json has to list where it works: ${all.map((name) => `"${name}"`).join(', ')}` }
  }
  // One that only a later Nox knows is no reason to refuse the plugin here.
  const known = all.filter((name) => named.includes(name))
  return known.length > 0 ? known : { problem: `It is for ${JSON.stringify(named).slice(0, 50)}, which this version of Nox doesn’t know` }
}

function parseSites(connections: unknown): Site[] | Problem {
  if (!isObject(connections)) return { problem: '"connections" in plugin.json has to be an object: { "github": { … } }' }
  const entries = Object.entries(connections)
  if (entries.length > MAX_SITES) return { problem: `"connections" in plugin.json can have at most ${MAX_SITES} websites` }
  const sites: Site[] = []
  for (const [name, value] of entries) {
    const site = parseSite(name, value)
    if ('problem' in site) return site
    if (sites.some(({ host }) => host === site.host)) return { problem: `Two connections in plugin.json have the host ${site.host}` }
    sites.push(site)
  }
  return sites
}

function parseSite(name: string, value: unknown): Site | Problem {
  if (!SITE_NAME.test(name)) {
    return { problem: 'A connection in plugin.json needs a name of 1 to 30 small letters, digits and dashes, such as "github"' }
  }
  const where = `of the connection "${name}" in plugin.json`
  if (!isObject(value)) return { problem: `The value ${where} has to be an object: { "host": "github.com" }` }
  const { host, ownServer = false, login = 'bearer', test = null, help = null } = value
  if (!isPublicHost(host)) return { problem: `"host" ${where} has to be a name such as "github.com", without https:// or a path` }
  if (typeof ownServer !== 'boolean') return { problem: `"ownServer" ${where} has to be true or false` }
  if (isMainSite(host)) return { name, host, ownServer, login: 'bearer', test: null, help: null }
  const kind = loginKindIn(login)
  if (kind === null) {
    return { problem: isObject(login) && typeof login.header === 'string'
      ? `"login" ${where} can’t go in the header ${JSON.stringify(login.header).slice(0, 50)}. A token only goes in one that is made for it: ${LOGIN_HEADERS.join(', ')}`
      : `"login" ${where} has to be "bearer", "none" or a header such as { "header": "X-Api-Key" }` }
  }
  if (test !== null && !isSitePath(test)) return { problem: `"test" ${where} has to be a path such as "/api/me"` }
  if (help !== null && !isPageOf(host, help)) return { problem: `"help" ${where} has to be an https address on ${host}` }
  if (!isKnownSite(host)) return { name, host, ownServer, login: kind, test, help: help && plainPage(help) }
  // Not the author's header and link, because Nox has its own for this website. `none` stays, because the user agreed to that.
  return { name, host, ownServer, login: kind === 'none' ? kind : 'bearer', test, help: null }
}

/** On the website itself or the one it is a part of: api.acme.com may point to acme.com. */
function isPageOf(host: string, address: unknown): address is string {
  if (typeof address !== 'string' || address.length > 500 || !URL.canParse(address)) return false
  const page = new URL(address)
  return page.protocol === 'https:' && page.username === '' && isPublicHost(page.host) && (host === page.host || host.endsWith(`.${page.host}`))
}

/** Without a query, a fragment and `;` in the path: the user fills in the form there, not the link. */
function plainPage(address: string): string {
  const { origin, pathname } = new URL(address)
  return origin + pathname.replace(/;[^/]*/g, '')
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && Object.hasOwn(PERMISSIONS, value)
}
