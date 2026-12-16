/**
 * 补全客户端繁中表里未翻译的天赋节点名。
 *
 * 客户端的 traditional chinese/passiveskills.datc64 有少量行直接沿用英文名，
 * 例如三个剧情奖励纹身节点。本脚本读取 locale 步骤产出的 data/locale-missing.json，
 * 从 poe2db.tw 的繁中页面取名称，按节点 id 与 skill 校验后写入 data/locale-overrides.json。
 * 已收录的条目不会重复抓取，除非传 --force。
 */
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const missingFile = path.join(root, 'data', 'locale-missing.json')
const overrideFile = path.join(root, 'data', 'locale-overrides.json')
const baseUrl = 'https://poe2db.tw/tw/'

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  await writeFile(temp, JSON.stringify(value, null, 2) + '\n')
  try {
    await unlink(file)
  } catch {
    // 文件不存在时无需删除
  }
  await rename(temp, file)
}

/** 页面标题形如「拿瑪乎的刺青 - 流亡2編年史, Path of Exile Wiki tw」。 */
export function extractHantName(html) {
  const match = html.match(/<title>([^<]*?)\s+-\s+流亡2編年史/)
  return match?.[1]?.trim() ?? ''
}

export async function syncLocaleOverrides({ force = false, log = () => {} } = {}) {
  const missing = await readJson(missingFile, { entries: [] })
  const doc = await readJson(overrideFile, {
    source: 'poe2db.tw/tw',
    note: '仅用于客户端繁中表未翻译的节点；由 npm run locale:overrides 抓取，按节点 id 与 skill 校验。',
    entries: {},
  })
  const entries = doc.entries && typeof doc.entries === 'object' ? doc.entries : {}
  const pending = (missing.entries ?? []).filter((item) => item?.name && (force || !entries[item.name]))
  const added = []
  const failed = []

  for (const item of pending) {
    try {
      const url = baseUrl + encodeURIComponent(item.name.trim().replace(/\s+/g, '_'))
      const response = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; poe2-bd-planner)' },
        signal: AbortSignal.timeout(20000),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const html = await response.text()
      const name = extractHantName(html)
      if (!name || !/[\u4e00-\u9fff]/.test(name)) throw new Error('页面标题没有繁体中文名')
      if (item.id && !html.includes(item.id)) throw new Error(`页面不含节点 id ${item.id}`)
      if (item.skill && !html.includes(String(item.skill))) throw new Error(`页面不含 skill ${item.skill}`)
      entries[item.name] = {
        name,
        id: item.id ?? null,
        skill: item.skill ?? null,
        url,
        verifiedAt: new Date().toISOString().slice(0, 10),
      }
      added.push(`${item.name} → ${name}`)
    } catch (error) {
      failed.push(`${item.name}: ${error.message}`)
    }
  }

  doc.source = 'poe2db.tw/tw'
  doc.updatedAt = new Date().toISOString()
  doc.entries = Object.fromEntries(Object.entries(entries).sort(([left], [right]) => left.localeCompare(right)))
  await writeJson(overrideFile, doc)
  log(`  繁中补全：新增 ${added.length} 条，失败 ${failed.length} 条，累计 ${Object.keys(doc.entries).length} 条`)
  for (const line of added) log(`  + ${line}`)
  for (const line of failed) log(`  ! ${line}`)
  return { added, failed, entries: doc.entries }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await syncLocaleOverrides({ force: process.argv.includes('--force'), log: console.log })
  if (result.failed.length > 0) process.exitCode = 1
}
