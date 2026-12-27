import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { checkBlocked, checkPlugin, compareVersions, sha256 } from '../scripts/check.ts'

const GOOD = join(import.meta.dirname, '../plugins/github-pipeline')

describe('the rules for a plugin', () => {
  const root = mkdtempSync(join(tmpdir(), 'nox-official-'))
  after(() => rmSync(root, { recursive: true }))
  let number = 0

  /** What is wrong with a good plugin after this change. */
  function problemsAfter(change: (folder: string, set: (fields: object) => void) => void): string {
    const folder = join(root, String(++number), 'github-pipeline')
    cpSync(GOOD, folder, { recursive: true })
    change(folder, (fields) => {
      const file = join(folder, 'plugin.json')
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')) as object, ...fields }))
    })
    const checked = checkPlugin(folder, 'github-pipeline')
    return 'problems' in checked ? checked.problems.join('\n') : ''
  }

  it('takes a good one, without its readme', () => {
    assert.equal(problemsAfter((folder) => writeFileSync(join(folder, 'README.md'), 'x')), '')
    const checked = checkPlugin(GOOD, 'github-pipeline')
    assert.ok('entry' in checked)
    assert.ok(checked.entry.files.every(({ path, size, sha256 }) => path !== 'README.md' && size > 0 && /^[0-9a-f]{64}$/.test(sha256)))
  })

  it('refuses files that Nox would not take', () => {
    assert.match(problemsAfter((folder) => symlinkSync('/etc/passwd', join(folder, 'a.txt'))), /no link/)
    assert.match(problemsAfter((folder) => writeFileSync(join(folder, '.env'), 'x')), /start with a dot/)
    assert.match(problemsAfter((folder) => writeFileSync(join(folder, 'run.exe'), 'x')), /files of this kind/)
    assert.match(problemsAfter((folder) => writeFileSync(join(folder, 'preview.png'), '<svg/>')), /has to be a PNG/)
    assert.match(problemsAfter((folder) => unlinkSync(join(folder, 'panel.html'))), /panel.html is missing/)
    assert.match(problemsAfter((folder) => unlinkSync(join(folder, 'example.js'))), /needs an example.js/)
    assert.match(problemsAfter((folder) => {
      mkdirSync(join(folder, 'many'))
      for (let i = 0; i < 100; i++) writeFileSync(join(folder, 'many', `${i}.js`), 'x')
    }), /more than 100 files/)
    assert.match(problemsAfter((folder) => {
      const long = join(folder, 'a'.repeat(100), 'b'.repeat(100))
      mkdirSync(long, { recursive: true })
      writeFileSync(join(long, 'c.js'), 'x')
    }), /at most 200 characters/)
  })

  it('refuses a plugin.json that says something wrong', () => {
    for (const [fields, problem] of [
      [{ type: undefined }, /"type"/], [{ type: 'sound' }, /of the type "sound"/], [{ id: 'other' }, /"id"/], [{ name: 'a\u202eb' }, /"name"/], [{ description: '' }, /"description"/], [{ author: 'a b' }, /"author"/],
      [{ version: '1.0' }, /"version"/], [{ api: 2 }, /newer version of Nox/], [{ permissions: ['files'] }, /a permission that this Nox doesn't have: "files"/],
      [{ connections: { a: { host: 'https://a.com' } } }, /"host"/], [{ connections: { a: { host: 'a.com' }, b: { host: 'a.com' } } }, /Two connections/],
      [{ connections: { a: { host: 'a.com', login: 'basic' } } }, /"login"/], [{ examples: ['a', 'a'] }, /"examples"/],
    ] as const) assert.match(problemsAfter((_, set) => set(fields)), problem)
  })

  it('takes a theme, which has colours only', () => {
    const theme = JSON.parse(readFileSync(join(import.meta.dirname, '../plugins/rose-pine/plugin.json'), 'utf8')) as { colors: { background: string } }
    const problems = (fields: object, more?: string): string => {
      const folder = join(root, String(++number), 'rose-pine')
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ ...theme, ...fields }))
      if (more) writeFileSync(join(folder, more), 'x')
      const checked = checkPlugin(folder, 'rose-pine')
      return 'problems' in checked ? checked.problems.join('\n') : ''
    }
    assert.equal(problems({}), '')
    assert.match(problems({}, 'panel.html'), /a theme has a plugin.json/)
    assert.match(problems({ type: 'sound' }), /of the type "sound"/)
    assert.match(problems({ scheme: 'blue' }), /"scheme"/)
    assert.match(problems({ permissions: ['open'] }), /only has colours/)
    assert.match(problems({ connections: null }), /"connections"/)
    assert.match(problems({ colors: { ...theme.colors, red: 'url(x)' } }), /needs "red"/)
    assert.match(problems({ colors: null }), /"colors"/)
    assert.match(problems({ colors: { ...theme.colors, foreground: theme.colors.background } }), /can’t be read/)
  })

  it('goes by the rules of Nox as they came from there', () => {
    const folder = join(import.meta.dirname, '../scripts/nox')
    for (const name of readdirSync(folder)) {
      const text = readFileSync(join(folder, name), 'utf8')
      const start = text.indexOf('\n') + 1
      assert.ok(text.slice(0, start).endsWith(`: ${sha256(Buffer.from(text.slice(start)))}\n`), `scripts/nox/${name} was changed here. Put it back: only a script of Nox writes it`)
    }
  })

  it('reads the list of bad ones', () => {
    assert.deepEqual(checkBlocked('[]'), { blocked: [] })
    const bad = { address: 'github.com/somebody/something', reason: 'It hid what it did.' }
    assert.deepEqual(checkBlocked(JSON.stringify([bad])), { blocked: [bad] })
    assert.ok('problems' in checkBlocked('[{ "address": "https://github.com/a/b", "reason": "x" }]'))
    assert.ok('problems' in checkBlocked('{'))
  })

  it('takes a bad one by its address, by its contents or by both', () => {
    const [address, content, reason] = ['github.com/somebody/something', 'a1'.repeat(20), 'It hid what it did.']
    const all = [{ address, reason }, { content, reason }, { address, content: 'b2'.repeat(32), reason }]
    assert.deepEqual(checkBlocked(JSON.stringify(all)), { blocked: all })

    const problems = (item: object): string => {
      const checked = checkBlocked(JSON.stringify([item]))
      return 'problems' in checked ? checked.problems.join('\n') : ''
    }
    assert.match(problems({ reason }), /an address, a content or both/)
    for (const wrong of ['', null, 'https://github.com/a/b']) assert.match(problems({ address: wrong, content, reason }), /it has to be a list of/)
    assert.match(problems({ content }), /it has to be a list of/)
    for (const wrong of ['', null, 5, [content], 'a1b2c3d', content.toUpperCase(), `${content}0`, `${content}\n`, 'g'.repeat(40)]) {
      for (const more of [{}, { address }]) assert.match(problems({ ...more, content: wrong, reason }), /"content" has to be/, JSON.stringify(wrong))
    }
  })

  it('knows which version is newer', () => {
    assert.equal(compareVersions('1.10.0', '1.9.9'), 1)
    assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
    assert.equal(compareVersions('0.9.0', '1.0.0'), -1)
  })
})
