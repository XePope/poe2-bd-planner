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
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { FileLoader, SteamBundleLoader } from '../node_modules/pathofexile-dat/dist/cli/bundle-loaders.js'
import { readDatFile } from '../node_modules/pathofexile-dat/dist/dat/dat-file.js'
import { readColumn } from '../node_modules/pathofexile-dat/dist/dat/reader.js'
import { getHeaderLength } from '../node_modules/pathofexile-dat/dist/dat/header.js'
import { buildStatIndex, renderBlock } from '@poe2-toolkit/ggpk'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH, CN_ENABLED, chineseClientDir } from './ggpk-path.mjs'
import { syncLocaleOverrides } from './fetch-locale-overrides.mjs'

const root = process.cwd()
const cacheDir = path.join(root, '.cache', 'official-locale')
const progressPath = path.join(cacheDir, 'progress.json')
const schemaPath = path.join(cacheDir, 'schema.min.json')
const schemaUrl = 'https://github.com/poe-tool-dev/dat-schema/releases/download/latest/schema.min.json'
const missingPath = path.join(root, 'data', 'locale-missing.json')
const overridesPath = path.join(root, 'data', 'locale-overrides.json')
const force = process.argv.includes('--force')
const noFetch = process.argv.includes('--no-fetch')

const files = {
  english: 'data/balance/passiveskills.datc64',
  hans: 'data/balance/simplified chinese/passiveskills.datc64',
  hant: 'data/balance/traditional chinese/passiveskills.datc64',
  stats: 'data/balance/stats.datc64',
  passiveCsd: 'data/statdescriptions/passive_skill_stat_descriptions.csd',
  statCsd: 'data/statdescriptions/stat_descriptions.csd',
  chars: 'data/balance/characters.datc64',
  charsHans: 'data/balance/simplified chinese/characters.datc64',
  charsHant: 'data/balance/traditional chinese/characters.datc64',
  ascendancy: 'data/balance/ascendancy.datc64',
  ascendancyHans: 'data/balance/simplified chinese/ascendancy.datc64',
  ascendancyHant: 'data/balance/traditional chinese/ascendancy.datc64',
}

function log(message) {
  console.log(message)
}

async function fileReady(file) {
  try {
    const info = await stat(file)
    return info.isFile() && info.size > 1000
  } catch {
    return false
  }
}

async function jobsReady(jobs) {
  for (const [, dest] of jobs) {
    if (!await fileReady(dest)) return false
  }
  return true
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
  const text = JSON.stringify(value)
  await writeFile(temp, text)
  try {
    await rename(temp, file)
  } catch (error) {
    // Windows 上目标文件被占用时 rename 会报 EPERM，直接覆盖写入即可。
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) throw error
    await writeFile(file, text)
    try {
      await unlink(temp)
    } catch {
      // 临时文件删不掉也不影响数据，下次写入会覆盖。
    }
  }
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

function readTable(bytes, filename, schemaTable, allowWider = false) {
  const dat = readDatFile(filename, bytes)
  let offset = 0
  const headers = []
  for (const column of schemaTable.columns) {
    const header = { name: column.name || '', offset, type: columnType(column) }
    headers.push(header)
    offset += getHeaderLength(header, dat)
  }
  if (allowWider ? offset > dat.rowLength : offset !== dat.rowLength) {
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

/** 两张 dat 表行数一致，按行号把英文名对到本地化名。DNT-UNUSED / WIP 是占位行，不进标签。 */
function nameMap(englishTable, localizedTable, { skipUnused = false } = {}) {
  const map = {}
  const english = englishTable.columns.Name ?? []
  const localized = localizedTable?.columns.Name ?? []
  for (let index = 0; index < englishTable.rows; index += 1) {
    const key = String(english[index] ?? '').trim()
    const value = String(localized[index] ?? '').trim()
    if (!key || !value || key === value || !hasHan(value)) continue
    if (skipUnused && (/DNT-UNUSED|WIP/.test(key) || /DNT-UNUSED|WIP/.test(value))) continue
    map[key] = value
  }
  return map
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
  const cnJobs = [
    [files.english, path.join(cnRoot, 'passiveskills.datc64')],
    [files.hans, path.join(cnRoot, 'passiveskills.zh-Hans.datc64')],
    [files.passiveCsd, path.join(cnRoot, 'passive_skill_stat_descriptions.csd')],
    [files.statCsd, path.join(cnRoot, 'stat_descriptions.csd')],
    [files.chars, path.join(cnRoot, 'characters.datc64')],
    [files.ascendancy, path.join(cnRoot, 'ascendancy.datc64')],
    [files.charsHans, path.join(cnRoot, 'characters.zh-Hans.datc64')],
    [files.ascendancyHans, path.join(cnRoot, 'ascendancy.zh-Hans.datc64')],
  ]
  const intlJobs = [
    [files.english, path.join(intlRoot, 'passiveskills.datc64')],
    [files.hant, path.join(intlRoot, 'passiveskills.zh-Hant.datc64')],
    [files.stats, path.join(intlRoot, 'stats.datc64')],
    [files.passiveCsd, path.join(intlRoot, 'passive_skill_stat_descriptions.csd')],
    [files.statCsd, path.join(intlRoot, 'stat_descriptions.csd')],
    [files.chars, path.join(intlRoot, 'characters.datc64')],
    [files.ascendancy, path.join(intlRoot, 'ascendancy.datc64')],
    [files.charsHant, path.join(intlRoot, 'characters.zh-Hant.datc64')],
    [files.ascendancyHant, path.join(intlRoot, 'ascendancy.zh-Hant.datc64')],
  ]
  if (CN_ENABLED) {
    log('[1/3] 抽取国服简体表')
    if (!force && progress.steps.cn === 'done' && await jobsReady(cnJobs)) {
      log('  国服缓存已完成，跳过。需要重抽时加 --force')
    } else {
      const cnDir = chineseClientDir()
      log(`  ${cnDir}`)
      const cn = await FileLoader.create(new SteamBundleLoader(cnDir))
      await extractClient('  国服文件', cn, cnJobs)
      progress.steps.cn = 'done'
      await saveProgress(progress)
    }
  } else {
    log('[1/3] 国服已关闭（CN_ENABLED=false），跳过简体抽取')
  }

  log('[2/3] 抽取国际服繁体表')
  if (!force && progress.steps.intl === 'done' && await jobsReady(intlJobs)) {
    log('  国际服缓存已完成，跳过。需要重抽时加 --force')
  } else {
    const ggpk = GGPK_PATH
    log(`  ${ggpk}`)
    const intl = await openGgpkLoader(ggpk)
    try {
      await extractClient('  国际服文件', intl.loader, intlJobs)
    } finally {
      intl.close()
    }
    progress.steps.intl = 'done'
    await saveProgress(progress)
  }

  log('[3/3] 生成简体和繁体语言文件')
  const overridesDoc = await readJson(overridesPath, { entries: {} })
  const overrideEntries = overridesDoc.entries && typeof overridesDoc.entries === 'object' ? overridesDoc.entries : {}
  const missingNames = []
  if (!await fileReady(schemaPath)) {
    log('  下载 dat schema')
    const response = await fetch(schemaUrl, { headers: { 'User-Agent': 'poe2-bd-planner' } })
    if (!response.ok) throw new Error(`schema 下载失败 ${response.status}`)
    await writeFile(schemaPath, Buffer.from(await response.arrayBuffer()))
  }
  const schema = JSON.parse(await readFile(schemaPath, 'utf8'))
  const passiveSchema = tableSchema(schema, 'PassiveSkills')
  const statsSchema = tableSchema(schema, 'Stats')
  const charsSchema = tableSchema(schema, 'Characters')
  const ascendancySchema = tableSchema(schema, 'Ascendancy')
  log(`  PassiveSkills 列：${passiveSchema.columns.map((column) => column.name).filter(Boolean).join(', ')}`)

  const intlEnglish = readTable(await readFile(path.join(intlRoot, 'passiveskills.datc64')), 'passiveskills.datc64', passiveSchema)
  const intlStats = readTable(await readFile(path.join(intlRoot, 'stats.datc64')), 'stats.datc64', statsSchema)
  const hantTable = readTable(await readFile(path.join(intlRoot, 'passiveskills.zh-Hant.datc64')), 'passiveskills.zh-Hant.datc64', passiveSchema)
  const hansTable = CN_ENABLED
    ? readTable(await readFile(path.join(cnRoot, 'passiveskills.zh-Hans.datc64')), 'passiveskills.zh-Hans.datc64', passiveSchema)
    : null
  const charsEnglish = readTable(await readFile(path.join(intlRoot, 'characters.datc64')), 'characters.datc64', charsSchema)
  const ascEnglish = readTable(await readFile(path.join(intlRoot, 'ascendancy.datc64')), 'ascendancy.datc64', ascendancySchema)
  const charsHant = readTable(await readFile(path.join(intlRoot, 'characters.zh-Hant.datc64')), 'characters.zh-Hant.datc64', charsSchema)
  const ascHant = readTable(await readFile(path.join(intlRoot, 'ascendancy.zh-Hant.datc64')), 'ascendancy.zh-Hant.datc64', ascendancySchema)
  const charsHans = CN_ENABLED
    ? readTable(await readFile(path.join(cnRoot, 'characters.zh-Hans.datc64')), 'characters.zh-Hans.datc64', charsSchema)
    : null
  const ascHans = CN_ENABLED
    ? readTable(await readFile(path.join(cnRoot, 'ascendancy.zh-Hans.datc64')), 'ascendancy.zh-Hans.datc64', ascendancySchema)
    : null

  if (!intlEnglish.columns.Name || !intlEnglish.columns.PassiveSkillGraphId || !intlEnglish.columns.Stats) {
    throw new Error('PassiveSkills 缺少 Name、PassiveSkillGraphId 或 Stats')
  }
  const statValueColumns = passiveSchema.columns.map((column) => column.name).filter((name) => /^Stat\d+Value$/.test(name ?? ''))
  log(`  数值列 ${statValueColumns.join(', ') || '（无）'}，行数 英文 ${intlEnglish.rows} / 简体 ${hansTable ? hansTable.rows : '关闭'} / 繁体 ${hantTable.rows}`)
  if (hantTable.rows !== intlEnglish.rows || (hansTable && hansTable.rows !== intlEnglish.rows)) {
    throw new Error('天赋表行数不一致，不能按行号对照')
  }
  for (const [label, english, localized] of [
    ['Characters 繁体', charsEnglish, charsHant],
    ['Ascendancy 繁体', ascEnglish, ascHant],
    ...(CN_ENABLED ? [
      ['Characters 简体', charsEnglish, charsHans],
      ['Ascendancy 简体', ascEnglish, ascHans],
    ] : []),
  ]) {
    if (localized.rows !== english.rows) throw new Error(`${label} 行数不一致，不能按行号对照`)
  }

  const statIdByRow = intlStats.columns.Id
  if (!statIdByRow) throw new Error('Stats 表没有 Id 列')

  const hantPassive = parseCsd((await readFile(path.join(intlRoot, 'passive_skill_stat_descriptions.csd'))).toString('utf16le'))
  const hantGeneral = parseCsd((await readFile(path.join(intlRoot, 'stat_descriptions.csd'))).toString('utf16le'))
  const hansPassive = CN_ENABLED ? parseCsd((await readFile(path.join(cnRoot, 'passive_skill_stat_descriptions.csd'))).toString('utf16le')) : []
  const hansGeneral = CN_ENABLED ? parseCsd((await readFile(path.join(cnRoot, 'stat_descriptions.csd'))).toString('utf16le')) : []
  const hansChain = CN_ENABLED ? [statIndex(hansPassive, 'Simplified Chinese'), statIndex(hansGeneral, 'Simplified Chinese')] : null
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

  const localeTargets = [
    ...Object.values(tree.nodes ?? {}),
    ...Object.values(tree.skillOverrides ?? {}).map((override) => ({
      skill: override.skill,
      name: override.name,
      stats: override.stats,
      id: override.id,
    })),
  ]
  for (const node of localeTargets) {
    const row = byGraph.get(Number(node.skill))
    if (!row) continue
    paired += 1
    const englishName = node.name ?? ''
    if (hansTable) {
      const hansName = String(hansTable.columns.Name?.[row.index] ?? '')
      rememberName(hansNames, englishName, hansName)
    }
    const hantName = String(hantTable.columns.Name?.[row.index] ?? '')
    // 繁中表里直接沿用英文名的行属于客户端未翻译，优先用补全链路的译名。
    const untranslated = !hantName || hantName === englishName || !hasHan(hantName)
    const overrideName = untranslated ? String(overrideEntries[englishName]?.name ?? '') : ''
    rememberName(hantNames, englishName, overrideName || hantName)
    if (untranslated && !overrideName && /^[\x20-\x7e]+$/.test(englishName)) {
      missingNames.push({ name: englishName, id: node.id ?? null, skill: Number(node.skill) || null })
    }
    const englishStats = Array.isArray(node.stats) ? node.stats.filter((line) => line) : []
    if (!englishStats.length) continue
    statNodes += 1
    // tree 的 stats 顺序与 GGPK 的 statIds 顺序常不一致，按位置配对会把 Attack 和 Spell 等描述互换。
    // 用英文描述渲染结果反查每条译文对应的 stat id，再按同一 id 从译文里取句子。
    const englishBlock = renderBlock(enChain, row.statIds, row.values)
    const hansBlock = hansChain ? renderBlock(hansChain, row.statIds, row.values) : null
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
    if (hansBlock) {
      hansBlock.lines.forEach((line, index) => {
        for (const id of hansBlock.lineStatIds[index] ?? []) {
          if (!hansById.has(id)) {
            hansById.set(id, line)
          }
        }
      })
    }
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
      if (hansBlock) {
        const hans = ids.map((id) => hansById.get(id)).find((text) => text && hasHan(text))
        if (hans) {
          hansPaired += 1
          rememberStat(hansStats, line, hans)
        }
      }
      const hant = ids.map((id) => hantById.get(id)).find((text) => text && hasHan(text))
      if (hant) {
        hantPaired += 1
        rememberStat(hantStats, line, hant)
      }
    }
    if (hansBlock && hansPaired === englishStats.length) {
      hansStatNodes += 1
      if (samples.length < 5 && hasHan(hansBlock.lines[0] ?? '')) {
        samples.push([englishStats[0], hansById.get(hansBlock.lineStatIds[0]?.[0] ?? '') ?? hansBlock.lines[0], hantBlock.lines[0] ?? ''])
      }
    }
    if (hantPaired === englishStats.length) {
      hantStatNodes += 1
    }
  }

  const hantLabels = {
    classes: nameMap(charsEnglish, charsHant),
    ascendancies: nameMap(ascEnglish, ascHant, { skipUnused: true }),
  }
  const hansLabels = CN_ENABLED
    ? {
        classes: nameMap(charsEnglish, charsHans),
        ascendancies: nameMap(ascEnglish, ascHans, { skipUnused: true }),
      }
    : hantLabels
  const labelsDoc = {
    source: 'ggpk localized characters + ascendancy tables',
    'zh-Hans': hansLabels,
    'zh-Hant': hantLabels,
  }
  await writeJson(path.join(root, 'data', 'labels.json'), labelsDoc)
  log(`  职业 / 升华标签：简体 ${Object.keys(hansLabels.classes).length} / ${Object.keys(hansLabels.ascendancies).length}，繁体 ${Object.keys(hantLabels.classes).length} / ${Object.keys(hantLabels.ascendancies).length}`)

  const uniqueMissing = [...new Map(missingNames.filter((item) => item.name).map((item) => [item.name, item])).values()]
  await writeJson(missingPath, {
    source: 'international traditional chinese passiveskills table',
    note: '繁中名与英文名相同或不含汉字的节点，通过 poe2db.tw 繁中库补全。',
    entries: uniqueMissing,
  })
  log(`  繁中未翻译节点 ${uniqueMissing.length} 个`)
  if (uniqueMissing.length > 0 && !noFetch) {
    const result = await syncLocaleOverrides({ force, log })
    if (result.added.length > 0) {
      for (const item of uniqueMissing) {
        const name = String(result.entries[item.name]?.name ?? '')
        if (name) rememberName(hantNames, item.name, name)
      }
    }
  }

  const grantLines = new Set()
  for (const override of Object.values(tree.skillOverrides ?? {})) {
    for (const line of override.stats ?? []) {
      if (String(line).startsWith('Grants Skill:')) grantLines.add(String(line))
    }
  }
  if (grantLines.size) {
    const itemSchema = tableSchema(schema, 'BaseItemTypes')
    const intlPack = await openGgpkLoader(GGPK_PATH)
    let englishItems
    let hantItems
    try {
      englishItems = readTable(await intlPack.loader.getFileContents('data/balance/baseitemtypes.datc64'), 'baseitemtypes.datc64', itemSchema, true)
      hantItems = readTable(await intlPack.loader.getFileContents('data/balance/traditional chinese/baseitemtypes.datc64'), 'baseitemtypes.zh-Hant.datc64', itemSchema, true)
    } finally {
      intlPack.close()
    }
    let hansItems = null
    if (CN_ENABLED) {
      const cn = await FileLoader.create(new SteamBundleLoader(chineseClientDir()))
      hansItems = readTable(await cn.getFileContents('data/balance/simplified chinese/baseitemtypes.datc64'), 'baseitemtypes.zh-Hans.datc64', itemSchema, true)
    }
    const hansById = new Map()
    const hantById = new Map()
    if (hansItems) {
      for (let i = 0; i < hansItems.rows; i += 1) {
        const id = String(hansItems.columns.Id?.[i] ?? '')
        if (id) hansById.set(id, String(hansItems.columns.Name?.[i] ?? ''))
      }
    }
    for (let i = 0; i < hantItems.rows; i += 1) {
      const id = String(hantItems.columns.Id?.[i] ?? '')
      if (id) hantById.set(id, String(hantItems.columns.Name?.[i] ?? ''))
    }
    const hansByEnglish = new Map()
    const hantByEnglish = new Map()
    for (let i = 0; i < englishItems.rows; i += 1) {
      const english = String(englishItems.columns.Name?.[i] ?? '')
      const id = String(englishItems.columns.Id?.[i] ?? '')
      if (!english || !id) continue
      if (hansItems) hansByEnglish.set(english, hansById.get(id) ?? '')
      hantByEnglish.set(english, hantById.get(id) ?? '')
    }
    for (const line of grantLines) {
      const english = line.match(/^Grants Skill: \{(.+)\}$/)?.[1]
      if (!english) continue
      const hans = hansByEnglish.get(english)
      const hant = hantByEnglish.get(english)
      if (hans && hasHan(hans)) rememberStat(hansStats, line, `获得技能：${hans}`)
      if (hant && hasHan(hant)) rememberStat(hantStats, line, `獲得技能：${hant}`)
    }
    log(`  授予技能描述 ${grantLines.size} 条`)
  }

  if (CN_ENABLED) {
    const hansDoc = {
      language: 'zh-Hans',
      source: 'wegame simplified chinese + stat descriptions',
      names: Object.fromEntries(hansNames),
      stats: Object.fromEntries(hansStats),
    }
    await writeJson(path.join(root, 'data', 'passive-tree.zh-Hans.json'), hansDoc)
  }
  const hantDoc = {
    language: 'zh-Hant',
    source: 'international traditional chinese + stat descriptions',
    names: Object.fromEntries(hantNames),
    stats: Object.fromEntries(hantStats),
  }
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
    hansClasses: Object.keys(hansLabels.classes).length,
    hansAscendancies: Object.keys(hansLabels.ascendancies).length,
    hantClasses: Object.keys(hantLabels.classes).length,
    hantAscendancies: Object.keys(hantLabels.ascendancies).length,
  }
  await saveProgress(progress)
  log(`  对上天赋节点 ${paired}，其中有效果的 ${statNodes}`)
  if (CN_ENABLED) {
    log(`  简体 名字 ${hansNames.size}，描述 ${hansStats.size}（${hansStatNodes} 个节点行数一致）`)
  }
  log(`  繁体 名字 ${hantNames.size}，描述 ${hantStats.size}（${hantStatNodes} 个节点行数一致）`)
  for (const [english, hans, hant] of samples) {
    log(`  EN ${english}`)
    log(`  简 ${hans}`)
    log(`  繁 ${hant}`)
  }
  log(CN_ENABLED ? '完成 data/labels.json、data/passive-tree.zh-Hans.json 和 data/passive-tree.zh-Hant.json' : '完成 data/labels.json 和 data/passive-tree.zh-Hant.json（国服关闭，简体回退繁体）')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error)
  process.exitCode = 1
})
