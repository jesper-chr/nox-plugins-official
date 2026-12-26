// The rules for a plugin on this list. Nox checks all of it again before it installs anything; this says it earlier, to
// the author.
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const API = 1
const PERMISSIONS = ['sessions', 'shells', 'system', 'open', 'repository', 'show']
const TYPES = /\.(?:html|css|js|mjs|json|png|jpg|gif|webp|svg|ico|woff2|mp3|ogg|wav|txt)$/
/** All that a theme has, by the names of xterm. */
const COLORS = ['background', 'foreground', 'cursor', 'selectionBackground',
  ...['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'].flatMap((name) => [name, `bright${name[0]!.toUpperCase()}${name.slice(1)}`])]
/** Bytes. */
const MAX_FILE = 5_000_000
const MAX_ALL = 10_000_000
const MAX_FILES = 100
const MAX_PICTURE = 1_000_000
const MAX_MANIFEST = 64 * 1024
/** SHA-1 or SHA-256. Nox looks for exactly this text, so a shorter one or capitals would never find anything. */
const GIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
/** Would break a line, or turn the text around it the other way (bidi). */
const HIDDEN = /[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u

export interface Entry {
  author: string
  /** All of its plugin.json. */
  manifest: Record<string, unknown>
  files: { path: string; size: number; sha256: string }[]
}

/** A plugin that Nox turns off for everybody. It has an address, a content or both. */
export interface Blocked {
  address?: string
  /** Git's name for the folder of one version, which also finds a copy at another address. */
  content?: string
  reason: string
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isLine = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value !== '' && value.trim() === value && value.length <= max && !HIDDEN.test(value)

/** The plugin in this folder, or what is wrong with it. `id` is the name of the folder. */
export function checkPlugin(folder: string, id: string): { entry: Entry } | { problems: string[] } {
  const { files, problems } = readFiles(folder)
  const manifest = readManifest(files.get('plugin.json'), problems)
  // Nox draws the picture of a theme itself.
  if (manifest?.type === 'theme') {
    for (const name of files.keys()) if (name !== 'plugin.json') problems.push(`${name}: a theme has a plugin.json and a README.md only`)
  } else for (const name of ['panel.html', 'preview.png']) if (!files.has(name)) problems.push(`${name} is missing`)
  const picture = files.get('preview.png')
  if (picture && !isPicture(picture)) problems.push('preview.png has to be a PNG of at most 1 MB and 2000 × 4000 pixels')
  if (manifest) checkManifest(manifest, id, files.has('example.js'), problems)
  if (!manifest || problems.length > 0) return { problems }
  return {
    entry: {
      author: manifest.author as string,
      manifest,
      files: [...files].map(([path, bytes]) => ({ path, size: bytes.length, sha256: sha256(bytes) })),
    },
  }
}

/** What stands in blocked.json, or what is wrong with it. */
export function checkBlocked(text: string): { blocked: Blocked[] } | { problems: string[] } {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    return { problems: [`it is not valid JSON: ${(error as Error).message}`] }
  }
  const isHash = (content: unknown): boolean => typeof content === 'string' && GIT_HASH.test(content)
  if (Array.isArray(value) && value.some((item) => isObject(item) && item.content !== undefined && !isHash(item.content))) {
    return { problems: ['"content" has to be all that "git rev-parse <commit>:<folder>" prints: 40 or 64 digits and small letters a to f'] }
  }
  const isAddress = (address: unknown): boolean => typeof address === 'string' && /^[a-z0-9.-]+(?:\/[A-Za-z0-9._-]+){2,}$/.test(address)
  const isRight = (item: unknown): item is Blocked =>
    isObject(item) && (item.address === undefined ? item.content !== undefined : isAddress(item.address)) && isLine(item.reason, 200)
  if (!Array.isArray(value) || !value.every(isRight)) {
    return { problems: ['it has to be a list of { "address": "github.com/owner/repository", "content": "…", "reason": "one line" }, with an address, a content or both'] }
  }
  return { blocked: value.map(({ address, content, reason }) => ({ ...(address && { address }), ...(content && { content }), reason })) }
}

export const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** 1 when `a` is newer than `b`, -1 when it is older. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (left![i] !== right![i]) return Math.sign(left![i]! - right![i]!)
  return 0
}

/** By their path in the plugin, with `/`. Without the readme, which is for people who look at the repository. */
function readFiles(folder: string): { files: Map<string, Buffer>; problems: string[] } {
  const files = new Map<string, Buffer>()
  const problems: string[] = []
  const walk = (inside: string): void => {
    for (const name of readdirSync(join(folder, inside)).sort()) {
      const path = inside === '' ? name : `${inside}/${name}`
      const info = lstatSync(join(folder, path))
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(name)) problems.push(`${path}: a name has letters, digits, dots, dashes and _ only, and doesn't start with a dot`)
      else if (info.isDirectory() && path.split('/').length < 5) walk(path)
      else if (!info.isFile()) problems.push(`${path} has to be a normal file, no link, at most 5 folders deep`)
      else if (path === 'README.md') continue
      else if (!TYPES.test(name)) problems.push(`${path}: a plugin can't have files of this kind`)
      else if (info.size > MAX_FILE) problems.push(`${path} is larger than 5 MB`)
      else files.set(path, readFileSync(join(folder, path)))
    }
  }
  walk('')
  if (files.size > MAX_FILES) problems.push(`it has more than ${MAX_FILES} files`)
  if ([...files.values()].reduce((sum, { length }) => sum + length, 0) > MAX_ALL) problems.push('it is larger than 10 MB')
  return { files, problems }
}

function readManifest(bytes: Buffer | undefined, problems: string[]): Record<string, unknown> | null {
  if (!bytes) problems.push('plugin.json is missing')
  else if (bytes.length > MAX_MANIFEST) problems.push('plugin.json is larger than 64 kB')
  else {
    try {
      const value: unknown = JSON.parse(bytes.toString('utf8'))
      if (isObject(value)) return value
      problems.push('plugin.json has to be an object: { … }')
    } catch (error) {
      problems.push(`plugin.json is not valid JSON: ${(error as Error).message}`)
    }
  }
  return null
}

function checkManifest(manifest: Record<string, unknown>, id: string, hasExample: boolean, problems: string[]): void {
  const { name, description, author, version, api, permissions = [], connections = {}, examples = [], type } = manifest
  const need = (isRight: boolean, text: string): void => {
    if (!isRight) problems.push(`plugin.json: ${text}`)
  }
  need(/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) && manifest.id === id, `"id" has small letters, digits and dashes, and is the name of its folder ("${id}")`)
  need(isLine(name, 50), '"name" has to be one line of 1 to 50 characters')
  need(isLine(description, 200), '"description" has to be one line of 1 to 200 characters')
  need(typeof author === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(author), '"author" has to be your name on GitHub')
  need(typeof version === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version), '"version" has to be three numbers, such as "1.0.0"')
  need(api === API, `"api" has to be ${API}`)
  need(Array.isArray(permissions) && permissions.every((permission) => PERMISSIONS.includes(permission as string)),
    `"permissions" has to be a list of: ${PERMISSIONS.join(', ')}`)
  need(isObject(connections) && Object.keys(connections).length <= 5, '"connections" has to be an object with at most 5 websites')
  for (const [site, value] of isObject(connections) ? Object.entries(connections) : []) {
    need(/^[a-z0-9][a-z0-9-]{0,29}$/.test(site), `the connection "${site}" needs a name of 1 to 30 small letters, digits and dashes`)
    need(isObject(value) && typeof value.host === 'string' && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(value.host),
      `"host" of the connection "${site}" has to be a name such as "github.com", without https:// or a path`)
  }
  const areLines = Array.isArray(examples) && examples.length <= 5 && new Set(examples).size === examples.length && examples.every((line) => isLine(line, 20))
  need(areLines, '"examples" has to be a list of at most 5 different names of 1 to 20 characters')
  need(type === 'panel' || type === 'theme', '"type" has to be "panel" or "theme"')
  if (type === 'theme') checkTheme(manifest, need)
  if (areLines) need(examples.length === 0 || hasExample, '"examples" needs an example.js that has them')
}

/** Nox also wants the text to stand out against the background, and says so when it doesn't. */
function checkTheme({ scheme, colors, permissions = [], connections = {} }: Record<string, unknown>, need: (isRight: boolean, text: string) => void): void {
  need(Array.isArray(permissions) && permissions.length === 0 && isObject(connections) && Object.keys(connections).length === 0, 'a theme only has colours, so no "permissions" or "connections"')
  need(scheme === 'dark' || scheme === 'light', '"scheme" has to be "dark" or "light"')
  for (const name of COLORS) {
    const color = isObject(colors) ? colors[name] : undefined
    need(typeof color === 'string' && (name === 'selectionBackground' ? /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i : /^#[0-9a-f]{6}$/i).test(color),
      `"colors" needs "${name}", as a colour such as "#1a2b3c"`)
  }
}

/** Every PNG starts the same, and then has its size. */
function isPicture(bytes: Buffer): boolean {
  if (bytes.length < 24 || bytes.length > MAX_PICTURE || bytes.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452') return false
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  return width > 0 && width <= 2000 && height > 0 && height <= 4000
}
