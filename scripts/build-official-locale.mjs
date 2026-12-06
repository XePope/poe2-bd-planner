/**
 * 从本机官方客户端生成简体、繁体两份天赋语言。
 * 简体名字来自国服 simplified chinese 表，繁体名字来自国际服 traditional chinese 表。
 * 效果描述来自各自客户端 stat description 里对应的语言段。
 *
 *   npm run locale
 *   npm run locale -- --force
 *
 * 已抽出的表缓存在 .cache/official-locale，中断后可续跑。--force 重新抽表。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { FileLoader, SteamBundleLoader } from '../node_modules/pathofexile-dat/dist/cli/bundle-loaders.js'
import { readDatFile } from '../node_modules/pathofexile-dat/dist/dat/dat-file.js'
import { readColumn } from '../node_modules/pathofexile-dat/dist/dat/reader.js'
import { getHeaderLength } from '../node_modules/pathofexile-dat/dist/dat/header.js'
import { buildStatIndex, renderBlock } from '@poe2-toolkit/ggpk'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH } from './ggpk-path.mjs'

const root = process.cwd()
const cacheDir = path.join(root, '.cache', 'official-locale')
const progressPath = path.join(cacheDir, 'progress.json')
const schemaPath = path.join(cacheDir, 'schema.min.json')
const schemaUrl = 'https://github.com/poe-tool-dev/dat-schema/releases/download/latest/schema.min.json'
const force = process.argv.includes('--force')

const files = {
  english: 'data/balance/passiveskills.datc64',
  hans: 'data/balance/simplified chinese/passiveskills.datc64',
  hant: 'data/balance/traditional chinese/passiveskills.datc64',
  stats: 'data/balance/stats.datc64',
  passiveCsd: 'data/statdescriptions/passive_skill_stat_descriptions.csd',
  statCsd: 'data/statdescriptions/stat_descriptions.csd',
}

function log(message) {
  console.log(message)
}

function chineseClientDir() {
  const rail = 'D:/WeGameApps/rail_apps'
  const name = readdirSync(rail).find((entry) => entry.includes('2002052'))
  if (!name) {
    throw new Error('没有找到国服目录 D:\\WeGameApps\\rail_apps\\*2002052*')
  }
  return path.join(rail, name)
}

async function fileReady(file) {
  try {
    const info = await stat(file)
    return info.isFile() && info.size > 1000
  } catch {
    return false
  }
}

async function loadProgress() {
  try {
    return JSON.parse(await readFile(progressPath, 'utf8'))
  } catch {
    return { steps: {} }
  }
}

async function saveProgress(progress) {
  await mkdir(cacheDir, { recursive: true })
  await writeFile(progressPath, JSON.stringify(progress, null, 2))
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  await writeFile(temp, JSON.stringify(value))
  await rename(temp, file)
}

async function extractOne(loader, gamePath, dest) {
  if (!force && await fileReady(dest)) {
    log(`  已有缓存 ${path.relative(root, dest)}`)
    return
  }
  log(`  读取 ${gamePath}`)
  const bytes = await loader.tryGetFileContents(gamePath)
  if (!bytes) {
    throw new Error(`客户端里没有 ${gamePath}`)
  }
  await mkdir(path.dirname(dest), { recursive: true })
  await writeFile(dest, bytes)
  log(`  写入 ${bytes.length} 字节 → ${path.relative(root, dest)}`)
}

async function extractClient(label, loader, jobs) {
  log(label)
  for (const [gamePath, dest] of jobs) {
    await extractOne(loader, gamePath, dest)
  }
}

function columnType(column) {
  const integer = {
    u8: { unsigned: true, size: 1 },
    u16: { unsigned: true, size: 2 },
    u32: { unsigned: true, size: 4 },
    u64: { unsigned: true, size: 8 },
    i8: { unsigned: false, size: 1 },
    i16: { unsigned: false, size: 2 },
    i32: { unsigned: false, size: 4 },
    i64: { unsigned: false, size: 8 },
    enumrow: { unsigned: false, size: 4 },
  }[column.type]
  return {
    array: column.array,
    interval: column.interval,
    integer,
    decimal: column.type === 'f32' ? { size: 4 } : column.type === 'f64' ? { size: 8 } : undefined,
    string: column.type === 'string' ? {} : undefined,
    boolean: column.type === 'bool' ? {} : undefined,
    key: column.type === 'row' || column.type === 'foreignrow' ? { foreign: column.type === 'foreignrow' } : undefined,
  }
}

function tableSchema(schema, name) {
  const found = schema.tables.filter((table) => table.name === name && (table.validFor & 2))
  const picked = found.find((table) => table.validFor & 2) ?? found[0]
  if (!picked) {
    throw new Error(`schema 里没有 PoE2 的 ${name}`)
  }
  return picked
}

function readTable(bytes, filename, schemaTable) {
  const dat = readDatFile(filename, bytes)
  let offset = 0
  const headers = []
  for (const column of schemaTable.columns) {
    const header = { name: column.name || '', offset, type: columnType(column) }
    headers.push(header)
    offset += getHeaderLength(header, dat)
  }
  if (offset !== dat.rowLength) {
    throw new Error(`${filename} 行宽 ${dat.rowLength}，schema 算出 ${offset}。schema 和客户端对不上。`)
  }
  const columns = {}
  for (const header of headers) {
    if (!header.name) continue
    columns[header.name] = readColumn(header, dat)
  }
  return { rows: dat.rowCount, columns }
}

function hasHan(text) {
  return /[\u4e00-\u9fff]/.test(text)
}

function parseCsd(text) {
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1)
  }
  const lines = text.split(/\r\n|\n/)
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const marker = lines[i].trim()
    const hidden = marker.match(/^no_description\s+(\S+)/)
    if (hidden) {
      blocks.push({ ids: [hidden[1]], hidden: true, languages: {} })
      i += 1
      continue
    }
    if (marker !== 'description') {
      i += 1
      continue
    }
    i += 1
    const header = (lines[i] ?? '').trim().split(/\s+/)
    const count = Number(header[0])
    const ids = header.slice(1, 1 + count)
    i += 1
    const readBody = () => {
      const lineCount = Number((lines[i] ?? '').trim())
      i += 1
      const body = []
      for (let k = 0; k < lineCount; k += 1, i += 1) {
        body.push(lines[i] ?? '')
      }
      return body
    }
    const languages = { English: readBody() }
    while (i < lines.length && /^lang "/.test(lines[i].trim())) {
      const lang = lines[i].trim().match(/^lang "([^"]+)"/)?.[1]
      i += 1
      if (lang) {
        languages[lang] = readBody()
      }
    }
    blocks.push({ ids, hidden: false, languages })
  }
  return blocks
}

function syntheticCsd(blocks, language) {
  const parts = []
  for (const block of blocks) {
    if (block.hidden) {
      parts.push(`no_description ${block.ids[0]}`)
      continue
    }
    const body = block.languages[language]
    if (!body) continue
    parts.push('description')
    parts.push(`\t${block.ids.length} ${block.ids.join(' ')}`)
    parts.push(`\t${body.length}`)
    parts.push(...body)
  }
  return parts.join('\n')
}

function statIndex(blocks, language) {
  return buildStatIndex(syntheticCsd(blocks, language))
}

function valuesOf(columns, index, statCount) {
  const values = []
  for (let n = 1; n <= statCount; n += 1) {
    const column = columns[`Stat${n}Value`]
    values.push(column ? Number(column[index] ?? 0) : 0)
  }
  return values
}

function rememberName(map, english, translated) {
  const from = english.trim()
  const to = translated.trim()
  if (!from || !to || to === from || !hasHan(to)) return
  const previous = map.get(from)
  if (previous && previous !== to) return
  map.set(from, to)
}

function displayLine(text) {
  return text.replace(/\\n/g, '\n').trim()
}

/** 把 [Attack]、[HitDamage|Hits] 这类标记收成玩家看到的字，用于和 tree 的原文比对。 */
function normalized(line) {
  return line.replace(/\[(?:[^|\]]*\|)?([^\]]+)\]/g, '$1').replace(/\\n/g, '\n').replace(/\s+/g, ' ').trim()
}

function rememberStat(map, english, translated) {
  const from = english.trim()
  const to = displayLine(translated)
  if (!from || !to || !hasHan(to)) return
  if (!map.has(from)) map.set(from, to)
}

async function main() {
  const progress = await loadProgress()
  const cnRoot = path.join(cacheDir, 'cn')
  const intlRoot = path.join(cacheDir, 'intl')
  log('[1/3] 抽取国服简体表')
  if (!force && progress.steps.cn === 'done' && await fileReady(path.join(cnRoot, 'passiveskills.zh-Hans.datc64'))) {
    log('  国服缓存已完成，跳过。需要重抽时加 --force')
  } else {
    const cnDir = chineseClientDir()
    log(`  ${cnDir}`)
    const cn = await FileLoader.create(new SteamBundleLoader(cnDir))
    await extractClient('  国服文件', cn, [
      [files.english, path.join(cnRoot, 'passiveskills.datc64')],
      [files.hans, path.join(cnRoot, 'passiveskills.zh-Hans.datc64')],
      [files.passiveCsd, path.join(cnRoot, 'passive_skill_stat_descriptions.csd')],
      [files.statCsd, path.join(cnRoot, 'stat_descriptions.csd')],
    ])
    progress.steps.cn = 'done'
    await saveProgress(progress)
  }

  log('[2/3] 抽取国际服繁体表')
  if (!force && progress.steps.intl === 'done' && await fileReady(path.join(intlRoot, 'passiveskills.zh-Hant.datc64'))) {
    log('  国际服缓存已完成，跳过。需要重抽时加 --force')
  } else {
    const ggpk = GGPK_PATH
    log(`  ${ggpk}`)
    const intl = await openGgpkLoader(ggpk)
    try {
      await extractClient('  国际服文件', intl.loader, [
        [files.english, path.join(intlRoot, 'passiveskills.datc64')],
        [files.hant, path.join(intlRoot, 'passiveskills.zh-Hant.datc64')],
        [files.stats, path.join(intlRoot, 'stats.datc64')],
        [files.passiveCsd, path.join(intlRoot, 'passive_skill_stat_descriptions.csd')],
        [files.statCsd, path.join(intlRoot, 'stat_descriptions.csd')],
      ])
    } finally {
      intl.close()
    }
    progress.steps.intl = 'done'
    await saveProgress(progress)
  }

  log('[3/3] 生成简体和繁体语言文件')
  if (!await fileReady(schemaPath)) {
    log('  下载 dat schema')
    const response = await fetch(schemaUrl, { headers: { 'User-Agent': 'poe2-bd-planner' } })
    if (!response.ok) throw new Error(`schema 下载失败 ${response.status}`)
    await writeFile(schemaPath, Buffer.from(await response.arrayBuffer()))
  }
  const schema = JSON.parse(await readFile(schemaPath, 'utf8'))
  const passiveSchema = tableSchema(schema, 'PassiveSkills')
  const statsSchema = tableSchema(schema, 'Stats')
  log(`  PassiveSkills 列：${passiveSchema.columns.map((column) => column.name).filter(Boolean).join(', ')}`)

  const intlEnglish = readTable(await readFile(path.join(intlRoot, 'passiveskills.datc64')), 'passiveskills.datc64', passiveSchema)
  const intlStats = readTable(await readFile(path.join(intlRoot, 'stats.datc64')), 'stats.datc64', statsSchema)
  const hansTable = readTable(await readFile(path.join(cnRoot, 'passiveskills.zh-Hans.datc64')), 'passiveskills.zh-Hans.datc64', passiveSchema)
  const hantTable = readTable(await readFile(path.join(intlRoot, 'passiveskills.zh-Hant.datc64')), 'passiveskills.zh-Hant.datc64', passiveSchema)

  if (!intlEnglish.columns.Name || !intlEnglish.columns.PassiveSkillGraphId || !intlEnglish.columns.Stats) {
    throw new Error('PassiveSkills 缺少 Name、PassiveSkillGraphId 或 Stats')
  }
  const statValueColumns = passiveSchema.columns.map((column) => column.name).filter((name) => /^Stat\d+Value$/.test(name ?? ''))
  log(`  数值列 ${statValueColumns.join(', ') || '（无）'}，行数 英文 ${intlEnglish.rows} / 简体 ${hansTable.rows} / 繁体 ${hantTable.rows}`)
  if (hansTable.rows !== intlEnglish.rows || hantTable.rows !== intlEnglish.rows) {
    throw new Error('三张天赋表行数不一致，不能按行号对照')
  }

  const statIdByRow = intlStats.columns.Id
  if (!statIdByRow) throw new Error('Stats 表没有 Id 列')

  const hansPassive = parseCsd((await readFile(path.join(cnRoot, 'passive_skill_stat_descriptions.csd'))).toString('utf16le'))
  const hansGeneral = parseCsd((await readFile(path.join(cnRoot, 'stat_descriptions.csd'))).toString('utf16le'))
  const hantPassive = parseCsd((await readFile(path.join(intlRoot, 'passive_skill_stat_descriptions.csd'))).toString('utf16le'))
  const hantGeneral = parseCsd((await readFile(path.join(intlRoot, 'stat_descriptions.csd'))).toString('utf16le'))
  const hansChain = [statIndex(hansPassive, 'Simplified Chinese'), statIndex(hansGeneral, 'Simplified Chinese')]
  const hantChain = [statIndex(hantPassive, 'Traditional Chinese'), statIndex(hantGeneral, 'Traditional Chinese')]
  log(`  描述块 简体天赋 ${hansPassive.length}，繁体天赋 ${hantPassive.length}`)

  const tree = JSON.parse(await readFile(path.join(root, 'data', 'passive-tree.json'), 'utf8'))
  const enPassive = parseCsd((await readFile(path.join(intlRoot, 'passive_skill_stat_descriptions.csd'))).toString('utf16le'))
  const enGeneral = parseCsd((await readFile(path.join(intlRoot, 'stat_descriptions.csd'))).toString('utf16le'))
  const enChain = [statIndex(enPassive, 'English'), statIndex(enGeneral, 'English')]
  const byGraph = new Map()
  const graphIds = intlEnglish.columns.PassiveSkillGraphId
  for (let index = 0; index < intlEnglish.rows; index += 1) {
    const graphId = Number(graphIds[index])
    if (!graphId || byGraph.has(graphId)) continue
    const refs = intlEnglish.columns.Stats[index]
    const statIds = Array.isArray(refs)
      ? refs.filter((row) => row != null).map((row) => String(statIdByRow[row] ?? '')).filter(Boolean)
      : []
    byGraph.set(graphId, {
      index,
      statIds,
      values: valuesOf(intlEnglish.columns, index, statIds.length),
    })
  }

  const hansNames = new Map()
  const hantNames = new Map()
  const hansStats = new Map()
  const hantStats = new Map()
  let paired = 0
  let statNodes = 0
  let hansStatNodes = 0
  let hantStatNodes = 0
  const samples = []

  for (const node of Object.values(tree.nodes ?? {})) {
    const row = byGraph.get(Number(node.skill))
    if (!row) continue
    paired += 1
    const hansName = String(hansTable.columns.Name?.[row.index] ?? '')
    const hantName = String(hantTable.columns.Name?.[row.index] ?? '')
    rememberName(hansNames, node.name ?? '', hansName)
    rememberName(hantNames, node.name ?? '', hantName)
    const englishStats = Array.isArray(node.stats) ? node.stats.filter((line) => line) : []
    if (!englishStats.length) continue
    statNodes += 1
    // tree 的 stats 顺序与 GGPK 的 statIds 顺序常不一致，按位置配对会把 Attack 和 Spell 等描述互换。
    // 用英文描述渲染结果反查每条译文对应的 stat id，再按同一 id 从译文里取句子。
    const englishBlock = renderBlock(enChain, row.statIds, row.values)
    const hansBlock = renderBlock(hansChain, row.statIds, row.values)
    const hantBlock = renderBlock(hantChain, row.statIds, row.values)
    const englishById = new Map()
    englishBlock.lines.forEach((line, index) => {
      const ids = englishBlock.lineStatIds[index] ?? []
      for (const id of ids) {
        if (!englishById.has(id)) {
          englishById.set(id, line)
        }
      }
    })
    const hansById = new Map()
    hansBlock.lines.forEach((line, index) => {
      for (const id of hansBlock.lineStatIds[index] ?? []) {
        if (!hansById.has(id)) {
          hansById.set(id, line)
        }
      }
    })
    const hantById = new Map()
    hantBlock.lines.forEach((line, index) => {
      for (const id of hantBlock.lineStatIds[index] ?? []) {
        if (!hantById.has(id)) {
          hantById.set(id, line)
        }
      }
    })
    let hansPaired = 0
    let hantPaired = 0
    for (const line of englishStats) {
      const ids = [...englishById.entries()]
        .filter(([, english]) => normalized(english) === normalized(line))
        .map(([id]) => id)
      const hans = ids.map((id) => hansById.get(id)).find((text) => text && hasHan(text))
      const hant = ids.map((id) => hantById.get(id)).find((text) => text && hasHan(text))
      if (hans) {
        hansPaired += 1
        rememberStat(hansStats, line, hans)
      }
      if (hant) {
        hantPaired += 1
        rememberStat(hantStats, line, hant)
      }
    }
    if (hansPaired === englishStats.length) {
      hansStatNodes += 1
      if (samples.length < 5 && hasHan(hansBlock.lines[0] ?? '')) {
        samples.push([englishStats[0], hansById.get(hansBlock.lineStatIds[0]?.[0] ?? '') ?? hansBlock.lines[0], hantBlock.lines[0] ?? ''])
      }
    }
    if (hantPaired === englishStats.length) {
      hantStatNodes += 1
    }
  }

  const hansDoc = {
    language: 'zh-Hans',
    source: 'wegame simplified chinese + stat descriptions',
    names: Object.fromEntries(hansNames),
    stats: Object.fromEntries(hansStats),
  }
  const hantDoc = {
    language: 'zh-Hant',
    source: 'international traditional chinese + stat descriptions',
    names: Object.fromEntries(hantNames),
    stats: Object.fromEntries(hantStats),
  }
  await writeJson(path.join(root, 'data', 'passive-tree.zh-Hans.json'), hansDoc)
  await writeJson(path.join(root, 'data', 'passive-tree.zh-Hant.json'), hantDoc)
  progress.steps.build = 'done'
  progress.summary = {
    paired,
    hansNames: hansNames.size,
    hantNames: hantNames.size,
    hansStats: hansStats.size,
    hantStats: hantStats.size,
    statNodes,
    hansStatNodes,
    hantStatNodes,
  }
  await saveProgress(progress)
  log(`  对上天赋节点 ${paired}，其中有效果的 ${statNodes}`)
  log(`  简体 名字 ${hansNames.size}，描述 ${hansStats.size}（${hansStatNodes} 个节点行数一致）`)
  log(`  繁体 名字 ${hantNames.size}，描述 ${hantStats.size}（${hantStatNodes} 个节点行数一致）`)
  for (const [english, hans, hant] of samples) {
    log(`  EN ${english}`)
    log(`  简 ${hans}`)
    log(`  繁 ${hant}`)
  }
  log('完成 data/passive-tree.zh-Hans.json 和 data/passive-tree.zh-Hant.json')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error)
  process.exitCode = 1
})
