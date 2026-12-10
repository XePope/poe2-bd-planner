import { MAX_GEM_LEVEL, MAX_SUPPORTS, slotById, slotShown, type EquipmentSlot } from './slots'
import { plannerStage, type BuildDocument, type BuildSkill, type LevelInterval } from './document'
import { isAscendancyGem, type Catalog, type CatalogGem, type CatalogLanguage } from '../data/catalog'

/** 工具层统一错误码。所有域共用，保证 agent 拿到的是可判定的结构化错误。 */
export type ErrorCode =
  | 'INVALID_ARG'
  | 'BUILD_NOT_FOUND'
  | 'STALE_REVISION'
  | 'CONFIRM_REQUIRED'
  | 'STAGE_NOT_FOUND'
  | 'SKILL_NOT_FOUND'
  | 'GEM_NOT_FOUND'
  | 'GEM_KIND_MISMATCH'
  | 'SUPPORT_LIMIT'
  | 'PASSIVE_UNREACHABLE'
  | 'ASCENDANCY_MISMATCH'
  | 'LAST_STAGE'
  | 'FILE_NOT_FOUND'
  | 'INVALID_BUILD'
  | 'IO_ERROR'
  | 'INTERNAL'

export interface ToolError {
  code: ErrorCode
  message: string
  field?: string
  hint?: string
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: ToolError }

export function ok<T>(data: T): Result<T> {
  return { ok: true, data }
}

export function fail<T>(
  code: ErrorCode,
  message: string,
  field?: string,
  hint?: string,
): Result<T> {
  const error: ToolError = { code, message }
  if (field) error.field = field
  if (hint) error.hint = hint
  return { ok: false, error }
}

/** UI 与工具共用的前置校验。写操作先过 guard，再调 document.ts 的纯函数。 */
export function requireStage(doc: BuildDocument, stageId: string): Result<string> {
  if (!stageId) {
    return fail('STAGE_NOT_FOUND', '缺少阶段 id', 'stage_id', '先调用 stage.list')
  }
  return plannerStage(doc, stageId)
    ? ok(stageId)
    : fail('STAGE_NOT_FOUND', `阶段不存在：${stageId}`, 'stage_id', '先调用 stage.list')
}

export function requireLastStage(doc: BuildDocument, stageId: string): Result<string> {
  const checked = requireStage(doc, stageId)
  if (!checked.ok) return checked
  if (doc.planner.stages.length <= 1) {
    return fail('LAST_STAGE', '至少要保留一个阶段', 'stage_id')
  }
  return checked
}

export function requireSkill(doc: BuildDocument, skillId: string): Result<number> {
  const index = Number(skillId)
  if (index < 0 || index >= doc.skills.length) {
    return fail('SKILL_NOT_FOUND', `技能不存在：${skillId}`, 'skill_id', 'skill id 是下标，排序后会变，先调用 skill.list')
  }
  return ok(index)
}

export function requireGem(
  catalog: Catalog,
  gemId: string,
  role: 'main' | 'support' | 'any',
): Result<CatalogGem> {
  if (!gemId) {
    return fail('GEM_NOT_FOUND', '缺少宝石 id', 'gem_id')
  }
  const gem = catalog.gems.find((item) => item.id === gemId)
  if (!gem) {
    return fail('GEM_NOT_FOUND', `宝石不在目录中：${gemId}`, 'gem_id', '先调用 catalog.gems 用名称反查 id，不要手写 id')
  }
  if (role === 'main' && gem.kind === 'support') {
    return fail('GEM_KIND_MISMATCH', `${gem.name} 是辅助宝石，不能作为主技能`, 'gem_id')
  }
  if (role === 'support' && gem.kind !== 'support') {
    return fail('GEM_KIND_MISMATCH', `${gem.name} 不是辅助宝石`, 'gem_id')
  }
  return ok(gem)
}

export function requireSupportRoom(skill: BuildSkill): Result<void> {
  if ((skill.support_skills?.length ?? 0) >= MAX_SUPPORTS) {
    return fail('SUPPORT_LIMIT', `一颗技能最多挂 ${MAX_SUPPORTS} 颗辅助宝石`, 'gem_id')
  }
  return ok(undefined)
}

/** 后继槽位允许的角色：升华主技能可以命令其他技能石，普通技能只挂辅助石。UI 与 MCP 共用。 */
export function supportGemRole(skill: BuildSkill): 'main' | 'support' | 'any' {
  return isAscendancyGem(skill.id) ? 'any' : 'support'
}

export function requireSlot(doc: BuildDocument, slotId: string): Result<EquipmentSlot> {
  const slot = slotById(slotId)
  if (!slot) {
    return fail('INVALID_ARG', `装备槽位不存在：${slotId}`, 'slot_id', '先调用 equipment.slots')
  }
  if (!slot.inventoryId) {
    return fail('INVALID_ARG', `${slot.label} 不写入 .build 文件`, 'slot_id')
  }
  if (!slotShown(slot, doc)) {
    return fail('INVALID_ARG', `当前职业或升华没有这个槽位：${slotId}`, 'slot_id')
  }
  return ok(slot)
}

export function requireInterval(min: unknown, max: unknown): Result<LevelInterval> {
  const a = Number(min)
  const b = Number(max)
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return fail('INVALID_ARG', '等级区间必须是两个数字', 'level_interval')
  }
  if (a < 1 || b > 100) {
    return fail('INVALID_ARG', '等级区间必须在 1 到 100 之间', 'level_interval')
  }
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  return ok([lo, hi])
}

export function requireGemLevel(value: unknown): Result<number> {
  const level = Number(value)
  if (!Number.isInteger(level) || level < 1 || level > MAX_GEM_LEVEL) {
    return fail('INVALID_ARG', `宝石等级必须是 1 到 ${MAX_GEM_LEVEL} 的整数`, 'gem_level')
  }
  return ok(level)
}

export function requireConfirm(flag: unknown, action: string): Result<void> {
  if (flag !== true) {
    return fail(
      'CONFIRM_REQUIRED',
      `操作 ${action} 会覆盖现有内容，需要 confirm: true`,
      'confirm',
    )
  }
  return ok(undefined)
}

export function requireArray(value: unknown, field: string, limit: number): Result<unknown[]> {
  if (!Array.isArray(value)) {
    return fail('INVALID_ARG', `${field} 必须是数组`, field)
  }
  if (value.length === 0) {
    return fail('INVALID_ARG', `${field} 不能为空`, field)
  }
  if (value.length > limit) {
    return fail('INVALID_ARG', `${field} 一次最多 ${limit} 项`, field)
  }
  return ok(value)
}

/** 把 DocumentError 之类的异常翻译成统一错误，避免 agent 拿到裸异常文本。 */
export function fromException(error: unknown): ToolError {
  if (error instanceof Error) {
    const code: ErrorCode = /不是游戏的 \.build|不是 JSON/.test(error.message) ? 'INVALID_BUILD' : 'INTERNAL'
    return { code, message: error.message }
  }
  return { code: 'INTERNAL', message: String(error) }
}

export function titleFor(gem: CatalogGem, language: CatalogLanguage): string {
  return language === 'zh-Hant' && gem.nameHant ? gem.nameHant : gem.name
}
