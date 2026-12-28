import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const calendar = 'https://github.com/users/noegng/contributions'
const search = 'https://api.github.com/search/issues?q=author%3Anoegng+is%3Apr+is%3Apublic&per_page=1'

async function request(url, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${url}`)
  return response
}

function replaceCount(text, marker, value) {
  const pattern = new RegExp(`(<!-- ${marker} -->)[0-9,]+(?=</strong>)`, 'g')
  if (text.match(pattern)?.length !== 1) throw new Error(`Expected one ${marker} counter`)
  return text.replace(pattern, (_, prefix) => prefix + value.toLocaleString('en-US'))
}

export async function updateActivity(path) {
  // The signed-out calendar gives the same rolling total that visitors see.
  const page = await request(calendar, { 'Accept-Language': 'en' })
  const html = await page.text()
  const heading = html.match(/<h2\b[^>]*\bid="js-contribution-activity-description"[^>]*>\s*([0-9]+(?:,[0-9]{3})*)\s+contributions?\s+in the last year\s*<\/h2>/i)
  const contributions = Number(heading?.[1].replaceAll(',', ''))
  if (!Number.isSafeInteger(contributions)) throw new Error('Invalid public contribution count')

  const token = process.env.GITHUB_TOKEN
  const response = await request(search, token ? { Authorization: `Bearer ${token}` } : {})
  const { total_count: prs, incomplete_results } = await response.json()
  if (incomplete_results !== false || !Number.isSafeInteger(prs) || prs < 0) {
    throw new Error('Invalid or incomplete public PR count')
  }

  const original = await readFile(path, 'utf8')
  const updated = replaceCount(replaceCount(original, 'contributions', contributions), 'prs', prs)
  if (updated !== original) await writeFile(path, updated)
  console.log(`${contributions} contributions in the last year, ${prs} public pull requests`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await updateActivity(new URL('../README.md', import.meta.url))
}
