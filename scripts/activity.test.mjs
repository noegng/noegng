import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { updateActivity } from './activity.mjs'

const template = await readFile(new URL('../README.md', import.meta.url), 'utf8')
const calendar = `<h2 class="heading" id="js-contribution-activity-description">
    12,345
    contributions
    in the last year
  </h2>`
const search = { total_count: 226, incomplete_results: false }

async function profile(t, { html = calendar, result = search, status = 200, text = template } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'profile-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'README.md')
  await writeFile(file, text)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://github.com/users/noegng/contributions') {
      assert.equal(options.headers.Authorization, undefined)
      return new Response(html)
    }
    const api = new URL(url)
    assert.equal(api.origin + api.pathname, 'https://api.github.com/search/issues')
    assert.equal(api.searchParams.get('q'), 'author:noegng is:pr is:public')
    return new Response(JSON.stringify(result), { status })
  })
  return file
}

test('updates the two public counts and leaves the banner and links intact', async t => {
  const file = await profile(t)
  const expected = template
    .replace(/<!-- contributions -->[0-9,]+/, '<!-- contributions -->12,345')
    .replace(/<!-- prs -->[0-9,]+/, '<!-- prs -->226')
  await updateActivity(file)
  assert.equal(await readFile(file, 'utf8'), expected)
  await updateActivity(file)
  assert.equal(await readFile(file, 'utf8'), expected)
})

test('accepts a calendar in the singular and a confirmed zero', async t => {
  const file = await profile(t, {
    html: calendar.replace('12,345', '1').replace('contributions', 'contribution'),
    result: { ...search, total_count: 0 },
  })
  await updateActivity(file)
  const output = await readFile(file, 'utf8')
  assert.match(output, /<!-- contributions -->1<\/strong>/)
  assert.match(output, /<!-- prs -->0<\/strong>/)
})

for (const [reason, data, error] of [
  ['a rate limit', { status: 403 }, /HTTP 403/],
  ['a missing calendar', { html: '<h2>123 other events</h2>' }, /contribution count/],
  ['a partial search', { result: { ...search, incomplete_results: true } }, /PR count/],
  ['a malformed total', { result: { ...search, total_count: null } }, /PR count/],
  ['a missing marker', { text: template.replace('<!-- prs -->', '') }, /one prs counter/],
  ['duplicate counters', { text: template + template }, /one contributions counter/],
]) {
  test(`preserves the original README on ${reason}`, async t => {
    const file = await profile(t, data)
    await assert.rejects(updateActivity(file), error)
    assert.equal(await readFile(file, 'utf8'), data.text ?? template)
  })
}
