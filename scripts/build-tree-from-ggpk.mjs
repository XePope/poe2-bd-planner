/**
 * 从本机官方客户端重建天赋树，完全不依赖 GitHub 的 poe2-skilltree-export。
 *
 * 数据来源：
 *   - Metadata/PassiveSkillGraph.psg —— 分组中心、节点 orbit/orbitIndex、连线、orbit 标记（布局）
 *   - data/balance/passiveskills.datc64 —— Id/Name/图标/stats/flags/UnlockedBy/VariantType（语义）
 *   - data/balance/passiveskillvariants.datc64、passiveskillvarianttypes.datc64 —— 变体选项
 *   - data/balance/characters.datc64、ascendancy.datc64 —— 职业与升华
 *   - data/balance/stats.datc64 + statdescriptions.csd —— 英文效果描述
 *   - .cache/official-locale/schema.min.json —— dat 表结构
 *
 *   npm run tree:ggpk
 *   npm run tree:ggpk -- --force
 *
 * 输出 data/passive-tree.json，结构与 Grinding Gear 的 data.json 兼容，
 * 直接喂给下游 normalizeGggTree。写入先落临时文件再替换。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { readDatFile } from '../node_modules/pathofexile-dat/dist/dat/dat-file.js'
import { readColumn } from '../node_modules/pathofexile-dat/dist/dat/reader.js'
import { getHeaderLength } from '../node_modules/pathofexile-dat/dist/dat/header.js'
import { buildStatIndex, renderBlock } from '@poe2-toolkit/ggpk'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH } from './ggpk-path.mjs'

const root = process.cwd()
const dataDir = path.join(root, 'data')
const cacheDir = path.join(root, '.cache', 'official-locale')
const intlRoot = path.join(cacheDir, 'intl')
const outFile = path.join(dataDir, 'passive-tree.json')

// orbit(1-based) -> [半径, 槽位数]。GGG 的布局常量，从 .psg + 基线几何反推后固化。
const ORBITS = {
  1: [82, 12], 2: [164, 24], 3: [334, 24], 4: [488, 72], 5: [657, 72],
  6: [839, 72], 7: [250, 24], 8: [1076, 72], 9: [1320, 144],
}
const ROOT_EDGES = 6
const GROUP_COUNT_OFFSET = 0x11 + ROOT_EDGES * 8 // 0x41
const GROUPS_OFFSET = GROUP_COUNT_OFFSET + 4 // 0x45
const TWO_PI = Math.PI * 2

function log(message) { console.log(message) }
function r2(v) { return Math.round(v * 100) / 100 }

function colType(column) {
  const integer = {
    i64: { unsigned: false, size: 8 }, u64: { unsigned: true, size: 8 },
    i32: { unsigned: false, size: 4 }, u32: { unsigned: true, size: 4 },
    i16: { unsigned: false, size: 2 }, u16: { unsigned: true, size: 2 },
    i8: { unsigned: false, size: 1 }, u8: { unsigned: true, size: 1 },
    enumrow: { unsigned: false, size: 4 },
  }[column.type]
  return {
    array: column.array, interval: column.interval, integer,
    decimal: column.type === 'f32' ? { size: 4 } : column.type === 'f64' ? { size: 8 } : undefined,
    string: column.type === 'string' ? {} : undefined,
    boolean: column.type === 'bool' ? {} : undefined,
    key: column.type === 'row' || column.type === 'foreignrow' ? { foreign: column.type === 'foreignrow' } : undefined,
  }
}

function tableSchema(schema, name) {
  const picked = schema.tables.find((t) => t.name === name && (t.validFor & 2))
  if (!picked) throw new Error(`schema 里没有 PoE2 的 ${name}`)
  return picked
}

function readTable(bytes, filename, schemaTable) {
  const dat = readDatFile(filename, bytes)
  let offset = 0
  const headers = []
  for (const column of schemaTable.columns) {
    const header = { name: column.name || '', offset, type: colType(column) }
    headers.push(header)
    offset += getHeaderLength(header, dat)
  }
  if (offset !== dat.rowLength) {
    throw new Error(`${filename} 行宽 ${dat.rowLength}，schema 算出 ${offset}`)
  }
  const cols = {}
  for (const header of headers) {
    if (header.name) cols[header.name] = readColumn(header, dat)
  }
  return { cols, rows: dat.rowCount }
}

/** 客户端行宽可能比 schema 多出末尾列；前缀列偏移不变，只取已命名列。 */
function readTablePrefix(bytes, filename, schemaTable) {
  const dat = readDatFile(filename, bytes)
  let offset = 0
  const headers = []
  for (const column of schemaTable.columns) {
    const header = { name: column.name || '', offset, type: colType(column) }
    headers.push(header)
    offset += getHeaderLength(header, dat)
  }
  if (offset > dat.rowLength) {
    throw new Error(`${filename} schema 行宽 ${offset} 超过实际 ${dat.rowLength}`)
  }
  const cols = {}
  for (const header of headers) {
    if (header.name) cols[header.name] = readColumn(header, dat)
  }
  return { cols, rows: dat.rowCount }
}

/** CSD 文本 -> stat 描述块。与 build-official-locale.mjs 中的同名函数一致。 */
function parseCsd(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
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
    if (marker !== 'description') { i += 1; continue }
    i += 1
    const header = (lines[i] ?? '').trim().split(/\s+/)
    const count = Number(header[0])
    const ids = header.slice(1, 1 + count)
    i += 1
    const readBody = () => {
      const lineCount = Number((lines[i] ?? '').trim())
      i += 1
      const body = []
      for (let k = 0; k < lineCount; k += 1, i += 1) body.push(lines[i] ?? '')
      return body
    }
    const languages = { English: readBody() }
    while (i < lines.length && /^lang "/.test(lines[i].trim())) {
      const lang = lines[i].trim().match(/^lang "([^"]+)"/)?.[1]
      i += 1
      if (lang) languages[lang] = readBody()
    }
    blocks.push({ ids, hidden: false, languages })
  }
  return blocks
}

/** 从解析后的 blocks 抽出单一语言的 CSD 文本。 */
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

function iconPath(dds) {
  return dds ? String(dds).replace(/\.dds$/i, '.png') : ''
}

/** 解析 .psg：头部职业起点 + group 中心 + 节点 + 连线。 */
function parsePsg(bytes) {
  // 头部 0x11 起 6 条 root edge 是职业起点，顺序即 GGG 的 classStartIndex 组：
  // [ranger(2,8), marauder(0,6), duelist(3,9), templar(5,11), witch(1,7), six(4,10)]
  const ROOT_TO_CLASS_INDEX = [[2, 8], [0, 6], [3, 9], [5, 11], [1, 7], [4, 10]]
  const rootSkills = []
  for (let i = 0; i < ROOT_EDGES; i++) rootSkills.push(bytes.readUInt32LE(0x11 + i * 8))
  const groupCount = bytes.readUInt32LE(GROUP_COUNT_OFFSET)
  let pos = GROUPS_OFFSET
  const groups = []
  const edges = []
  for (let g = 0; g < groupCount; g++) {
    const x = bytes.readFloatLE(pos)
    const y = bytes.readFloatLE(pos + 4)
    const jewel = bytes.readUInt8(pos + 16)
    const nodeCount = bytes.readUInt32LE(pos + 17)
    const nodes = []
    let p = pos + 21
    for (let n = 0; n < nodeCount; n++) {
      const skill = bytes.readUInt16LE(p)
      const orbit = bytes.readUInt32LE(p + 4)
      const orbitIndex = bytes.readUInt32LE(p + 8)
      const edgeCount = bytes.readUInt32LE(p + 12)
      const out = []
      for (let e = 0; e < edgeCount; e++) {
        const eo = p + 16 + e * 8
        const to = bytes.readUInt32LE(eo)
        const tail = bytes.readInt32LE(eo + 4)
        // tail = ±(orbit+1)，符号决定弧心落在弦的哪一侧；INT32_MAX 表示无 orbit（0-based）
        const edgeOrbit = tail === 2147483647 ? 0 : Math.abs(tail) - 1
        const edgeSide = tail === 2147483647 ? 0 : -Math.sign(tail)
        out.push(to)
        edges.push({ from: skill, to, orbit: edgeOrbit, side: edgeSide })
      }
      nodes.push({ skill, orbit, orbitIndex, out })
      p += 16 + edgeCount * 8
    }
    groups.push({ x, y, jewel, nodes })
    pos = p
  }
  if (pos !== bytes.length) {
    throw new Error(`.psg 解析未耗尽文件：解析到 ${pos}，文件长 ${bytes.length}`)
  }
  const classStartIndex = new Map()
  rootSkills.forEach((skill, i) => classStartIndex.set(skill, ROOT_TO_CLASS_INDEX[i]))
  return { groups, edges, groupCount, classStartIndex }
}

/** 节点世界坐标：group 中心 + orbit 半径 * (sin θ, -cos θ)，θ = 2π * orbitIndex / slots。 */
function nodePosition(group, orbit, orbitIndex) {
  if (!orbit) return { x: group.x, y: group.y }
  const spec = ORBITS[orbit]
  if (!spec) return { x: group.x, y: group.y }
  const [radius, slots] = spec
  const angle = TWO_PI * orbitIndex / slots
  return { x: group.x + radius * Math.sin(angle), y: group.y - radius * Math.cos(angle) }
}

/**
 * 由两端点、orbit(0-based) 半径和弯向求弧心。
 * side=+1 时圆心在 a→b 方向的左侧，side=-1 时在右侧；弯向来自 .psg 的边记录，
 * 不能靠几何猜，否则同一组相邻 orbit 的弦会被误画成弧。
 */
function arcCentre(a, b, orbit, side) {
  const spec = ORBITS[orbit + 1] // edge orbit 是 0-based，ORBITS 是 1-based
  const radius = spec?.[0] ?? 0
  if (!radius || !side) return null
  const dx = b.x - a.x, dy = b.y - a.y
  const d = Math.hypot(dx, dy)
  if (d === 0 || d > 2 * radius) return null
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const h = Math.sqrt(radius * radius - (d / 2) ** 2)
  return { x: mid.x - dy / d * h * side, y: mid.y + dx / d * h * side }
}

const started = Date.now()
let loader = null
try {
  log('[1/5] 读取 GGPK 与本地缓存')
  const schema = JSON.parse(await readFile(path.join(cacheDir, 'schema.min.json'), 'utf8'))
  const englishDat = await readFile(path.join(intlRoot, 'passiveskills.datc64'))
  const statsDat = await readFile(path.join(intlRoot, 'stats.datc64'))
  const passiveCsd = (await readFile(path.join(intlRoot, 'passive_skill_stat_descriptions.csd'))).toString('utf16le')
  const statCsd = (await readFile(path.join(intlRoot, 'stat_descriptions.csd'))).toString('utf16le')
  loader = await openGgpkLoader(GGPK_PATH)
  const graphBytes = await loader.loader.tryGetFileContents('Metadata/PassiveSkillGraph.psg')
  const charsBytes = await loader.loader.tryGetFileContents('data/balance/characters.datc64')
  const ascBytes = await loader.loader.tryGetFileContents('data/balance/ascendancy.datc64')
  const masteryGroupsBytes = await loader.loader.tryGetFileContents('data/balance/passiveskillmasterygroups.datc64')
  const masteryArtBytes = await loader.loader.tryGetFileContents('data/balance/passiveskilltreemasteryart.datc64')
  const classOverrideBytes = await loader.loader.tryGetFileContents('data/balance/classpassiveskilloverrides.datc64')
  const ascOverrideBytes = await loader.loader.tryGetFileContents('data/balance/ascendancypassiveskilloverrides.datc64')
  const variantBytes = await loader.loader.tryGetFileContents('data/balance/passiveskillvariants.datc64')
  const variantTypeBytes = await loader.loader.tryGetFileContents('data/balance/passiveskillvarianttypes.datc64')
  const skillGemBytes = await loader.loader.tryGetFileContents('data/balance/skillgems.datc64')
  const baseItemBytes = await loader.loader.tryGetFileContents('data/balance/baseitemtypes.datc64')
  if (!graphBytes || !charsBytes || !ascBytes || !masteryGroupsBytes || !masteryArtBytes || !classOverrideBytes || !ascOverrideBytes || !variantBytes || !variantTypeBytes) {
    throw new Error('GGPK 缺少天赋图、职业表、升华表、覆盖表、专精美术表或变体表')
  }
  loader.close()
  loader = null
  const asBuffer = (b) => Buffer.isBuffer(b) ? b : Buffer.from(b)

  log('[2/5] 解析 .psg 布局')
  const layout = parsePsg(asBuffer(graphBytes))
  log(`  ${layout.groupCount} 个分组，${layout.edges.length} 条连线`)

  log('[3/5] 读取语义表')
  const passives = readTable(asBuffer(englishDat), 'passiveskills.datc64', tableSchema(schema, 'PassiveSkills'))
  const statsTable = readTable(asBuffer(statsDat), 'stats.datc64', tableSchema(schema, 'Stats'))
  const chars = readTable(asBuffer(charsBytes), 'characters.datc64', tableSchema(schema, 'Characters'))
  const asc = readTable(asBuffer(ascBytes), 'ascendancy.datc64', tableSchema(schema, 'Ascendancy'))
  // GGPK 保留未启用升华的行（Name 带 [DNT-UNUSED]），这些升华的被动节点也留在表里。
  // GGG 官方导出会剔除升华行和其全部节点，这里记下 id 供节点组装时一并清理。
  const disabledAscIds = new Set()
  for (let i = 0; i < asc.rows; i += 1) {
    const ascName = String(asc.cols.Name?.[i] ?? '')
    if (ascName.includes('DNT-UNUSED')) {
      disabledAscIds.add(String(asc.cols.Id?.[i] ?? ''))
    }
  }
  const masteryGroups = readTable(asBuffer(masteryGroupsBytes), 'passiveskillmasterygroups.datc64', tableSchema(schema, 'PassiveSkillMasteryGroups'))
  const masteryArt = readTable(asBuffer(masteryArtBytes), 'passiveskilltreemasteryart.datc64', tableSchema(schema, 'PassiveSkillTreeMasteryArt'))
  const classOverrides = readTable(asBuffer(classOverrideBytes), 'classpassiveskilloverrides.datc64', tableSchema(schema, 'ClassPassiveSkillOverrides'))
  const ascOverrides = readTable(asBuffer(ascOverrideBytes), 'ascendancypassiveskilloverrides.datc64', tableSchema(schema, 'AscendancyPassiveSkillOverrides'))
  const variants = readTable(asBuffer(variantBytes), 'passiveskillvariants.datc64', tableSchema(schema, 'PassiveSkillVariants'))
  const variantTypes = readTable(asBuffer(variantTypeBytes), 'passiveskillvarianttypes.datc64', tableSchema(schema, 'PassiveSkillVariantTypes'))
  const skillGems = skillGemBytes
    ? readTablePrefix(asBuffer(skillGemBytes), 'skillgems.datc64', tableSchema(schema, 'SkillGems'))
    : null
  const baseItems = baseItemBytes
    ? readTablePrefix(asBuffer(baseItemBytes), 'baseitemtypes.datc64', tableSchema(schema, 'BaseItemTypes'))
    : null

  // PassiveSkills.MasteryGroup -> PassiveSkillMasteryGroups.Art -> PassiveSkillTreeMasteryArt.ActiveEffectImage
  const effectImageByRow = new Map()
  for (let i = 0; i < passives.rows; i += 1) {
    const groupRow = passives.cols.MasteryGroup?.[i]
    if (groupRow == null || groupRow < 0 || groupRow >= masteryGroups.rows) continue
    const artRow = masteryGroups.cols.Art?.[groupRow]
    if (artRow == null || artRow < 0 || artRow >= masteryArt.rows) continue
    const pattern = String(masteryArt.cols.ActiveEffectImage?.[artRow] ?? '')
    if (!pattern) continue
    const image = /\.(png|dds|jpe?g|webp)$/i.test(pattern) ? pattern.replace(/\.(png|dds|jpe?g|webp)$/i, '.png') : `${pattern}.png`
    effectImageByRow.set(i, image)
  }

  // PassiveSkills 按 PassiveSkillGraphId 建索引（升序、跳过重复，与基线一致）
  const byGraph = new Map()
  const byId = new Map()
  const statIdByRow = statsTable.cols.Id
  for (let i = 0; i < passives.rows; i++) {
    const graphId = Number(passives.cols.PassiveSkillGraphId?.[i] ?? 0)
    const pid = String(passives.cols.Id?.[i] ?? '')
    if (pid && !byId.has(pid)) byId.set(pid, i)
    if (!graphId || byGraph.has(graphId)) continue
    const refs = passives.cols.Stats?.[i]
    const statIds = Array.isArray(refs)
      ? refs.filter((row) => row != null).map((row) => String(statIdByRow[row] ?? '')).filter(Boolean)
      : []
    const values = []
    for (let n = 1; n <= statIds.length; n++) {
      values.push(Number(passives.cols[`Stat${n}Value`]?.[i] ?? 0))
    }
    byGraph.set(graphId, { index: i, statIds, values })
  }
  log(`  PassiveSkills ${passives.rows} 行，可用 graphId ${byGraph.size}`)

  const variantTypeById = new Map()
  for (let i = 0; i < variantTypes.rows; i += 1) {
    const id = String(variantTypes.cols.Id?.[i] ?? '')
    if (id) variantTypeById.set(id, i)
  }
  const variantsByType = new Map()
  for (let i = 0; i < variants.rows; i += 1) {
    const type = variants.cols.Type?.[i]
    const row = variants.cols.Variant?.[i]
    if (type == null || type < 0 || row == null || row < 0) continue
    if (!variantsByType.has(type)) variantsByType.set(type, [])
    variantsByType.get(type).push(row)
  }
  function variantTypeOf(index) {
    const typed = passives.cols.VariantType?.[index]
    const typeId = typed != null && typed >= 0 ? String(variantTypes.cols.Id?.[typed] ?? '') : ''
    if (typed != null && typed >= 0 && typeId.startsWith('Ascendancy')) return typed
    // Path Seeker 的 Id 等于变体类型名，但本行 VariantType 为空，选项也不在 PassiveSkillVariants 里。
    const typeFromId = variantTypeById.get(String(passives.cols.Id?.[index] ?? ''))
    if (typeFromId != null && String(variantTypes.cols.Id?.[typeFromId] ?? '').startsWith('Ascendancy')) return typeFromId
    return null
  }
  function variantMemberRows(index, type) {
    const listed = variantsByType.get(type) ?? []
    if (listed.length) return listed
    const parentId = String(passives.cols.Id?.[index] ?? '')
    const stem = parentId.replace(/Choice_?$/, '')
    if (!stem || stem === parentId) return []
    const members = []
    for (let i = index + 1; i < passives.rows; i += 1) {
      const id = String(passives.cols.Id?.[i] ?? '')
      if (!id.startsWith(stem)) break
      const stats = passives.cols.Stats?.[i]
      const hasStats = Array.isArray(stats) && stats.some((row) => row != null)
      if (!hasStats && (passives.cols.GrantedSkill?.[i] == null || passives.cols.GrantedSkill[i] < 0)) continue
      members.push(i)
    }
    return members
  }
  function variantEffectsOf(index) {
    const type = variantTypeOf(index)
    if (type == null) return null
    const effects = []
    for (const row of variantMemberRows(index, type)) {
      const effect = Number(passives.cols.PassiveSkillGraphId?.[row] ?? 0)
      if (!effect) continue
      const granted = grantedSkillOf(row)
      const stats = statsAt(row)
      const entry = {
        effect,
        stats: stats.length || !granted ? stats : [`Grants Skill: {${granted.typeLine}}`],
      }
      if (granted) entry.grantedSkill = granted
      effects.push(entry)
    }
    return effects.length ? effects : null
  }
  function unlockConstraintOf(index) {
    const unlocked = passives.cols.UnlockedBy?.[index]
    const nodes = Array.isArray(unlocked)
      ? unlocked.map((row) => Number(passives.cols.PassiveSkillGraphId?.[row] ?? 0)).filter(Boolean)
      : []
    const ascRow = passives.cols.VisibleForAscendancy?.[index]
    const ascendancy = ascRow != null && ascRow >= 0 ? String(asc.cols.Id?.[ascRow] ?? '') : ''
    if (!nodes.length && !ascendancy) return null
    return {
      ...(nodes.length ? { nodes } : {}),
      ...(ascendancy ? { ascendancy } : {}),
    }
  }

  log('[4/5] 渲染英文效果描述')
  const enChain = [
    buildStatIndex(syntheticCsd(parseCsd(passiveCsd), 'English')),
    buildStatIndex(syntheticCsd(parseCsd(statCsd), 'English')),
  ]
  // 按行号取 statIds/values
  const rowAt = new Map()
  for (const row of byGraph.values()) rowAt.set(row.index, row)
  function statsAt(index) {
    const row = rowAt.get(index) ?? statsRow(index)
    if (!row || !row.statIds.length) return []
    return renderBlock(enChain, row.statIds, row.values).lines.map((line) => line.replace(/\\n/g, '\n'))
  }
  function statsRow(index) {
    const refs = passives.cols.Stats?.[index]
    const statIds = Array.isArray(refs)
      ? refs.filter((row) => row != null).map((row) => String(statIdByRow[row] ?? '')).filter(Boolean)
      : []
    const values = []
    for (let n = 1; n <= statIds.length; n++) {
      values.push(Number(passives.cols[`Stat${n}Value`]?.[index] ?? 0))
    }
    return { index, statIds, values }
  }
  function grantedSkillOf(index) {
    const gemRow = passives.cols.GrantedSkill?.[index]
    if (gemRow == null || gemRow < 0 || !skillGems || !baseItems) return undefined
    const itemRow = skillGems.cols.BaseItemType?.[gemRow]
    if (itemRow == null || itemRow < 0) return undefined
    const typeLine = String(baseItems.cols.Name?.[itemRow] ?? '')
    return typeLine ? { typeLine } : undefined
  }
  function flavourLines(index) {
    const text = passives.cols.FlavourText?.[index]
    if (!text) return undefined
    return String(text).split(/\r\n|\n/).filter(Boolean)
  }

  function semantic(skill) {
    const row = byGraph.get(skill)
    if (!row) return null
    const c = passives.cols
    const i = row.index
    // CSD 模板里的 \n 是字面两字符；GGG 导出写成真实换行。
    const stats = row.statIds.length
      ? renderBlock(enChain, row.statIds, row.values).lines.map((line) => line.replace(/\\n/g, '\n'))
      : []
    // 未实装占位节点：名字带 [DNT] 的行是 GGG 标记的废弃占位；Name 与 Stats 皆空的行
    // 是升华盘预留空壳。两者都不渲染。涂油节点（IsAnointmentOnly）有名字和 stats，保留。
    const rawName = String(c.Name?.[i] ?? '')
    const isPlaceholder = rawName.includes('[DNT') || (!rawName && !row.statIds.length)
    return {
      id: String(c.Id?.[i] ?? ''),
      name: rawName,
      icon: iconPath(c.Icon_DDSFile?.[i]),
      stats,
      isPlaceholder,
      isKeystone: Boolean(c.IsKeystone?.[i]),
      isNotable: Boolean(c.IsNotable?.[i]),
      isJewelSocket: Boolean(c.IsJewelSocket?.[i]),
      // mastery hub 是纯图标节点（IsJustIcon）且挂了 MasteryGroup；普通节点也可能有 MasteryGroup。
      isMastery: Boolean(c.IsJustIcon?.[i]) && c.MasteryGroup?.[i] != null && c.MasteryGroup?.[i] !== -1,
      isMultipleChoice: Boolean(c.IsMultipleChoice?.[i]),
      isMultipleChoiceOption: Boolean(c.IsMultipleChoiceOption?.[i]),
      isAttribute: Boolean(c.IsAttribute?.[i]),
      isAscendancyStart: Boolean(c.IsAscendancyStartingNode?.[i]),
      flavourText: c.FlavourText?.[i] ? String(c.FlavourText[i]) : undefined,
      ascendancy: c.Ascendancy?.[i],
      activeEffectImage: effectImageByRow.get(i),
      unlockConstraint: unlockConstraintOf(i),
      variantEffects: variantEffectsOf(i),
    }
  }

  function overrideRecord(graphId) {
    const row = byGraph.get(graphId)
    if (!row) return null
    const i = row.index
    const name = String(passives.cols.Name?.[i] ?? '')
    if (!name || name.includes('[DNT')) return null
    const record = {
      id: String(passives.cols.Id?.[i] ?? ''),
      skill: graphId,
      name,
      icon: iconPath(passives.cols.Icon_DDSFile?.[i]),
      stats: statsAt(i),
    }
    const granted = grantedSkillOf(i)
    if (!record.stats.length && granted) record.stats = [`Grants Skill: {${granted.typeLine}}`]
    if (passives.cols.IsNotable?.[i]) record.isNotable = true
    const ascRow = passives.cols.Ascendancy?.[i]
    if (ascRow != null && asc.cols.Id?.[ascRow]) record.ascendancyId = String(asc.cols.Id[ascRow])
    if (granted) record.grantedSkill = granted
    const flavour = flavourLines(i)
    if (flavour) record.flavourText = flavour
    return record
  }

  // 职业 / 升华的节点显示覆盖：GGPK 的 ClassPassiveSkillOverrides、
  // AscendancyPassiveSkillOverrides 用行号分别指向 Characters / Ascendancy 和
  // PassiveSkills。被覆盖的节点留在原位置，只换成覆盖行的名字 / 词缀 / 图标；
  // 覆盖行本身不进 .psg 布局，必须作为「仅展示」节点一并写进 nodes，
  // 否则 tree-core 的 classOverrideNode 查不到目标，切职业 / 升华时图标不换。
  const layoutSkills = new Set()
  for (const g of layout.groups) for (const n of g.nodes) layoutSkills.add(n.skill)
  const displayOnlySkills = new Set()
  function overridePairsByOwner(table, ownerColumn) {
    const byOwner = new Map()
    for (let i = 0; i < table.rows; i += 1) {
      const ownerRow = table.cols[ownerColumn]?.[i]
      const baseRow = table.cols.SkillToOverride?.[i]
      const repRow = table.cols.Override?.[i]
      if (ownerRow == null || baseRow == null || repRow == null) continue
      const baseSkill = Number(passives.cols.PassiveSkillGraphId?.[baseRow] ?? 0)
      const repSkill = Number(passives.cols.PassiveSkillGraphId?.[repRow] ?? 0)
      if (!baseSkill || !repSkill || !layoutSkills.has(baseSkill)) continue
      if (!byOwner.has(ownerRow)) byOwner.set(ownerRow, {})
      byOwner.get(ownerRow)[baseSkill] = repSkill
      if (!layoutSkills.has(repSkill)) displayOnlySkills.add(repSkill)
    }
    return byOwner
  }
  const classPairsByRow = overridePairsByOwner(classOverrides, 'CharacterToOverrideFor')
  const ascPairsByRow = overridePairsByOwner(ascOverrides, 'AscendancyToOverrideFor')

  log('[5/5] 组装 data.json')
  // group id -> 中心，skill -> group id
  const groupCentre = new Map()
  const groupOfSkill = new Map()
  layout.groups.forEach((g, idx) => {
    groupCentre.set(idx + 1, g)
    for (const n of g.nodes) groupOfSkill.set(n.skill, idx + 1)
  })
  // skill -> 计算后的坐标
  const posOfSkill = new Map()
  for (const g of layout.groups) {
    for (const n of g.nodes) posOfSkill.set(n.skill, nodePosition(g, n.orbit, n.orbitIndex))
  }

  // 入边
  const inOf = new Map()
  for (const e of layout.edges) {
    if (!inOf.has(e.to)) inOf.set(e.to, [])
    inOf.get(e.to).push(String(e.from))
  }

  // 未实装占位节点整条链路剔除：不进 nodes、不改 group/edges、不留 in/out 引用。
  // 先扫全表识别空壳，再组装，确保清理引用时 excluded 已完整。
  const excluded = new Set()
  for (const g of layout.groups) {
    for (const n of g.nodes) {
      const sem = semantic(n.skill)
      if (!sem) continue
      if (sem.isPlaceholder) {
        excluded.add(n.skill)
        continue
      }
      // 未启用升华盘（Name 带 [DNT-UNUSED]）的全部节点一并剔除。
      // 这些节点本身名字被清成空串、stats 有内容，不会命中 isPlaceholder。
      if (sem.id.startsWith('Ascendancy')) {
        for (const ascId of disabledAscIds) {
          if (ascId && sem.id.startsWith(`Ascendancy${ascId}`)) {
            excluded.add(n.skill)
            break
          }
        }
        if (excluded.has(n.skill)) continue
      }
      // GGG 导出还会剔除 stats 正文带 DNT-UNUSED 的废弃节点。
      if (sem.stats.some((line) => line.includes('DNT-UNUSED'))) {
        excluded.add(n.skill)
      }
    }
  }
  log(`  未实装占位节点剔除 ${excluded.size} 个（含 ${disabledAscIds.size} 个未启用升华）`)

  const nodes = {}
  for (const g of layout.groups) {
    for (const n of g.nodes) {
      if (excluded.has(n.skill)) continue
      const sem = semantic(n.skill)
      const pos = posOfSkill.get(n.skill)
      // GGPK 里未启用的占位节点名带 [DNT-UNUSED] 前缀；GGG 导出把它们当空名。
      const rawName = sem?.name ?? ''
      const name = rawName.startsWith('[DNT-UNUSED]') ? '' : rawName
      const node = {
        id: sem?.id ?? String(n.skill),
        skill: n.skill,
        name,
        icon: sem?.icon ?? '',
        stats: sem?.stats ?? [],
        group: groupOfSkill.get(n.skill) ?? -1,
        orbit: n.orbit,
        orbitIndex: n.orbitIndex,
        x: r2(pos.x),
        y: r2(pos.y),
        out: n.out.filter((id) => !excluded.has(id)).map(String),
        in: (inOf.get(n.skill) ?? []).filter((id) => !excluded.has(Number(id))),
        edges: [],
      }
      if (sem && name) {
        if (sem.isKeystone) node.isKeystone = true
        if (sem.isNotable) node.isNotable = true
        if (sem.isJewelSocket) node.isJewelSocket = true
        if (sem.isMastery) {
          node.isMastery = true
          if (sem.activeEffectImage) node.activeEffectImage = sem.activeEffectImage
        }
        if (sem.isMultipleChoice) node.isMultipleChoice = true
        if (sem.isMultipleChoiceOption) node.isMultipleChoiceOption = true
        if (sem.isAttribute) node.isGenericAttribute = true
        if (sem.isAscendancyStart) node.isAscendancyStart = true
        if (sem.flavourText) node.flavourText = sem.flavourText
        if (sem.ascendancy != null && asc.cols.Id?.[sem.ascendancy]) {
          node.ascendancyId = String(asc.cols.Id[sem.ascendancy])
        }
        if (sem.unlockConstraint) node.unlockConstraint = sem.unlockConstraint
        if (sem.variantEffects) {
          node.isMultipleChoiceVariant = true
          node.variantEffects = sem.variantEffects
        }
      }
      const classStart = layout.classStartIndex.get(n.skill)
      if (classStart) node.classStartIndex = classStart
      nodes[n.skill] = node
    }
  }
  // 覆盖行不在 .psg 布局里，只作为名称/词缀/图标的查找目标。没有 group 与坐标，
  // tree-core 会保留在 data.nodes 里供 classOverrideNode 查询，但不会画到树上。
  let displayOnlyCount = 0
  for (const skill of displayOnlySkills) {
    const sem = semantic(skill)
    if (!sem || sem.isPlaceholder || !sem.name || nodes[skill]) continue
    nodes[skill] = {
      id: sem.id,
      skill,
      name: sem.name,
      icon: sem.icon,
      stats: sem.stats,
      displayOnly: true,
    }
    displayOnlyCount += 1
  }
  log(`  仅展示的覆盖节点 ${displayOnlyCount} 个`)

  // edges：显式 orbit 用 .psg 的符号定弯向；同组同 orbit 的弦沿该 orbit 走短弧。
  // 任一端点是空壳的边整条剔除。
  const edges = []
  for (const e of layout.edges) {
    if (excluded.has(e.from) || excluded.has(e.to)) continue
    const a = posOfSkill.get(e.from), b = posOfSkill.get(e.to)
    if (!a || !b) continue
    const row = { from: e.from, to: e.to }
    if (e.orbit > 0) {
      row.orbit = e.orbit
      const centre = arcCentre(a, b, e.orbit, e.side)
      if (centre) {
        row.orbitX = r2(centre.x)
        row.orbitY = r2(centre.y)
      }
    } else {
      const na = nodes[e.from], nb = nodes[e.to]
      if (na && nb && na.group === nb.group && na.orbit === nb.orbit && na.orbit > 0) {
        const slots = ORBITS[na.orbit][1]
        const delta = (na.orbitIndex - nb.orbitIndex + slots) % slots
        const side = delta < slots / 2 ? -1 : 1
        const centre = arcCentre(a, b, na.orbit - 1, side)
        if (centre) {
          row.orbitX = r2(centre.x)
          row.orbitY = r2(centre.y)
        }
      }
    }
    edges.push(row)
  }

  // classes + ascendancies
  const ascendanciesByChar = new Map()
  const ascRefByRow = new Map()
  for (let i = 0; i < asc.rows; i++) {
    const id = String(asc.cols.Id?.[i] ?? '')
    const ascName = String(asc.cols.Name?.[i] ?? '')
    // GGPK 保留未启用升华的占位行（name 带 [DNT-UNUSED]），GGG 导出会剔除。
    if (!id || ascName.includes('DNT-UNUSED')) continue
    const charRow = asc.cols.Character?.[i]
    if (!ascendanciesByChar.has(charRow)) ascendanciesByChar.set(charRow, [])
    // GGPK 的 TreeRegionVector/Angle 是极坐标；GGG 导出转成笛卡尔偏移：
    //   offsetX = -v·sin(angle°)   offsetY = v·cos(angle°)
    const vector = Number(asc.cols.TreeRegionVector?.[i] ?? 0)
    const angle = Number(asc.cols.TreeRegionAngle?.[i] ?? 0) * Math.PI / 180
    const list = ascendanciesByChar.get(charRow)
    ascRefByRow.set(i, { charRow, index: list.length })
    // BaseAscendancy 指向被替代的升华（Abyssal Lich 玩在 Lich 的盘上）。
    // tree-core 靠 replaces 找到起点并平移整盘；缺了它这个升华会被归一化丢掉。
    const baseRow = asc.cols.BaseAscendancy?.[i]
    const replaces = baseRow != null && baseRow >= 0 && baseRow < asc.rows
      ? String(asc.cols.Id?.[baseRow] ?? '')
      : ''
    list.push({
      id,
      name: ascName,
      ...(replaces ? { replaces } : {}),
      offsetX: r2(-vector * Math.sin(angle)),
      offsetY: r2(vector * Math.cos(angle)),
    })
  }
  const classes = []
  const classIndexByRow = new Map()
  for (let i = 0; i < chars.rows; i++) {
    const name = String(chars.cols.Name?.[i] ?? '')
    if (!name) continue
    classIndexByRow.set(i, classes.length)
    classes.push({
      name,
      base_str: Number(chars.cols.BaseStrength?.[i] ?? 0),
      base_dex: Number(chars.cols.BaseDexterity?.[i] ?? 0),
      base_int: Number(chars.cols.BaseIntelligence?.[i] ?? 0),
      image: iconPath(chars.cols.PassiveTreeImage?.[i]),
      image_offset_x: 0,
      image_offset_y: 0,
      ascendancies: ascendanciesByChar.get(i) ?? [],
    })
  }
  let classPairCount = 0
  for (const [row, pairs] of classPairsByRow) {
    const idx = classIndexByRow.get(row)
    if (idx == null || !Object.keys(pairs).length) continue
    classes[idx].overridePairs = pairs
    classPairCount += Object.keys(pairs).length
  }
  let ascPairCount = 0
  for (const [row, pairs] of ascPairsByRow) {
    const ref = ascRefByRow.get(row)
    const target = ref && ascendanciesByChar.get(ref.charRow)?.[ref.index]
    if (!target || !Object.keys(pairs).length) continue
    target.overridePairs = pairs
    ascPairCount += Object.keys(pairs).length
  }
  log(`  职业显示覆盖 ${classPairCount} 组，升华显示覆盖 ${ascPairCount} 组`)

  // skillOverrides：属性三选一给 normalizeGggTree；变体选项给升华选择和 skillOverrides 对照。
  const skillOverrides = {}
  for (const pid of ['generic_attribute_dexterity', 'generic_attribute_strength', 'generic_attribute_intelligence_']) {
    const i = byId.get(pid)
    if (i == null) continue
    const c = passives.cols
    const graphId = Number(c.PassiveSkillGraphId?.[i] ?? 0)
    if (!graphId) continue
    skillOverrides[String(graphId)] = {
      id: pid,
      skill: graphId,
      name: String(c.Name?.[i] ?? ''),
      icon: iconPath(c.Icon_DDSFile?.[i]),
      stats: statsAt(i),
    }
  }
  let variantOverrideCount = 0
  for (const node of Object.values(nodes)) {
    for (const effect of node.variantEffects ?? []) {
      const key = String(effect.effect)
      if (skillOverrides[key]) continue
      const record = overrideRecord(effect.effect)
      if (!record) continue
      skillOverrides[key] = record
      variantOverrideCount += 1
    }
  }
  log(`  变体覆盖 ${variantOverrideCount} 项，解锁节点 ${Object.values(nodes).filter((node) => node.unlockConstraint).length} 个，变体节点 ${Object.values(nodes).filter((node) => node.isMultipleChoiceVariant).length} 个`)

  // jewelSlots：GGPK 全表所有 IsJewelSocket 的 graphId（含不在主树里的升华/替代槽位）
  const jewelSlots = []
  for (let i = 0; i < passives.rows; i++) {
    if (!passives.cols.IsJewelSocket?.[i]) continue
    const graphId = Number(passives.cols.PassiveSkillGraphId?.[i] ?? 0)
    if (graphId) jewelSlots.push(graphId)
  }

  // bounds
  const kept = (skill) => !excluded.has(skill)
  const allX = [...posOfSkill.entries()].filter(([skill]) => kept(skill)).map(([, p]) => p.x)
  const allY = [...posOfSkill.entries()].filter(([skill]) => kept(skill)).map(([, p]) => p.y)
  const result = {
    tree: 'Default',
    classes,
    groups: Object.fromEntries(layout.groups.map((g, idx) => {
      const members = g.nodes.filter((n) => kept(n.skill))
      return [String(idx + 1), {
        x: r2(g.x),
        y: r2(g.y),
        orbits: [...new Set(members.map((n) => n.orbit))],
        nodes: members.map((n) => String(n.skill)),
      }]
    })),
    nodes,
    edges,
    skillOverrides,
    jewelSlots,
    min_x: Math.round(Math.min(...allX)),
    min_y: Math.round(Math.min(...allY)),
    max_x: Math.round(Math.max(...allX)),
    max_y: Math.round(Math.max(...allY)),
  }

  await mkdir(dataDir, { recursive: true })
  const temp = `${outFile}.tmp`
  await writeFile(temp, JSON.stringify(result))
  await rename(temp, outFile)
  const info = await stat(outFile)
  log(`  写入 ${path.relative(root, outFile)} ${(info.size / 1024 / 1024).toFixed(1)} MB`)
  log(`  完成，${((Date.now() - started) / 1000).toFixed(1)}s`)
} catch (error) {
  if (loader) loader.close()
  log(`失败：${error instanceof Error ? error.stack ?? error.message : String(error)}`)
  process.exitCode = 1
}
