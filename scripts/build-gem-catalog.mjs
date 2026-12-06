/**
 * 从本机客户端抽出技能宝石的官方 id 和名称。
 * 存档里的 skills[].id 是 BaseItemTypes.Id，例如 Metadata/Items/Gems/SkillGemVolcanicFissure。
 * 简体名来自国服 simplified chinese 的 BaseItemTypes.Name，繁体名来自国际服 traditional chinese，按 Id 对照。
 *
 *   npm run gems
 *   npm run gems -- --force
 *
 * 抽出的表缓存在 .cache/gem-catalog，中断后可续跑。--force 重新抽表。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { FileLoader, SteamBundleLoader } from '../node_modules/pathofexile-dat/dist/cli/bundle-loaders.js'
import { readDatFile } from '../node_modules/pathofexile-dat/dist/dat/dat-file.js'
import { readColumn } from '../node_modules/pathofexile-dat/dist/dat/reader.js'
import { getHeaderLength } from '../node_modules/pathofexile-dat/dist/dat/header.js'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH } from './ggpk-path.mjs'

const root = process.cwd()
const cacheDir = path.join(root, '.cache', 'gem-catalog')
const progressPath = path.join(cacheDir, 'progress.json')
const schemaPath = path.join(root, '.cache', 'official-locale', 'schema.min.json')
const outFile = path.join(root, 'data', 'gems.json')
const force = process.argv.includes('--force')

const GEM_KIND = { 0: 'active', 1: 'support', 2: 'spirit' }
const GEM_COLOR = { 1: 'r', 2: 'g', 3: 'b', 4: 'w' }
const PLACEHOLDER = /\[DNT|^Coming Soon$|^Playtest |^Removed Skill$/

const cnFiles = {
  skillgems: ['data/balance/skillgems.datc64', 'skillgems.datc64'],
  bases: ['data/balance/baseitemtypes.datc64', 'baseitemtypes.datc64'],
  basesHans: ['data/balance/simplified chinese/baseitemtypes.datc64', 'baseitemtypes.zh-Hans.datc64'],
  effects: ['data/balance/gemeffects.datc64', 'gemeffects.datc64'],
  tags: ['data/balance/gemtags.datc64', 'gemtags.datc64'],
  tagsHans: ['data/balance/simplified chinese/gemtags.datc64', 'gemtags.zh-Hans.datc64'],
}

const intlFiles = {
  bases: ['data/balance/baseitemtypes.datc64', 'baseitemtypes.datc64'],
  basesHant: ['data/balance/traditional chinese/baseitemtypes.datc64', 'baseitemtypes.zh-Hant.datc64'],
  tags: ['data/balance/gemtags.datc64', 'gemtags.datc64'],
  tagsHant: ['data/balance/traditional chinese/gemtags.datc64', 'gemtags.zh-Hant.datc64'],
  visual: ['data/balance/itemvisualidentity.datc64', 'itemvisualidentity.datc64'],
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
    return info.isFile() && info.size > 100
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
  const temp = `${progressPath}.tmp`
  await writeFile(temp, JSON.stringify(progress, null, 2))
  await rename(temp, progressPath)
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

/**
 * 有些表（如 ItemVisualIdentity）客户端比 schema 多出末尾几列，前面列的偏移不变。
 * 只取前几列时按 schema 读即可，行宽允许实际更大。
 */
function readTablePrefix(bytes, filename, schemaTable) {
  const dat = readDatFile(filename, bytes)
  let offset = 0
  const headers = []
  for (const column of schemaTable.columns) {
    const header = { name: column.name || '', offset, type: columnType(column) }
    headers.push(header)
    offset += getHeaderLength(header, dat)
  }
  if (offset > dat.rowLength) {
    throw new Error(`${filename} schema 行宽 ${offset} 超过实际 ${dat.rowLength}`)
  }
  const columns = {}
  for (const header of headers) {
    if (header.name) columns[header.name] = readColumn(header, dat)
  }
  return { rows: dat.rowCount, columns }
}

function hasHan(text) {
  return /[\u4e00-\u9fff]/.test(text)
}

function stripBbcode(text) {
  return text.replace(/\[([^\]]+)\]/g, (_, inner) => {
    const pipe = inner.lastIndexOf('|')
    return pipe === -1 ? inner : inner.slice(pipe + 1)
  }).trim()
}

/**
 * 宝石切割界面的分类。Id 是 SkillCraftingData 的行 id，名称是国服和国际服的 Name。
 * 顺序按游戏里左侧列表：节杖、匕首、元素、秘术、原始、连枷、锤、斧、战弩、剑、战矛、弓。
 */
const CRAFTING_ORDER = ['Monk', 'Assassin', 'Sorceress', 'Witch', 'Druid', 'Templar', 'Brute', 'Marauder', 'Mercenary', 'Gladiator', 'Huntress', 'Ranger']

async function loadCrafting(schema) {
  const cnRoot = path.join(cacheDir, 'cn')
  const intlRoot = path.join(cacheDir, 'intl')
  const cnDest = path.join(cnRoot, 'skillcraftingdata.datc64')
  const hansDest = path.join(cnRoot, 'skillcraftingdata.zh-Hans.datc64')
  const intlDest = path.join(intlRoot, 'skillcraftingdata.datc64')
  const hantDest = path.join(intlRoot, 'skillcraftingdata.zh-Hant.datc64')
  if (!await fileReady(cnDest) || !await fileReady(hansDest)) {
    log('  补抽国服宝石切割分类')
    const cn = await FileLoader.create(new SteamBundleLoader(chineseClientDir()))
    await extractOne(cn, 'data/balance/skillcraftingdata.datc64', cnDest)
    await extractOne(cn, 'data/balance/simplified chinese/skillcraftingdata.datc64', hansDest)
  }
  if (!await fileReady(intlDest) || !await fileReady(hantDest)) {
    log('  补抽国际服宝石切割分类')
    const intl = await openGgpkLoader(GGPK_PATH)
    try {
      await extractOne(intl.loader, 'data/balance/skillcraftingdata.datc64', intlDest)
      await extractOne(intl.loader, 'data/balance/traditional chinese/skillcraftingdata.datc64', hantDest)
    } finally {
      intl.close()
    }
  }
  const craftSchema = tableSchema(schema, 'SkillCraftingData')
  const base = readTable(await readFile(cnDest), 'skillcraftingdata.datc64', craftSchema)
  const hans = readTable(await readFile(hansDest), 'skillcraftingdata.zh-Hans.datc64', craftSchema)
  const hant = readTable(await readFile(hantDest), 'skillcraftingdata.zh-Hant.datc64', craftSchema)
  const categories = []
  for (let i = 0; i < base.rows; i += 1) {
    const id = base.columns.Id[i]
    if (typeof id !== 'string' || !id) continue
    const simplified = String(hans.columns.Name[i] ?? '').trim()
    const english = String(base.columns.Name[i] ?? '').trim()
    const traditional = String(hant.columns.Name[i] ?? '').trim()
    const name = hasHan(simplified) ? simplified : english
    const row = { id, name }
    if (hasHan(traditional) && traditional !== name) row.nameHant = traditional
    categories.push(row)
  }
  const rank = new Map(CRAFTING_ORDER.map((id, index) => [id, index]))
  categories.sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99))
  log(`  切割分类 ${categories.map((item) => item.name).join('、')}`)
  return { ids: base.columns.Id, categories }
}

function cell(column, index) {
  if (!column || index == null || index < 0) return undefined
  return column[index]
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

async function extractSet(label, loader, files, destDir) {
  log(label)
  for (const [gamePath, name] of Object.values(files)) {
    await extractOne(loader, gamePath, path.join(destDir, name))
  }
}

function namesById(english, translated, label) {
  if (!english.columns.Id || !english.columns.Name || !translated.columns.Name) {
    throw new Error(`${label} 的 BaseItemTypes 缺少 Id 或 Name`)
  }
  if (english.rows !== translated.rows) {
    throw new Error(`${label} 英文 ${english.rows} 行、译文 ${translated.rows} 行，不能按行号对照`)
  }
  const map = new Map()
  for (let i = 0; i < english.rows; i += 1) {
    const id = english.columns.Id[i]
    const name = translated.columns.Name[i]
    if (typeof id !== 'string' || !id || typeof name !== 'string') continue
    map.set(id, name.trim())
  }
  return map
}

function tagNames(english, translated, label) {
  if (!english?.columns.Id || !english.columns.Name || !translated?.columns.Name) {
    return new Map()
  }
  if (english.rows !== translated.rows) {
    log(`  ${label} 宝石标签行数不一致，标签改用英文`)
    return new Map()
  }
  const map = new Map()
  for (let i = 0; i < english.rows; i += 1) {
    const id = english.columns.Id[i]
    const name = stripBbcode(String(translated.columns.Name[i] ?? ''))
    if (typeof id === 'string' && id && name) map.set(id, name)
  }
  return map
}

function tagsFor(effectIndex, effects, cnTags, hansByTagId, hantByTagId) {
  const rows = typeof effectIndex === 'number' ? effects.columns.GemTags?.[effectIndex] : null
  const hans = []
  const hant = []
  if (!Array.isArray(rows)) {
    return { tags: hans }
  }
  for (const index of rows) {
    const id = cell(cnTags.columns.Id, index)
    const fallback = stripBbcode(String(cell(cnTags.columns.Name, index) ?? ''))
    if (typeof id !== 'string' || !id) continue
    const name = hansByTagId.get(id) || fallback
    if (!name) continue
    hans.push(name)
    const traditional = hantByTagId.get(id)
    if (traditional) hant.push(traditional)
  }
  return {
    tags: hans,
    tagsHant: hant.length === hans.length && hant.length ? hant : undefined,
  }
}

async function main() {
  const progress = await loadProgress()
  const cnRoot = path.join(cacheDir, 'cn')
  const intlRoot = path.join(cacheDir, 'intl')

  log('[1/4] 抽取国服简体表')
  const cnReady = !force && progress.steps.cn === 'done' && await fileReady(path.join(cnRoot, 'baseitemtypes.zh-Hans.datc64'))
  if (cnReady) {
    log('  国服缓存已完成，跳过。需要重抽时加 --force')
  } else {
    const cnDir = chineseClientDir()
    log(`  ${cnDir}`)
    const cn = await FileLoader.create(new SteamBundleLoader(cnDir))
    await extractSet('  国服文件', cn, cnFiles, cnRoot)
    progress.steps.cn = 'done'
    await saveProgress(progress)
  }

  log('[2/4] 抽取国际服繁体表')
  const intlReady = !force && progress.steps.intl === 'done' && await fileReady(path.join(intlRoot, 'baseitemtypes.zh-Hant.datc64'))
  if (intlReady) {
    log('  国际服缓存已完成，跳过。需要重抽时加 --force')
  } else {
    const ggpk = GGPK_PATH
    log(`  ${ggpk}`)
    const intl = await openGgpkLoader(ggpk)
    try {
      await extractSet('  国际服文件', intl.loader, intlFiles, intlRoot)
    } finally {
      intl.close()
    }
    progress.steps.intl = 'done'
    await saveProgress(progress)
  }

  log('[3/4] 对照宝石名称')
  if (!await fileReady(schemaPath)) {
    throw new Error('没有 dat schema。先运行 npm run locale，它会下载 schema。')
  }
  const schema = JSON.parse(await readFile(schemaPath, 'utf8'))
  const basesSchema = tableSchema(schema, 'BaseItemTypes')
  const gemsSchema = tableSchema(schema, 'SkillGems')
  const effectsSchema = tableSchema(schema, 'GemEffects')
  const tagsSchema = tableSchema(schema, 'GemTags')

  const cnBases = readTable(await readFile(path.join(cnRoot, 'baseitemtypes.datc64')), 'baseitemtypes.datc64', basesSchema)
  const hansBases = readTable(await readFile(path.join(cnRoot, 'baseitemtypes.zh-Hans.datc64')), 'baseitemtypes.zh-Hans.datc64', basesSchema)
  const intlBases = readTable(await readFile(path.join(intlRoot, 'baseitemtypes.datc64')), 'baseitemtypes.datc64', basesSchema)
  const hantBases = readTable(await readFile(path.join(intlRoot, 'baseitemtypes.zh-Hant.datc64')), 'baseitemtypes.zh-Hant.datc64', basesSchema)
  const visualSchema = tableSchema(schema, 'ItemVisualIdentity')
  const visual = readTablePrefix(await readFile(path.join(intlRoot, 'itemvisualidentity.datc64')), 'itemvisualidentity.datc64', visualSchema)
  const skillGems = readTable(await readFile(path.join(cnRoot, 'skillgems.datc64')), 'skillgems.datc64', gemsSchema)
  const effects = readTable(await readFile(path.join(cnRoot, 'gemeffects.datc64')), 'gemeffects.datc64', effectsSchema)
  const cnTags = readTable(await readFile(path.join(cnRoot, 'gemtags.datc64')), 'gemtags.datc64', tagsSchema)
  const hansTags = readTable(await readFile(path.join(cnRoot, 'gemtags.zh-Hans.datc64')), 'gemtags.zh-Hans.datc64', tagsSchema)
  const intlTags = readTable(await readFile(path.join(intlRoot, 'gemtags.datc64')), 'gemtags.datc64', tagsSchema)
  const hantTags = readTable(await readFile(path.join(intlRoot, 'gemtags.zh-Hant.datc64')), 'gemtags.zh-Hant.datc64', tagsSchema)

  log(`  BaseItemTypes 国服 ${cnBases.rows} 行，国际服 ${intlBases.rows} 行；SkillGems ${skillGems.rows} 行`)
  const hansById = namesById(cnBases, hansBases, '国服')
  const hantById = namesById(intlBases, hantBases, '国际服')
  const hansTagById = tagNames(cnTags, hansTags, '国服')
  const hantTagById = tagNames(intlTags, hantTags, '国际服')
  const crafting = await loadCrafting(schema)

  const gems = []
  const seen = new Set()
  let skipped = 0
  for (let i = 0; i < skillGems.rows; i += 1) {
    const baseIndex = cell(skillGems.columns.BaseItemType, i)
    const id = typeof baseIndex === 'number' ? cnBases.columns.Id[baseIndex] : ''
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    const english = String(cnBases.columns.Name[baseIndex] ?? '').trim()
    if (PLACEHOLDER.test(english)) {
      skipped += 1
      continue
    }
    const hans = hansById.get(id) ?? ''
    const hant = hantById.get(id) ?? ''
    const name = hasHan(hans) ? hans : english
    if (!name) continue
    seen.add(id)
    const effectIndex = skillGems.columns.GemEffects?.[i]?.[0]
    const tags = tagsFor(effectIndex, effects, cnTags, hansTagById, hantTagById)
    const kind = GEM_KIND[skillGems.columns.GemType?.[i] ?? -1] ?? 'active'
    const color = GEM_COLOR[skillGems.columns.GemColour?.[i] ?? -1] ?? 'w'
    const requiredLevel = Math.max(1, Number(skillGems.columns.MinLevelReq?.[i] ?? 1) || 1)
    const gem = { id, name, kind, tags: tags.tags, color, requiredLevel }
    const visualIndex = cell(intlBases.columns.ItemVisualIdentity, intlBases.columns.Id.indexOf(id))
    const icon = cell(visual.columns.DDSFile, visualIndex)
    if (typeof icon === 'string' && icon.startsWith('Art/')) gem.icon = icon
    const typeIndexes = skillGems.columns.CraftingTypes?.[i]
    const categories = Array.isArray(typeIndexes)
      ? typeIndexes.map((index) => crafting.ids[index]).filter((categoryId) => typeof categoryId === 'string' && categoryId)
      : []
    const tier = Number(skillGems.columns.CraftingLevel?.[i] ?? 0) || 0
    if (categories.length) gem.categories = categories
    if (tier > 0) gem.tier = tier
    if (hasHan(hant) && hant !== name) gem.nameHant = hant
    if (tags.tagsHant) gem.tagsHant = tags.tagsHant
    gems.push(gem)
  }
  gems.sort((a, b) => a.name.localeCompare(b.name, 'zh'))

  log('[4/4] 写入宝石目录')
  await mkdir(path.dirname(outFile), { recursive: true })
  const temp = `${outFile}.tmp`
  await writeFile(temp, JSON.stringify({ source: 'ggpk', categories: crafting.categories, gems }))
  await rename(temp, outFile)
  log(`  ${gems.length} 颗宝石，跳过 ${skipped} 个未发布占位 → ${path.relative(root, outFile)}`)

  const samples = [
    'Metadata/Items/Gem/SkillGemAscendancyHollowForm',
    'Metadata/Items/Gems/SkillGemVolcanicFissure',
    'Metadata/Items/Gems/SupportGemMartialTempoTwo',
    'Metadata/Items/Gem/SupportGemDiallasDesire',
  ]
  for (const id of samples) {
    const gem = gems.find((item) => item.id === id)
    log(`  ${id} → ${gem ? `${gem.name}${gem.nameHant ? ` / ${gem.nameHant}` : ''} [${gem.kind}]` : '没有这颗宝石'}`)
  }

  progress.steps.build = { status: 'done', at: new Date().toISOString(), count: gems.length }
  await saveProgress(progress)
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  log(`失败：${message}`)
  log('进度文件：.cache/gem-catalog/progress.json')
  process.exitCode = 1
})
