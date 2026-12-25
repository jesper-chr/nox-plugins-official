import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { checkBlocked, checkPlugin, compareVersions } from '../scripts/check.ts'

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
  })

  it('refuses a plugin.json that says something wrong', () => {
    for (const [fields, problem] of [
      [{ id: 'other' }, /"id"/], [{ name: 'a\u202eb' }, /"name"/], [{ description: '' }, /"description"/], [{ author: 'a b' }, /"author"/],
      [{ version: '1.0' }, /"version"/], [{ api: 2 }, /"api"/], [{ permissions: ['files'] }, /"permissions"/],
      [{ connections: { a: { host: 'https://a.com' } } }, /"host"/], [{ examples: ['a', 'a'] }, /"examples"/],
    ] as const) assert.match(problemsAfter((_, set) => set(fields)), problem)
  })

  it('reads the list of bad ones', () => {
    assert.deepEqual(checkBlocked('[]'), { blocked: [] })
    const bad = { address: 'github.com/somebody/something', reason: 'It hid what it did.' }
    assert.deepEqual(checkBlocked(JSON.stringify([bad])), { blocked: [bad] })
    assert.ok('problems' in checkBlocked('[{ "address": "https://github.com/a/b", "reason": "x" }]'))
    assert.ok('problems' in checkBlocked('{'))
  })

  it('knows which version is newer', () => {
    assert.equal(compareVersions('1.10.0', '1.9.9'), 1)
    assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
    assert.equal(compareVersions('0.9.0', '1.0.0'), -1)
  })
})
