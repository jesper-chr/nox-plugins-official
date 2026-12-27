// What a plugin on this list has to keep to. The rules for plugin.json are those of Nox itself, in ./nox, and what this list asks
// on top of them is here. Nox checks all of it again and leaves out what it can't use; this says it earlier, to the author.
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isLine, parseManifest } from './nox/plugin-manifest.ts'

const TYPES = /\.(?:html|css|js|mjs|json|png|jpg|gif|webp|svg|ico|woff2|mp3|ogg|wav|txt)$/
/** Bytes. */
const MAX_FILE = 5_000_000
const MAX_ALL = 10_000_000
const MAX_FILES = 100
/** Characters, with the folders. */
const MAX_PATH = 200
const MAX_PICTURE = 1_000_000
const MAX_MANIFEST = 64 * 1024
/** SHA-1 or SHA-256. Nox looks for exactly this text, so a shorter one or capitals would never find anything. */
const GIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

export interface Entry {
  author: string
  /** All of its plugin.json, also what Nox doesn't know. */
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

/** The plugin in this folder, or what is wrong with it. `id` is the name of the folder. */
export function checkPlugin(folder: string, id: string): { entry: Entry } | { problems: string[] } {
  const { files, problems } = readFiles(folder)
  const need = (isRight: boolean, text: string): void => {
    if (!isRight) problems.push(text)
  }
  const picture = files.get('preview.png')
  need(!picture || isPicture(picture), 'preview.png has to be a PNG of at most 1 MB and 2000 × 4000 pixels')
  const json = files.get('plugin.json')
  if (!json) return { problems: [...problems, 'plugin.json is missing'] }
  if (json.length > MAX_MANIFEST) return { problems: [...problems, 'plugin.json is larger than 64 kB'] }
  const parsed = parseManifest(json.toString('utf8'))
  if ('problem' in parsed) return { problems: [...problems, parsed.problem] }

  const manifest = JSON.parse(json.toString('utf8')) as Record<string, unknown>
  const { author } = manifest
  need(parsed.id === id, `"id" in plugin.json has to be the name of its folder: "${id}"`)
  need(parsed.description !== '', '"description" in plugin.json has to say in one line what it does')
  need(typeof author === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(author), '"author" in plugin.json has to be your name on GitHub')
  // Nox draws the picture of a theme itself.
  if (parsed.theme) for (const name of files.keys()) need(name === 'plugin.json', `${name}: a theme has a plugin.json and a README.md only`)
  else {
    for (const name of ['panel.html', 'preview.png']) need(files.has(name), `${name} is missing`)
    need(parsed.examples.length === 0 || files.has('example.js'), '"examples" in plugin.json needs an example.js that has them')
  }
  if (problems.length > 0) return { problems }
  return {
    entry: {
      author: author as string,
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
      else if (path.length > MAX_PATH) problems.push(`${path}: a path has at most ${MAX_PATH} characters`)
      else if (info.size > MAX_FILE) problems.push(`${path} is larger than 5 MB`)
      else files.set(path, readFileSync(join(folder, path)))
    }
  }
  walk('')
  if (files.size > MAX_FILES) problems.push(`it has more than ${MAX_FILES} files`)
  if ([...files.values()].reduce((sum, { length }) => sum + length, 0) > MAX_ALL) problems.push('it is larger than 10 MB')
  return { files, problems }
}

/** Every PNG starts the same, and then has its size. */
function isPicture(bytes: Buffer): boolean {
  if (bytes.length < 24 || bytes.length > MAX_PICTURE || bytes.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452') return false
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  return width > 0 && width <= 2000 && height > 0 && height <= 4000
}
