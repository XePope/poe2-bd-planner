import type { TreeData } from '@poe2-toolkit/tree-core'
import type { PassiveIdIndex } from '../data/passiveIds'
import { MAX_GEM_LEVEL, MAX_SUPPORTS } from './slots'

export const DRAFT_KEY = 'poe2-bd-planner:document'

/** 等级区间。官方字段 `level_interval` 可以是数组，也可以是单个等级（从该等级到 100）。省略表示不限等级。 */
export type LevelInterval = [number, number]

/**
 * 武器组编号。1/2 是游戏原生两组；3 只在决斗者的武器大师升华下开放（第三武器组）。
 * 存档里的数字按原文识别，数据层不区分职业，谁能选第 3 组由界面控制。
 */
export type WeaponSet = 1 | 2 | 3

/** 从外部文件或 MCP 参数收武器组时统一走这里，拦掉 0、4 等脏值。 */
export function isWeaponSet(value: unknown): value is WeaponSet {
  return value === 1 || value === 2 || value === 3
}

/**
 * 规划器专属的阶段归属。游戏不读这个字段。
 * 阶段之间靠它隔离记录，等级区间只负责游戏里的等级显示。
 */
export type StageOwned = {
  planner_stage_id?: string
  /** 导出合并共用天赋时写入，导入时展开为逐阶段记录；展开后从内部对象移除。 */
  planner_shared_stages?: string[]
  /** 合并记录里每个阶段原本的武器组；游戏不读，仅用于本工具导入还原。 */
  planner_shared_weapon_sets?: Record<string, WeaponSet>
  /** 合并记录里每个阶段原本的变体选择；游戏不读。 */
  planner_shared_variants?: Record<string, number>
}

export interface BuildPassive extends StageOwned {
  id: string
  level_interval?: LevelInterval
  weapon_set?: WeaponSet
  additional_text?: string
  /** 战争之课等变体节点选中的选项 skill；游戏不读。 */
  planner_variant?: number
}

export interface BuildSupport {
  id: string
  level_interval?: LevelInterval
  additional_text?: string
  /** 辅助宝石等级。游戏的 Build 不读这个字段。 */
  gem_level?: number
}

export interface BuildSkill extends StageOwned {
  id: string
  level_interval?: LevelInterval
  additional_text?: string
  support_skills?: BuildSupport[]
  /** 技能宝石等级。游戏的 Build 不读这个字段。 */
  gem_level?: number
  /** 导出时由升华技能串联的主动石派生；导入时丢弃。游戏不读这个字段。 */
  planner_linked_from?: string
}

/** 辅助宝石 id 末段以 Support 开头。GGPK 宝石目录 1071 颗按此规则零误判。 */
function isSupportGemId(id: string): boolean {
  const leaf = id.split('/').pop() ?? ''
  return /^Support/.test(leaf)
}

export interface BuildInventorySlot extends StageOwned {
  inventory_id: string
  slot_x?: number
  slot_y?: number
  level_interval?: LevelInterval
  unique_name?: string
  additional_text?: string
}

/**
 * 天赋标签贴。锚定一个天赋点，贴纸本体可拖动，指引线始终指向该点。
 * 主要用来记录天赋点的分配顺序：序号由它在 stickers 数组里的下标决定，
 * 在侧栏列表里拖动顺序会同步改号，text 只是可选的自定义备注。
 * dx/dy 是贴纸中心相对节点中心的世界坐标偏移，缩放平移时贴纸随树一起动。
 * 游戏不读这个结构；它挂在 planner.stages 上随阶段走。
 */
export interface PassiveSticker {
  id: string
  /** PassiveSkills 表的字符串 id，与 passives 记录的 id 一致。 */
  passive_id: string
  /** 可选的自定义备注；留空时贴纸只显示顺序号。 */
  text: string
  dx: number
  dy: number
}

/** 阶段名称和说明。记录通过 planner_stage_id 归属到阶段，等级区间只用于游戏显示。 */
export interface PlannerStage {
  id: string
  name: string
  notes: string
  level_interval: LevelInterval
  stickers?: PassiveSticker[]
}

/**
 * 官方 Build 没有落点的内容。
 * 职业 id 在还没选升华时放在这里；阶段名称和说明也在这里。
 * 游戏读取 .build 时不使用这个对象。
 */
export interface PlannerData {
  /** 职业 id，与天赋树 classes[].name 相同，也是升华 id 的前缀。例如 Monk。 */
  class: string
  stages: PlannerStage[]
}

/**
 * 存档就是 Build Planner 的 Build 对象。
 * ascendancy 用升华 id，职业名加序号，例如 Monk1。
 * passives 的 id 用 PassiveSkills 表的字符串，例如 dexterity46。
 * skills 的 id 用 BaseItemTypes 表的 id。
 * inventory_slots 的 inventory_id 用 BuildPlannerInventories 指向的 Inventories id，例如 Weapon1、Offhand1。
 */
export interface BuildDocument {
  name: string
  author?: string
  link?: string
  description?: string
  ascendancy?: string
  passives: BuildPassive[]
  skills: BuildSkill[]
  inventory_slots: BuildInventorySlot[]
  planner: PlannerData
}

export interface BuildLookup {
  classByInternalId: Readonly<Record<string, string>>
  nameByInternalId: Readonly<Record<string, string>>
  internalByName: Readonly<Record<string, string>>
  passiveIdBySkill: Readonly<Record<number, string>>
  skillByPassiveId: Readonly<Record<string, number>>
}

export interface StageEntries {
  stage: PlannerStage
  passives: BuildPassive[]
  skills: { index: number; skill: BuildSkill }[]
  slots: BuildInventorySlot[]
}

export class DocumentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DocumentError'
  }
}

export function newId(): string {
  return crypto.randomUUID()
}

export function lookupFromGame(tree: TreeData | null, passiveIds: PassiveIdIndex): BuildLookup {
  const classByInternalId: Record<string, string> = {}
  const nameByInternalId: Record<string, string> = {}
  const internalByName: Record<string, string> = {}
  for (const klass of tree?.classes ?? []) {
    for (const ascendancy of klass.ascendancies) {
      internalByName[ascendancy.id] = ascendancy.internalId ?? ''
      internalByName[ascendancy.name] = ascendancy.internalId ?? ''
      if (!ascendancy.internalId) {
        continue
      }
      classByInternalId[ascendancy.internalId] = klass.name
      nameByInternalId[ascendancy.internalId] = ascendancy.id
    }
  }
  return {
    classByInternalId,
    nameByInternalId,
    internalByName,
    passiveIdBySkill: passiveIds.bySkill,
    skillByPassiveId: passiveIds.byPassiveId,
  }
}

export function createDefaultDocument(): BuildDocument {
  return {
    name: '未命名 BD',
    passives: [],
    skills: [],
    inventory_slots: [],
    planner: {
      class: '',
      stages: [
        stageRecord('开荒', [1, 20]),
        stageRecord('过渡', [21, 60]),
        stageRecord('终局成型', [61, 100]),
      ],
    },
  }
}

function stageRecord(name: string, levelInterval: LevelInterval, notes = ''): PlannerStage {
  return { id: newId(), name, notes, level_interval: levelInterval }
}

export function readInterval(value: unknown): LevelInterval | undefined {
  if (Array.isArray(value) && value.length >= 2) {
    const min = Number(value[0])
    const max = Number(value[1])
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return orderedInterval(min, max)
    }
  }
  if (Array.isArray(value) && value.length === 1 && Number.isFinite(Number(value[0]))) {
    return orderedInterval(Number(value[0]), 100)
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return orderedInterval(value, 100)
  }
  return undefined
}

export function orderedInterval(min: number, max: number): LevelInterval {
  const a = clampLevel(min)
  const b = clampLevel(max)
  return a <= b ? [a, b] : [b, a]
}

function clampLevel(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
}

function sameInterval(a: LevelInterval | undefined, b: LevelInterval | undefined): boolean {
  if (!a || !b) {
    return false
  }
  return a[0] === b[0] && a[1] === b[1]
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DocumentError(`${label}格式不正确`)
  }
  return value as Record<string, unknown>
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function optionalText(value: unknown): string | undefined {
  const text = asString(value).trim()
  return text || undefined
}

export function normalizeDocument(value: unknown, lookup?: BuildLookup): BuildDocument {
  const row = asRecord(value, 'BD 文件')
  if (typeof row.name !== 'string') {
    throw new DocumentError('这不是游戏的 .build 文件')
  }
  const planner = normalizePlanner(row.planner, collectIntervals(row))
  const ascendancy = optionalText(row.ascendancy)
  if (ascendancy && !planner.class && lookup?.classByInternalId[ascendancy]) {
    planner.class = lookup.classByInternalId[ascendancy]
  }
  const passives = normalizePassives(row.passives)
  const skills = normalizeSkills(row.skills)
  const inventory_slots = normalizeSlots(row.inventory_slots)
  expandSharedPassives(planner, passives)
  assignStageOwnership(planner, passives, skills, inventory_slots)
  return {
    name: row.name.trim() || '未命名 BD',
    ...(optionalText(row.author) ? { author: optionalText(row.author) } : {}),
    ...(optionalText(row.link) ? { link: optionalText(row.link) } : {}),
    ...(optionalText(row.description) ? { description: optionalText(row.description) } : {}),
    ...(ascendancy ? { ascendancy } : {}),
    passives,
    skills,
    inventory_slots,
    planner,
  }
}

type StageOwnedRecord = StageOwned & { level_interval?: LevelInterval }

/**
 * 导出时把跨阶段共用的天赋合并成一条，导入时按 planner_shared_stages 展开回每条记录，
 * 并恢复各自阶段的等级区间。未列出的阶段引用直接忽略。
 */
function expandSharedPassives(planner: PlannerData, passives: BuildPassive[]): void {
  const stageById = new Map(planner.stages.map((stage) => [stage.id, stage]))
  const expanded: BuildPassive[] = []
  for (const passive of passives) {
    const shared = passive.planner_shared_stages
    const sharedSets = passive.planner_shared_weapon_sets
    const sharedVariants = passive.planner_shared_variants
    delete passive.planner_shared_stages
    delete passive.planner_shared_weapon_sets
    delete passive.planner_shared_variants
    if (!shared?.length) {
      expanded.push(passive)
      continue
    }
    for (const stageId of shared) {
      const stage = stageById.get(stageId)
      if (!stage) {
        continue
      }
      const copy: BuildPassive = {
        ...structuredClone(passive),
        planner_stage_id: stageId,
        level_interval: stage.level_interval,
      }
      const weapon = sharedSets?.[stageId]
      if (isWeaponSet(weapon)) {
        copy.weapon_set = weapon
      } else {
        delete copy.weapon_set
      }
      const variant = sharedVariants?.[stageId]
      if (typeof variant === 'number' && Number.isFinite(variant)) {
        copy.planner_variant = variant
      } else if (sharedVariants) {
        delete copy.planner_variant
      }
      expanded.push(copy)
    }
  }
  passives.splice(0, passives.length, ...expanded)
}

/** 旧文件没有阶段标记：按等级区间推断归属，推断不到就归到第一个阶段。 */
function assignStageOwnership(planner: PlannerData, ...lists: StageOwnedRecord[][]): void {
  const ids = new Set(planner.stages.map((stage) => stage.id))
  const fallback = planner.stages[0]?.id
  for (const list of lists) {
    for (const entry of list) {
      if (entry.planner_stage_id && ids.has(entry.planner_stage_id)) {
        continue
      }
      const matched = planner.stages.find((stage) => sameInterval(stage.level_interval, entry.level_interval))
      if (matched) {
        entry.planner_stage_id = matched.id
      } else if (fallback) {
        entry.planner_stage_id = fallback
      }
    }
  }
}

function collectIntervals(row: Record<string, unknown>): LevelInterval[] {
  const found: LevelInterval[] = []
  const lists = [row.passives, row.skills, row.inventory_slots]
  for (const list of lists) {
    if (!Array.isArray(list)) {
      continue
    }
    for (const entry of list) {
      const record = entry && typeof entry === 'object' ? entry as Record<string, unknown> : null
      const interval = readInterval(record?.level_interval)
      if (interval && !found.some((item) => sameInterval(item, interval))) {
        found.push(interval)
      }
    }
  }
  return found
}

function normalizePlanner(value: unknown, intervals: LevelInterval[]): PlannerData {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  const stages = Array.isArray(row.stages)
    ? row.stages.map((entry, index) => normalizePlannerStage(entry, index)).filter((entry): entry is PlannerStage => Boolean(entry))
    : []
  if (!stages.length) {
    const source = intervals.length ? intervals : [[1, 100] as LevelInterval]
    for (const interval of source) {
      stages.push(stageRecord(source.length === 1 ? '全程' : `Lv ${interval[0]}-${interval[1]}`, interval))
    }
  }
  return {
    class: asString(row.class).trim(),
    stages,
  }
}

function normalizePlannerStage(value: unknown, index: number): PlannerStage | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const row = value as Record<string, unknown>
  const interval = readInterval(row.level_interval) ?? [1, 100]
  const stage: PlannerStage = {
    id: asString(row.id).trim() || newId(),
    name: asString(row.name).trim() || `阶段 ${index + 1}`,
    notes: asString(row.notes),
    level_interval: interval,
  }
  const stickers = normalizeStickers(row.stickers)
  if (stickers.length) {
    stage.stickers = stickers
  }
  return stage
}

function normalizeStickers(value: unknown): PassiveSticker[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: PassiveSticker[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') {
      continue
    }
    const row = entry as Record<string, unknown>
    const passiveId = asString(row.passive_id).trim()
    if (!passiveId) {
      continue
    }
    const dx = Number(row.dx)
    const dy = Number(row.dy)
    out.push({
      id: asString(row.id).trim() || newId(),
      passive_id: passiveId,
      text: asString(row.text),
      dx: Number.isFinite(dx) ? dx : 160,
      dy: Number.isFinite(dy) ? dy : -120,
    })
  }
  return out
}

function clampGem(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) {
    return 1
  }
  return Math.min(MAX_GEM_LEVEL, Math.max(1, Math.round(n)))
}

function readGemLevel(value: unknown): number | undefined {
  if (value == null || value === '') {
    return undefined
  }
  const level = clampGem(value)
  return level === 1 ? undefined : level
}

function normalizePassives(value: unknown): BuildPassive[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: BuildPassive[] = []
  for (const entry of value) {
    const passive = passiveRecord(entry)
    if (passive) {
      out.push(passive)
    }
  }
  return out
}

function passiveRecord(entry: unknown): BuildPassive | null {
  if (typeof entry === 'string') {
    const id = entry.trim()
    return id ? { id } : null
  }
  if (!entry || typeof entry !== 'object') {
    return null
  }
  const row = entry as Record<string, unknown>
  const id = asString(row.id).trim()
  if (!id) {
    return null
  }
  const passive: BuildPassive = { id }
  const interval = readInterval(row.level_interval)
  if (interval) {
    passive.level_interval = interval
  }
  const stageId = asString(row.planner_stage_id).trim()
  if (stageId) {
    passive.planner_stage_id = stageId
  }
  if (Array.isArray(row.planner_shared_stages)) {
    const shared = row.planner_shared_stages.map((item) => asString(item).trim()).filter(Boolean)
    if (shared.length) {
      passive.planner_shared_stages = shared
    }
  }
  if (isWeaponSet(row.weapon_set)) {
    passive.weapon_set = row.weapon_set
  }
  if (row.planner_shared_weapon_sets && typeof row.planner_shared_weapon_sets === 'object') {
    const sets: Record<string, WeaponSet> = {}
    for (const [stageId, value] of Object.entries(row.planner_shared_weapon_sets)) {
      if (isWeaponSet(value) && asString(stageId).trim()) {
        sets[asString(stageId).trim()] = value
      }
    }
    if (Object.keys(sets).length) {
      passive.planner_shared_weapon_sets = sets
    }
  }
  const text = optionalText(row.additional_text)
  if (text) {
    passive.additional_text = text
  }
  if (typeof row.planner_variant === 'number' && Number.isFinite(row.planner_variant)) {
    passive.planner_variant = row.planner_variant
  }
  if (row.planner_shared_variants && typeof row.planner_shared_variants === 'object') {
    const variants: Record<string, number> = {}
    for (const [stageId, value] of Object.entries(row.planner_shared_variants)) {
      if (typeof value === 'number' && Number.isFinite(value) && asString(stageId).trim()) {
        variants[asString(stageId).trim()] = value
      }
    }
    if (Object.keys(variants).length) {
      passive.planner_shared_variants = variants
    }
  }
  return passive
}

function normalizeSkills(value: unknown): BuildSkill[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: BuildSkill[] = []
  for (const entry of value) {
    // 导出时为串联主动石额外生成的技能组，原技能组已保留完整信息，导入时丢弃。
    if (entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).planner_linked_from === 'string') {
      continue
    }
    const skill = skillRecord(entry)
    if (skill) {
      out.push(skill)
    }
  }
  return out
}

function skillRecord(entry: unknown): BuildSkill | null {
  if (typeof entry === 'string') {
    const id = entry.trim()
    return id ? { id } : null
  }
  if (!entry || typeof entry !== 'object') {
    return null
  }
  const row = entry as Record<string, unknown>
  const id = asString(row.id).trim()
  if (!id) {
    return null
  }
  const skill: BuildSkill = { id }
  const interval = readInterval(row.level_interval)
  if (interval) {
    skill.level_interval = interval
  }
  const stageId = asString(row.planner_stage_id).trim()
  if (stageId) {
    skill.planner_stage_id = stageId
  }
  const text = optionalText(row.additional_text)
  if (text) {
    skill.additional_text = text
  }
  const level = readGemLevel(row.gem_level)
  if (level) {
    skill.gem_level = level
  }
  const supports = normalizeSupports(row.support_skills)
  if (supports.length) {
    skill.support_skills = supports
  }
  return skill
}

function normalizeSupports(value: unknown): BuildSupport[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: BuildSupport[] = []
  for (const entry of value) {
    const support = supportRecord(entry)
    if (support) {
      out.push(support)
      if (out.length >= MAX_SUPPORTS) {
        break
      }
    }
  }
  return out
}

function supportRecord(entry: unknown): BuildSupport | null {
  if (typeof entry === 'string') {
    const id = entry.trim()
    return id ? { id } : null
  }
  if (!entry || typeof entry !== 'object') {
    return null
  }
  const row = entry as Record<string, unknown>
  const id = asString(row.id).trim()
  if (!id) {
    return null
  }
  const support: BuildSupport = { id }
  const interval = readInterval(row.level_interval)
  if (interval) {
    support.level_interval = interval
  }
  const text = optionalText(row.additional_text)
  if (text) {
    support.additional_text = text
  }
  const level = readGemLevel(row.gem_level)
  if (level) {
    support.gem_level = level
  }
  return support
}

function normalizeSlots(value: unknown): BuildInventorySlot[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: BuildInventorySlot[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') {
      continue
    }
    const row = entry as Record<string, unknown>
    const inventoryId = asString(row.inventory_id).trim()
    if (!inventoryId) {
      continue
    }
    const slot: BuildInventorySlot = { inventory_id: inventoryId }
    const stageId = asString(row.planner_stage_id).trim()
    if (stageId) {
      slot.planner_stage_id = stageId
    }
    if (row.slot_x != null && Number.isFinite(Number(row.slot_x))) {
      slot.slot_x = Math.max(0, Math.round(Number(row.slot_x)))
    }
    if (row.slot_y != null && Number.isFinite(Number(row.slot_y))) {
      slot.slot_y = Math.max(0, Math.round(Number(row.slot_y)))
    }
    const interval = readInterval(row.level_interval)
    if (interval) {
      slot.level_interval = interval
    }
    const uniqueName = optionalText(row.unique_name)
    if (uniqueName) {
      slot.unique_name = uniqueName
    }
    const text = optionalText(row.additional_text)
    if (text) {
      slot.additional_text = text
    }
    out.push(slot)
  }
  return out
}

export function plannerStage(doc: BuildDocument, stageId: string): PlannerStage | undefined {
  return doc.planner.stages.find((stage) => stage.id === stageId)
}

function visible(stage: PlannerStage, record: StageOwnedRecord): boolean {
  if (record.planner_stage_id) {
    return record.planner_stage_id === stage.id
  }
  return sameInterval(record.level_interval, stage.level_interval)
}

/** 当前阶段能看见的记录。阶段标记是归属依据；旧记录没有标记时按等级区间推断。 */
export function stageEntries(doc: BuildDocument, stageId: string): StageEntries | undefined {
  const stage = plannerStage(doc, stageId)
  if (!stage) {
    return undefined
  }
  return {
    stage,
    passives: doc.passives.filter((passive) => visible(stage, passive)),
    skills: doc.skills.flatMap((skill, index) => (visible(stage, skill) ? [{ index, skill }] : [])),
    slots: doc.inventory_slots.filter((slot) => visible(stage, slot)),
  }
}

export function replaceStagePassives(doc: BuildDocument, stageId: string, next: BuildPassive[]): void {
  const stage = plannerStage(doc, stageId)
  if (!stage) {
    return
  }
  const kept = doc.passives.filter((passive) => !visible(stage, passive))
  doc.passives = [...kept, ...next]
}

export function clearStagePassives(doc: BuildDocument, stageId: string): void {
  replaceStagePassives(doc, stageId, [])
}

/**
 * 把源阶段的天赋分配与顺序标签覆盖到目标阶段。
 * 只写 passives 和 stickers；技能、装备、阶段名称与等级区间都不动。
 * 合并记录里的 shared 元数据不跟随复制，目标阶段按自己的等级区间落归属。
 */
export function copyStageTalent(
  doc: BuildDocument,
  sourceStageId: string,
  targetStageIds: string[],
): number {
  const source = plannerStage(doc, sourceStageId)
  if (!source) {
    return 0
  }
  const targets = targetStageIds
    .filter((id) => id !== sourceStageId)
    .map((id) => plannerStage(doc, id))
    .filter((stage): stage is PlannerStage => Boolean(stage))
  if (!targets.length) {
    return 0
  }

  const snapshot = (stageEntries(doc, sourceStageId)?.passives ?? []).map((passive) => {
    const row = cloneRecord(passive)
    delete row.planner_shared_stages
    delete row.planner_shared_weapon_sets
    delete row.planner_shared_variants
    return row
  })
  const stickers = (source.stickers ?? []).map((sticker) => cloneRecord(sticker))
  const multiple = doc.planner.stages.length > 1

  for (const target of targets) {
    const passives = snapshot.map((passive) => {
      const row: BuildPassive = { ...cloneRecord(passive), planner_stage_id: target.id }
      if (multiple) {
        row.level_interval = [...target.level_interval] as LevelInterval
      } else {
        delete row.level_interval
      }
      return row
    })
    replaceStagePassives(doc, target.id, passives)
    target.stickers = stickers.map((sticker) => ({ ...cloneRecord(sticker), id: newId() }))
  }
  return targets.length
}

/** 贴纸的默认偏移：节点右上方，世界坐标，缩放后保持与节点的相对距离。 */
export const STICKER_DEFAULT_OFFSET: Readonly<{ dx: number; dy: number }> = { dx: 160, dy: -120 }

/** 新建贴纸，追加到列表末尾（顺序号就是列表位置）。返回贴纸 id。 */
export function addSticker(doc: BuildDocument, stageId: string, passiveId: string): string | null {
  const stage = plannerStage(doc, stageId)
  if (!stage || !passiveId) {
    return null
  }
  const stickers = stage.stickers ?? []
  const sticker: PassiveSticker = {
    id: newId(),
    passive_id: passiveId,
    text: '',
    dx: STICKER_DEFAULT_OFFSET.dx,
    dy: STICKER_DEFAULT_OFFSET.dy,
  }
  stickers.push(sticker)
  stage.stickers = stickers
  return sticker.id
}

function findSticker(doc: BuildDocument, stageId: string, stickerId: string): PassiveSticker | undefined {
  return plannerStage(doc, stageId)?.stickers?.find((sticker) => sticker.id === stickerId)
}

export function moveSticker(doc: BuildDocument, stageId: string, stickerId: string, dx: number, dy: number): void {
  const sticker = findSticker(doc, stageId, stickerId)
  if (!sticker || !Number.isFinite(dx) || !Number.isFinite(dy)) {
    return
  }
  sticker.dx = dx
  sticker.dy = dy
}

export function updateStickerText(doc: BuildDocument, stageId: string, stickerId: string, text: string): void {
  const sticker = findSticker(doc, stageId, stickerId)
  if (sticker) {
    sticker.text = text
  }
}

/** 把贴纸挪到新下标。列表顺序就是编号顺序，挪动后其余贴纸自动顺延。 */
export function reorderStickers(doc: BuildDocument, stageId: string, from: number, to: number): void {
  const stickers = plannerStage(doc, stageId)?.stickers
  if (!stickers) {
    return
  }
  if (!Number.isInteger(from) || !Number.isInteger(to)) {
    return
  }
  if (from < 0 || from >= stickers.length || to < 0 || to >= stickers.length || from === to) {
    return
  }
  const [sticker] = stickers.splice(from, 1)
  stickers.splice(to, 0, sticker)
}

export function removeSticker(doc: BuildDocument, stageId: string, stickerId: string): void {
  const stage = plannerStage(doc, stageId)
  if (!stage?.stickers) {
    return
  }
  stage.stickers = stage.stickers.filter((sticker) => sticker.id !== stickerId)
  if (!stage.stickers.length) {
    delete stage.stickers
  }
}

function assignOptional(doc: BuildDocument, key: 'author' | 'link' | 'description', value: string): void {
  const text = value.trim()
  if (text) {
    doc[key] = text
  } else {
    delete doc[key]
  }
}

export function setInfo(doc: BuildDocument, patch: Partial<Pick<BuildDocument, 'name' | 'author' | 'link' | 'description'>>): void {
  if (patch.name !== undefined) {
    doc.name = patch.name
  }
  if (patch.author !== undefined) {
    assignOptional(doc, 'author', patch.author)
  }
  if (patch.link !== undefined) {
    assignOptional(doc, 'link', patch.link)
  }
  if (patch.description !== undefined) {
    assignOptional(doc, 'description', patch.description)
  }
}

export function setClass(doc: BuildDocument, className: string): void {
  doc.planner.class = className
  delete doc.ascendancy
  doc.passives = []
}

export function setAscendancy(doc: BuildDocument, internalId: string): void {
  if (internalId) {
    doc.ascendancy = internalId
  } else {
    delete doc.ascendancy
  }
  doc.passives = doc.passives.filter((passive) => !passive.id.startsWith('Ascendancy'))
}

export function patchStage(doc: BuildDocument, stageId: string, patch: { name?: string; notes?: string; level_interval?: LevelInterval }): void {
  const stage = plannerStage(doc, stageId)
  if (!stage) {
    return
  }
  if (patch.name !== undefined) {
    stage.name = patch.name
  }
  if (patch.notes !== undefined) {
    stage.notes = patch.notes
  }
  if (patch.level_interval) {
    retargetInterval(doc, stage, orderedInterval(patch.level_interval[0], patch.level_interval[1]))
  }
}

/**
 * 给一个天赋点写补充说明（例如剧情奖励节点选了哪一项）。游戏不读这个字段，
 * 仅本工具记录；按 id 匹配，跨阶段共享的点会一起更新。
 */
export function patchPassiveNote(doc: BuildDocument, passiveId: string, note: string): void {
  const text = note.trim()
  for (const passive of doc.passives) {
    if (passive.id !== passiveId) {
      continue
    }
    if (text) {
      passive.additional_text = text
    } else {
      delete passive.additional_text
    }
  }
}

function retargetInterval(doc: BuildDocument, stage: PlannerStage, next: LevelInterval): void {
  const previous = stage.level_interval
  for (const list of [doc.passives, doc.skills, doc.inventory_slots]) {
    for (const entry of list) {
      if (entry.planner_stage_id === stage.id || (!entry.planner_stage_id && sameInterval(entry.level_interval, previous))) {
        entry.level_interval = next
      }
    }
  }
  stage.level_interval = next
}

export function addStage(doc: BuildDocument): string {
  const last = doc.planner.stages[doc.planner.stages.length - 1]?.level_interval ?? ([1, 100] as LevelInterval)
  const stage = stageRecord(`阶段 ${doc.planner.stages.length + 1}`, last)
  doc.planner.stages.push(stage)
  return stage.id
}

/** 记录都是可 JSON 化的数据；用 JSON 往返复制，兼容 Immer 的 draft 代理（structuredClone 不支持代理）。 */
function cloneRecord<T>(entry: T): T {
  return JSON.parse(JSON.stringify(entry)) as T
}

export function duplicateStage(doc: BuildDocument, stageId: string): string | null {
  const stage = plannerStage(doc, stageId)
  if (!stage) {
    return null
  }
  const copy = stageRecord(`${stage.name} 副本`, [...stage.level_interval] as LevelInterval, stage.notes)
  if (stage.stickers?.length) {
    copy.stickers = stage.stickers.map((sticker) => ({ ...cloneRecord(sticker), id: newId() }))
  }
  const index = doc.planner.stages.findIndex((item) => item.id === stageId)
  doc.planner.stages.splice(index + 1, 0, copy)
  const owned = (entry: StageOwnedRecord) => entry.planner_stage_id === stageId
    || (!entry.planner_stage_id && sameInterval(entry.level_interval, stage.level_interval))
  const duplicate = <T extends StageOwnedRecord>(entries: T[]): T[] =>
    entries.filter(owned).map((entry) => ({ ...cloneRecord(entry), planner_stage_id: copy.id }))
  doc.passives.push(...duplicate(doc.passives))
  doc.skills.push(...duplicate(doc.skills))
  doc.inventory_slots.push(...duplicate(doc.inventory_slots))
  return copy.id
}

export function deleteStage(doc: BuildDocument, stageId: string): void {
  if (doc.planner.stages.length <= 1) {
    return
  }
  const stage = plannerStage(doc, stageId)
  if (!stage) {
    return
  }
  const owned = (entry: StageOwnedRecord) => entry.planner_stage_id === stageId
    || (!entry.planner_stage_id && sameInterval(entry.level_interval, stage.level_interval))
  doc.planner.stages = doc.planner.stages.filter((item) => item.id !== stageId)
  doc.passives = doc.passives.filter((passive) => !owned(passive))
  doc.skills = doc.skills.filter((skill) => !owned(skill))
  doc.inventory_slots = doc.inventory_slots.filter((slot) => !owned(slot))
}

/** 把 source 阶段移到 target 所在的位置；只改阶段顺序，不动各阶段归属的记录。 */
export function moveStage(doc: BuildDocument, sourceId: string, targetId: string): void {
  const from = doc.planner.stages.findIndex((stage) => stage.id === sourceId)
  const to = doc.planner.stages.findIndex((stage) => stage.id === targetId)
  if (from < 0 || to < 0 || from === to) {
    return
  }
  const [stage] = doc.planner.stages.splice(from, 1)
  doc.planner.stages.splice(to, 0, stage)
}

function stageIntervalForNew(doc: BuildDocument, stage: PlannerStage): LevelInterval | undefined {
  return doc.planner.stages.length === 1 ? undefined : stage.level_interval
}

function skillIndex(doc: BuildDocument, skillId: string): number {
  const index = Number(skillId)
  if (!Number.isInteger(index) || index < 0 || index >= doc.skills.length) {
    return -1
  }
  return index
}

export function addSkill(doc: BuildDocument, stageId: string, gemId: string): string | null {
  const stage = plannerStage(doc, stageId)
  if (!stage || !gemId) {
    return null
  }
  const skill: BuildSkill = { id: gemId, planner_stage_id: stage.id }
  const interval = stageIntervalForNew(doc, stage)
  if (interval) {
    skill.level_interval = interval
  }
  doc.skills.push(skill)
  return String(doc.skills.length - 1)
}

export function patchSkill(doc: BuildDocument, skillId: string, patch: { id?: string; gem_level?: number }): void {
  const index = skillIndex(doc, skillId)
  if (index < 0) {
    return
  }
  const skill = doc.skills[index]
  if (patch.id !== undefined && patch.id.trim()) {
    skill.id = patch.id.trim()
  }
  if (patch.gem_level !== undefined) {
    const level = clampGem(patch.gem_level)
    if (level === 1) {
      delete skill.gem_level
    } else {
      skill.gem_level = level
    }
  }
}

export function deleteSkill(doc: BuildDocument, skillId: string): void {
  const index = skillIndex(doc, skillId)
  if (index < 0) {
    return
  }
  doc.skills.splice(index, 1)
}

/** 把 source 技能移动到 target 的位置；只重排当前阶段可见的技能，不改变其他阶段的记录。返回旧下标→新下标的映射。 */
export function moveSkill(doc: BuildDocument, stageId: string, sourceId: string, targetId: string): Record<string, string> | null {
  const stage = plannerStage(doc, stageId)
  if (!stage) {
    return null
  }
  const source = skillIndex(doc, sourceId)
  const target = skillIndex(doc, targetId)
  if (source < 0 || target < 0 || source === target) {
    return null
  }
  const slots = stageEntries(doc, stageId)?.skills.map((row) => row.index) ?? []
  const from = slots.indexOf(source)
  const to = slots.indexOf(target)
  if (from < 0 || to < 0) {
    return null
  }
  const originals = slots.map((index) => doc.skills[index])
  const ordered = [...originals]
  const [moved] = ordered.splice(from, 1)
  ordered.splice(to, 0, moved)
  const remap: Record<string, string> = {}
  slots.forEach((index, position) => {
    remap[String(index)] = String(slots[ordered.indexOf(originals[position])])
  })
  slots.forEach((index, position) => {
    doc.skills[index] = ordered[position]
  })
  return remap
}

export function addSupport(doc: BuildDocument, skillId: string, gemId: string): void {
  const index = skillIndex(doc, skillId)
  if (index < 0 || !gemId) {
    return
  }
  const skill = doc.skills[index]
  const supports = skill.support_skills ?? []
  if (supports.length >= MAX_SUPPORTS) {
    return
  }
  supports.push({ id: gemId })
  skill.support_skills = supports
}

/** 只在同一个技能的辅助宝石之间换序；空槽位和主技能都不参与。 */
export function moveSupport(doc: BuildDocument, skillId: string, from: number, to: number): void {
  const index = skillIndex(doc, skillId)
  if (index < 0 || from === to || !Number.isInteger(from) || !Number.isInteger(to)) {
    return
  }
  const supports = doc.skills[index].support_skills ?? []
  if (from < 0 || to < 0 || from >= supports.length || to >= supports.length) {
    return
  }
  const [moved] = supports.splice(from, 1)
  supports.splice(to, 0, moved)
  doc.skills[index].support_skills = supports
}

export function patchSupport(
  doc: BuildDocument,
  skillId: string,
  slot: number,
  patch: { id?: string; gem_level?: number },
): void {
  const index = skillIndex(doc, skillId)
  if (index < 0) {
    return
  }
  const support = doc.skills[index].support_skills?.[slot]
  if (!support) {
    return
  }
  if (patch.id !== undefined) {
    if (!patch.id) {
      return
    }
    support.id = patch.id
    // 等级属于旧宝石，换宝石后不留着。
    delete support.gem_level
  }
  if (patch.gem_level !== undefined) {
    const level = clampGem(patch.gem_level)
    if (level === 1) {
      delete support.gem_level
    } else {
      support.gem_level = level
    }
  }
}

export function deleteSupport(doc: BuildDocument, skillId: string, slot: number): void {
  const index = skillIndex(doc, skillId)
  if (index < 0) {
    return
  }
  const skill = doc.skills[index]
  const supports = skill.support_skills ?? []
  supports.splice(slot, 1)
  if (supports.length) {
    skill.support_skills = supports
  } else {
    delete skill.support_skills
  }
}

function ensureSlot(doc: BuildDocument, stage: PlannerStage, inventoryId: string): BuildInventorySlot {
  let slot = doc.inventory_slots.find((entry) => entry.inventory_id === inventoryId && visible(stage, entry))
  if (!slot) {
    slot = { inventory_id: inventoryId, planner_stage_id: stage.id }
    const interval = stageIntervalForNew(doc, stage)
    if (interval) {
      slot.level_interval = interval
    }
    doc.inventory_slots.push(slot)
  }
  return slot
}

function slotIsBlank(slot: BuildInventorySlot): boolean {
  return !slot.unique_name
    && !slot.additional_text
    && slot.slot_x == null
    && slot.slot_y == null
}

function dropIfBlank(doc: BuildDocument, slot: BuildInventorySlot): void {
  if (slotIsBlank(slot)) {
    doc.inventory_slots = doc.inventory_slots.filter((entry) => entry !== slot)
  }
}

export function patchEquipment(doc: BuildDocument, stageId: string, inventoryId: string, patch: Partial<BuildInventorySlot>): void {
  const stage = plannerStage(doc, stageId)
  if (!stage || !inventoryId) {
    return
  }
  const slot = ensureSlot(doc, stage, inventoryId)
  if (patch.unique_name !== undefined) {
    const name = patch.unique_name.trim()
    if (name) {
      slot.unique_name = name
    } else {
      delete slot.unique_name
    }
  }
  if (patch.additional_text !== undefined) {
    const text = patch.additional_text.trim()
    if (text) {
      slot.additional_text = text
    } else {
      delete slot.additional_text
    }
  }
  dropIfBlank(doc, slot)
}

export function ascendancyName(doc: BuildDocument, lookup: BuildLookup): string {
  const internalId = doc.ascendancy ?? ''
  return lookup.nameByInternalId[internalId] ?? ''
}

export function slotHasContent(slot: BuildInventorySlot): boolean {
  return !slotIsBlank(slot)
}

/** 写出游戏能读的 Build。空的可选字段不写。planner 保留职业和阶段。 */
export function serializeBuild(doc: BuildDocument): Record<string, unknown> {
  const file: Record<string, unknown> = { name: doc.name || '未命名 BD' }
  if (doc.author) {
    file.author = doc.author
  }
  if (doc.link) {
    file.link = doc.link
  }
  if (doc.description) {
    file.description = doc.description
  }
  if (doc.ascendancy) {
    file.ascendancy = doc.ascendancy
  }
  if (doc.passives.length) {
    file.passives = serializePassives(doc.passives)
  }
  if (doc.skills.length) {
    file.skills = serializeSkills(doc.skills)
  }
  if (doc.inventory_slots.length) {
    file.inventory_slots = doc.inventory_slots.map(serializeSlot)
  }
  file.planner = {
    class: doc.planner.class,
    stages: doc.planner.stages,
  }
  return file
}

/**
 * 游戏对同一个天赋 id 的多条记录只认第一条：阶段二的共用点因此缺失。
 * 导出时按 id 合并成一条连续区间记录，武器组差异记在 planner_shared_weapon_sets，
 * 供本工具重新打开时按阶段还原；游戏只看合并后的这一条。
 */
function serializePassives(passives: BuildPassive[]): BuildPassive[] {
  const groups = new Map<string, BuildPassive[]>()
  for (const passive of passives) {
    if (!groups.has(passive.id)) {
      groups.set(passive.id, [])
    }
    groups.get(passive.id)!.push(passive)
  }
  const out: BuildPassive[] = []
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.push(serializePassive(group[0]))
      continue
    }
    const merged = serializePassive(group[0])
    const intervals = group
      .map((entry) => entry.level_interval)
      .filter((interval): interval is LevelInterval => Boolean(interval))
    if (intervals.length) {
      merged.level_interval = [
        Math.min(...intervals.map((interval) => interval[0])),
        Math.max(...intervals.map((interval) => interval[1])),
      ]
    }
    const stageIds = group
      .map((entry) => entry.planner_stage_id)
      .filter((id): id is string => Boolean(id))
    if (stageIds.length) {
      merged.planner_shared_stages = [...new Set(stageIds)]
      const weaponSets: Record<string, WeaponSet> = {}
      for (const entry of group) {
        if (entry.planner_stage_id && isWeaponSet(entry.weapon_set)) {
          weaponSets[entry.planner_stage_id] = entry.weapon_set
        }
      }
      if (Object.keys(weaponSets).length) {
        merged.planner_shared_weapon_sets = weaponSets
      }
      const variants: Record<string, number> = {}
      for (const entry of group) {
        if (entry.planner_stage_id && typeof entry.planner_variant === 'number') {
          variants[entry.planner_stage_id] = entry.planner_variant
        }
      }
      if (Object.keys(variants).length) {
        merged.planner_shared_variants = variants
      }
    }
    out.push(merged)
  }
  return out
}

function serializePassive(passive: BuildPassive): BuildPassive {
  const out: BuildPassive = { id: passive.id }
  if (passive.planner_stage_id) {
    out.planner_stage_id = passive.planner_stage_id
  }
  if (passive.level_interval) {
    out.level_interval = passive.level_interval
  }
  if (passive.weapon_set) {
    out.weapon_set = passive.weapon_set
  }
  if (passive.planner_shared_weapon_sets) {
    out.planner_shared_weapon_sets = passive.planner_shared_weapon_sets
  }
  if (passive.planner_shared_variants) {
    out.planner_shared_variants = passive.planner_shared_variants
  }
  if (typeof passive.planner_variant === 'number') {
    out.planner_variant = passive.planner_variant
  }
  if (passive.additional_text) {
    out.additional_text = passive.additional_text
  }
  return out
}

/**
 * 升华技能的后继槽位可以挂主动石，但游戏不把主动石当辅助识别。
 * 导出时原技能组原样保留，再为每个主动石追加一条技能组，带上全部辅助石；
 * 派生组用 planner_linked_from 标记，游戏忽略该字段，本工具导入时丢弃。
 */
function serializeSkills(skills: BuildSkill[]): BuildSkill[] {
  const out = skills.map(serializeSkill)
  for (const skill of skills) {
    const linked = (skill.support_skills ?? []).filter((row) => row.id && !isSupportGemId(row.id))
    if (!linked.length) {
      continue
    }
    const supports = (skill.support_skills ?? []).filter((row) => row.id && isSupportGemId(row.id))
    for (const active of linked) {
      const derived: BuildSkill = {
        id: active.id,
        planner_stage_id: skill.planner_stage_id,
        level_interval: skill.level_interval,
        gem_level: active.gem_level,
        planner_linked_from: skill.id,
      }
      if (supports.length) {
        derived.support_skills = supports.map((row) => ({ ...row }))
      }
      out.push(serializeSkill(derived))
    }
  }
  return out
}

function serializeSkill(skill: BuildSkill): BuildSkill {
  const out: BuildSkill = { id: skill.id }
  if (skill.planner_stage_id) {
    out.planner_stage_id = skill.planner_stage_id
  }
  if (skill.level_interval) {
    out.level_interval = skill.level_interval
  }
  if (skill.additional_text) {
    out.additional_text = skill.additional_text
  }
  if (skill.gem_level && skill.gem_level !== 1) {
    out.gem_level = skill.gem_level
  }
  if (skill.planner_linked_from) {
    out.planner_linked_from = skill.planner_linked_from
  }
  if (skill.support_skills?.length) {
    out.support_skills = skill.support_skills.map((support) => {
      const copy: BuildSupport = { id: support.id }
      if (support.level_interval) {
        copy.level_interval = support.level_interval
      }
      if (support.additional_text) {
        copy.additional_text = support.additional_text
      }
      if (support.gem_level && support.gem_level !== 1) {
        copy.gem_level = support.gem_level
      }
      return copy
    })
  }
  return out
}

function serializeSlot(slot: BuildInventorySlot): BuildInventorySlot {
  const out: BuildInventorySlot = { inventory_id: slot.inventory_id }
  if (slot.planner_stage_id) {
    out.planner_stage_id = slot.planner_stage_id
  }
  if (slot.slot_x != null) {
    out.slot_x = slot.slot_x
  }
  if (slot.slot_y != null) {
    out.slot_y = slot.slot_y
  }
  if (slot.level_interval) {
    out.level_interval = slot.level_interval
  }
  if (slot.unique_name) {
    out.unique_name = slot.unique_name
  }
  if (slot.additional_text) {
    out.additional_text = slot.additional_text
  }
  return out
}

export function fileNameFromTitle(title: string): string {
  return `${(title || 'bd').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)}.build`
}

export interface StageBuildFile {
  stageId: string
  fileName: string
  file: Record<string, unknown>
}

function stageFileTitle(title: string, stage: PlannerStage): string {
  // 单段截短，保证拼接后的整体不超过 fileNameFromTitle 的 80 字上限，文件名里的等级范围不会被截掉。
  const head = (title || '未命名 BD').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 32) || '未命名 BD'
  const name = (stage.name || '阶段').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 20) || '阶段'
  return `${head} - ${name} Lv${stage.level_interval[0]}-${stage.level_interval[1]}`
}

/**
 * 按阶段拆成单阶段文件，每个文件都是完整的 .build。
 * 文件只包含该阶段可见的记录，并清掉每条记录的 level_interval：省略即不限等级，
 * 游戏中任意等级打开都能看到该阶段的全部内容。标题和 planner 阶段保留原等级范围，仅用于辨认和重新打开。
 * 跨阶段共用的天赋不合并，游戏中打开对应阶段文件即可。
 */
export function serializeStageBuilds(doc: BuildDocument): StageBuildFile[] {
  const used = new Set<string>()
  return doc.planner.stages.map((stage) => {
    const entries = stageEntries(doc, stage.id)
    const seen = new Set<string>()
    const passives = (entries?.passives ?? [])
      .filter((passive) => {
        if (seen.has(passive.id)) {
          return false
        }
        seen.add(passive.id)
        return true
      })
      .map((passive) => {
        const row: BuildPassive = { ...cloneRecord(passive), planner_stage_id: stage.id }
        delete row.level_interval
        return row
      })
    const skills = (entries?.skills ?? []).map((row) => {
      const skill: BuildSkill = { ...cloneRecord(row.skill), planner_stage_id: stage.id }
      delete skill.level_interval
      if (skill.support_skills?.length) {
        skill.support_skills = skill.support_skills.map((support) => {
          const copy: BuildSupport = { ...cloneRecord(support) }
          delete copy.level_interval
          return copy
        })
      }
      return skill
    })
    const inventory_slots = (entries?.slots ?? []).map((slot) => {
      const copy: BuildInventorySlot = { ...cloneRecord(slot), planner_stage_id: stage.id }
      delete copy.level_interval
      return copy
    })
    const title = stageFileTitle(doc.name, stage)
    const single: BuildDocument = {
      ...doc,
      name: title,
      passives,
      skills,
      inventory_slots,
      planner: {
        class: doc.planner.class,
        stages: [cloneRecord(stage)],
      },
    }
    let fileName = fileNameFromTitle(title)
    let suffix = 2
    while (used.has(fileName.toLowerCase())) {
      fileName = fileNameFromTitle(`${title} (${suffix})`)
      suffix += 1
    }
    used.add(fileName.toLowerCase())
    return {
      stageId: stage.id,
      fileName,
      file: serializeBuild(single),
    }
  })
}
