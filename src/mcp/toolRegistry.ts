import { queryClasses, queryGems, queryNodes } from '../data/query'
import type { GameData } from '../data/loadGameData'
import {
  applyAllocation,
  allocationFromPassives,
  countPoints,
  previewNode,
  toggleNode,
  type PaintMode,
} from '../model/treeEdit'
import {
  addSkill,
  addStage,
  addSupport,
  clearStagePassives,
  deleteSkill,
  deleteStage,
  deleteSupport,
  duplicateStage,
  lookupFromGame,
  moveSkill,
  moveStage,
  moveSupport,
  normalizeDocument,
  patchEquipment,
  patchSkill,
  patchStage,
  patchSupport,
  serializeBuild,
  serializeStageBuilds,
  setAscendancy,
  setClass,
  setInfo,
  stageEntries,
  type BuildDocument,
  type PlannerStage,
} from '../model/document'
import {
  canUseThirdWeaponSet,
  EQUIPMENT_SLOTS,
  slotShown,
} from '../model/slots'
import {
  fail,
  requireConfirm,
  requireGem,
  requireGemLevel,
  requireInterval,
  requireLastStage,
  requireSkill,
  requireSlot,
  requireStage,
  requireSupportRoom,
  supportGemRole,
  type ErrorCode,
  type ToolError,
} from '../model/guards'
import { renderTreeImage, type TreeImageScope } from '../model/treeImage'

export interface ToolRequest {
  build_id?: string
  expected_revision?: number
  confirm?: boolean
  dry_run?: boolean
  action?: string
  args?: Record<string, unknown>
}

export interface EnvelopeState {
  active_build_id: string
  build_id: string
  revision: number
  dirty: boolean
}

export interface Envelope<T = unknown> {
  ok: boolean
  code: ErrorCode | 'OK'
  data: T | null
  warnings: string[]
  error: ToolError | null
  state: EnvelopeState
}

export interface ToolDeps {
  game: GameData
  listBuilds: () => Array<{ id: string; name: string; sourcePath: string | null; dirty: boolean }>
  activeId: () => string
  getDoc: (id: string | null) => BuildDocument | undefined
  revision: (id: string | null) => number
  getSourcePath: (id: string | null) => string | null
  isDirty: (id: string | null) => boolean
  mutate: (id: string, fn: (doc: BuildDocument) => boolean | void) => boolean
  create: () => string
  open: (doc: BuildDocument, sourcePath: string | null) => string
  select: (id: string) => boolean
  close: (id: string) => boolean
  markSaved: (id: string, path: string) => void
  readFile: (path: string) => Promise<string>
  writeFile: (path: string, content: string) => Promise<void>
  download: (doc: BuildDocument, mode?: 'single' | 'stage') => void
}

export const DOMAINS = ['build', 'info', 'stage', 'passive', 'skill', 'equipment', 'catalog'] as const
export type Domain = (typeof DOMAINS)[number]

function isDomain(value: string): value is Domain {
  return (DOMAINS as readonly string[]).includes(value)
}

function arg(request: ToolRequest, key: string): unknown {
  return request.args?.[key]
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function num(value: unknown): number | undefined {
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

function stateOf(deps: ToolDeps, buildId: string): EnvelopeState {
  return {
    active_build_id: deps.activeId(),
    build_id: buildId,
    revision: deps.revision(buildId),
    dirty: deps.isDirty(buildId),
  }
}

function success<T>(deps: ToolDeps, buildId: string, data: T, warnings: string[] = []): Envelope<T> {
  return { ok: true, code: 'OK', data, warnings, error: null, state: stateOf(deps, buildId) }
}

function failure<T = unknown>(deps: ToolDeps, buildId: string, error: ToolError): Envelope<T> {
  return { ok: false, code: error.code, data: null, warnings: [], error, state: stateOf(deps, buildId) }
}

function isError(value: unknown): value is ToolError {
  if (!value || typeof value !== 'object') return false
  if ('code' in value && 'message' in value) return true
  // guards 返回 Result<T>；错误形态是 { ok:false, error:{code,message} }。
  if ('ok' in value && value.ok === false && 'error' in value) {
    return isError((value as { error: unknown }).error)
  }
  return false
}

/** guard 的 Result 与 write/read 的裸值协议对齐。 */
function unwrap<T>(value: T | ToolError): T | ToolError {
  if (value && typeof value === 'object' && 'ok' in value && 'error' in value && value.ok === false) {
    return (value as unknown as { error: ToolError }).error
  }
  return value
}

function checkRevision(
  deps: ToolDeps,
  request: ToolRequest,
  buildId: string,
): ToolError | null {
  const expected = num(request.expected_revision)
  if (expected === undefined || expected === deps.revision(buildId)) return null
  return {
    code: 'STALE_REVISION',
    message: `版本已变化（期望 ${expected}，当前 ${deps.revision(buildId)}）`,
    field: 'expected_revision',
    hint: '重新读取最新状态后再提交',
  }
}

function lookup(deps: ToolDeps) {
  return lookupFromGame(deps.game.tree, deps.game.passiveIds)
}

function stageOf(doc: BuildDocument, stageId: string): PlannerStage | undefined {
  return doc.planner.stages.find((stage) => stage.id === stageId)
}

function selectedStageId(doc: BuildDocument, request: ToolRequest): string {
  return str(arg(request, 'stage_id')) || doc.planner.stages[0]?.id || ''
}

/** 只读动作：先取 doc、验版本，再执行；成功返回数据或错误。 */
function read<T>(
  deps: ToolDeps,
  request: ToolRequest,
  buildId: string,
  run: (doc: BuildDocument) => T | ToolError,
): Envelope<T> {
  const doc = deps.getDoc(buildId)
  if (!doc) {
    return failure(deps, buildId, { code: 'BUILD_NOT_FOUND', message: `找不到 build：${buildId}`, field: 'build_id' })
  }
  const stale = checkRevision(deps, request, buildId)
  if (stale) return failure(deps, buildId, stale)
  const result = run(doc)
  return isError(result) ? failure(deps, buildId, unwrap(result)) : success(deps, buildId, result)
}

/** 写动作：dry_run 在副本上执行；否则在 mutate 内执行，错误时不落盘。 */
function write(
  deps: ToolDeps,
  request: ToolRequest,
  buildId: string,
  fn: (doc: BuildDocument) => unknown | ToolError,
): Envelope {
  const doc = deps.getDoc(buildId)
  if (!doc) {
    return failure(deps, buildId, { code: 'BUILD_NOT_FOUND', message: `找不到 build：${buildId}`, field: 'build_id' })
  }
  const stale = checkRevision(deps, request, buildId)
  if (stale) return failure(deps, buildId, stale)
  if (request.dry_run) {
    const result = fn(structuredClone(doc))
    return isError(result) ? failure(deps, buildId, unwrap(result)) : success(deps, buildId, result)
  }
  let error: ToolError | null = null
  let payload: unknown = null
  // guard 失败时返回 false 中止提交：不写文档、不递增 revision、不标脏。
  deps.mutate(buildId, (target) => {
    const result = fn(target)
    if (isError(result)) {
      error = unwrap(result)
      return false
    }
    payload = result
  })
  return error ? failure(deps, buildId, error) : success(deps, buildId, payload)
}

function defaultAction(domain: Domain): string {
  switch (domain) {
    case 'build': return 'describe'
    case 'info': return 'get'
    case 'stage': return 'list'
    case 'passive': return 'describe'
    case 'skill': return 'list'
    case 'equipment': return 'slots'
    case 'catalog': return 'status'
  }
}

export async function executeTool(
  domainName: string,
  request: ToolRequest,
  deps: ToolDeps,
): Promise<Envelope> {
  if (!isDomain(domainName)) {
    return failure(deps, deps.activeId(), {
      code: 'INVALID_ARG',
      message: `未知域：${domainName}`,
      field: 'domain',
      hint: `可用域：${DOMAINS.join(' / ')}`,
    })
  }
  const buildId = request.build_id || deps.activeId()
  const action = request.action || defaultAction(domainName)
  switch (domainName) {
    case 'build': return await buildTools(action, request, deps, buildId)
    case 'info': return infoTools(action, request, deps, buildId)
    case 'stage': return stageTools(action, request, deps, buildId)
    case 'passive': return passiveTools(action, request, deps, buildId)
    case 'skill': return skillTools(action, request, deps, buildId)
    case 'equipment': return equipmentTools(action, request, deps, buildId)
    case 'catalog': return catalogTools(action, request, deps, buildId)
  }
}

function unknownAction(deps: ToolDeps, buildId: string, action: string): Envelope {
  return failure(deps, buildId, { code: 'INVALID_ARG', message: `未知 action：${action}`, field: 'action' })
}

async function buildTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Promise<Envelope> {
  switch (action) {
    case 'list':
      return success(deps, buildId, { builds: deps.listBuilds(), active_build_id: deps.activeId() })
    case 'describe':
      return read(deps, request, buildId, (doc) => ({
        name: doc.name,
        class: doc.planner.class,
        ascendancy: doc.ascendancy ?? null,
        source_path: deps.getSourcePath(buildId),
        dirty: deps.isDirty(buildId),
        stages: doc.planner.stages.map((stage) => ({
          id: stage.id,
          name: stage.name,
          level_interval: stage.level_interval,
          passives: doc.passives.filter((p) => p.planner_stage_id === stage.id).length,
          skills: doc.skills.filter((s) => s.planner_stage_id === stage.id).length,
        })),
      }))
    case 'new': {
      const checked = requireConfirm(request.confirm, 'build.new')
      if (!checked.ok) return failure(deps, buildId, checked.error)
      const id = deps.create()
      return success(deps, id, { build_id: id })
    }
    case 'open': {
      const checked = requireConfirm(request.confirm, 'build.open')
      if (!checked.ok) return failure(deps, buildId, checked.error)
      const path = str(arg(request, 'path'))
      if (!path.endsWith('.build')) {
        return failure(deps, buildId, { code: 'INVALID_ARG', message: '只允许打开 .build 文件', field: 'path' })
      }
      return deps.readFile(path).then((text) => {
        let parsed: unknown
        try {
          parsed = JSON.parse(text)
        } catch {
          return failure(deps, buildId, { code: 'INVALID_BUILD', message: '文件不是 JSON', field: 'path' })
        }
        let doc: BuildDocument
        try {
          doc = normalizeDocument(parsed, lookup(deps))
        } catch (error) {
          return failure(deps, buildId, {
            code: 'INVALID_BUILD',
            message: error instanceof Error ? error.message : String(error),
            field: 'path',
          })
        }
        const id = deps.open(doc, path)
        return success(deps, id, { build_id: id, name: doc.name })
      })
    }
    case 'save': {
      const path = str(arg(request, 'path')) || deps.getSourcePath(buildId) || ''
      if (!path.endsWith('.build')) {
        return failure(deps, buildId, { code: 'INVALID_ARG', message: '保存路径必须是 .build 文件', field: 'path' })
      }
      const doc = deps.getDoc(buildId)
      if (!doc) return failure(deps, buildId, { code: 'BUILD_NOT_FOUND', message: `找不到 build：${buildId}`, field: 'build_id' })
      const content = JSON.stringify(serializeBuild(doc), null, 2)
      if (request.dry_run) return success(deps, buildId, { path, bytes: content.length })
      return deps.writeFile(path, content).then(() => {
        deps.markSaved(buildId, path)
        return success(deps, buildId, { path, bytes: content.length })
      })
    }
    case 'export': {
      const mode = str(arg(request, 'mode')) || 'single'
      if (mode === 'single') {
        return read(deps, request, buildId, (doc) => {
          if (!request.dry_run) deps.download(doc)
          return { name: doc.name, downloaded: !request.dry_run }
        })
      }
      if (mode !== 'stage') {
        return failure(deps, buildId, { code: 'INVALID_ARG', message: 'mode 只能是 single 或 stage', field: 'mode' })
      }
      return exportStageBuilds(request, deps, buildId)
    }
    case 'validate':
      return read(deps, request, buildId, (doc) => ({ issues: validateDoc(doc, deps) }))
    case 'select': {
      const selected = deps.select(buildId)
      return selected
        ? success(deps, buildId, { selected: buildId })
        : failure(deps, buildId, { code: 'BUILD_NOT_FOUND', message: `找不到 build：${buildId}`, field: 'build_id' })
    }
    case 'close': {
      const checked = requireConfirm(request.confirm, 'build.close')
      if (!checked.ok) return failure(deps, buildId, checked.error)
      return deps.close(buildId)
        ? success(deps, buildId, { closed: buildId })
        : failure(deps, buildId, { code: 'BUILD_NOT_FOUND', message: '无法关闭（可能只有一个标签）', field: 'build_id' })
    }
    default:
      return unknownAction(deps, buildId, action)
  }
}

async function exportStageBuilds(
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Promise<Envelope> {
  const doc = deps.getDoc(buildId)
  if (!doc) return failure(deps, buildId, { code: 'BUILD_NOT_FOUND', message: `找不到 build：${buildId}`, field: 'build_id' })
  const stale = checkRevision(deps, request, buildId)
  if (stale) return failure(deps, buildId, stale)
  const builds = serializeStageBuilds(doc)
  const dir = str(arg(request, 'dir') || arg(request, 'path')).trim()
  const files = builds.map((item) => ({
    stage_id: item.stageId,
    name: (item.file.name as string | undefined) ?? item.fileName,
    file: item.fileName,
  }))
  if (!dir) {
    if (!request.dry_run) deps.download(doc, 'stage')
    return success(deps, buildId, { mode: 'stage', files, downloaded: !request.dry_run })
  }
  const sep = dir.includes('\\') ? '\\' : '/'
  const base = dir.endsWith('\\') || dir.endsWith('/') ? dir : `${dir}${sep}`
  if (!request.dry_run) {
    for (const item of builds) {
      await deps.writeFile(`${base}${item.fileName}`, JSON.stringify(item.file, null, 2))
    }
  }
  return success(deps, buildId, { mode: 'stage', dir, files, written: !request.dry_run })
}

function validateDoc(doc: BuildDocument, deps: ToolDeps): Array<{ path: string; id: string; issues: string[] }> {
  const issues: Array<{ path: string; id: string; issues: string[] }> = []
  const known = new Set(deps.game.catalog.gems.map((gem) => gem.id))
  doc.skills.forEach((skill, index) => {
    const flags: string[] = []
    if (!known.has(skill.id)) flags.push('GEM_NOT_FOUND')
    if ((skill.gem_level ?? 1) > 20) flags.push('LEVEL_OVER_20')
    skill.support_skills?.forEach((support, slot) => {
      const gem = deps.game.catalog.gems.find((item) => item.id === support.id)
      if (!gem) flags.push(`SUPPORT_NOT_FOUND@${slot}`)
      else if (gem.kind !== 'support') flags.push(`ACTIVE_IN_SUPPORT_SLOT@${slot}`)
      if ((support.gem_level ?? 1) > 20) flags.push(`SUPPORT_LEVEL_OVER_20@${slot}`)
    })
    if (flags.length) issues.push({ path: `skills[${index}]`, id: skill.id, issues: flags })
  })
  const passiveIds = new Set(Object.keys(deps.game.passiveIds.bySkill))
  doc.passives.forEach((passive, index) => {
    if (!passiveIds.has(String(passive.id))) {
      issues.push({ path: `passives[${index}]`, id: passive.id, issues: ['PASSIVE_NOT_FOUND'] })
    }
  })
  return issues
}

function infoTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Envelope {
  if (action === 'get') {
    return read(deps, request, buildId, (doc) => ({
      name: doc.name,
      author: doc.author ?? null,
      link: doc.link ?? null,
      description: doc.description ?? null,
      class: doc.planner.class,
      ascendancy: doc.ascendancy ?? null,
    }))
  }
  if (action === 'set') {
    return write(deps, request, buildId, (doc) => {
      const patch: Record<string, string> = {}
      for (const key of ['name', 'author', 'link', 'description'] as const) {
        if (typeof arg(request, key) === 'string') patch[key] = str(arg(request, key))
      }
      if (!Object.keys(patch).length) return fail('INVALID_ARG', '没有可更新的字段', 'args')
      setInfo(doc, patch)
      return { updated: Object.keys(patch) }
    })
  }
  if (action === 'set_class' || action === 'set_ascendancy') {
    return write(deps, request, buildId, (doc) => {
      const checked = requireConfirm(request.confirm, `info.${action}`)
      if (!checked.ok) return checked
      const value = str(arg(request, 'class') || arg(request, 'ascendancy') || arg(request, 'internal_id'))
      if (!value) return fail('INVALID_ARG', '缺少 class 或 internal_id', 'class')
      if (action === 'set_class') setClass(doc, value)
      else setAscendancy(doc, value)
      return { value, passives_cleared: action === 'set_class' }
    })
  }
  return unknownAction(deps, buildId, action)
}

function stageTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Envelope {
  if (action === 'list') {
    return read(deps, request, buildId, (doc) => ({
      stages: doc.planner.stages.map((stage) => ({
        id: stage.id,
        name: stage.name,
        notes: stage.notes,
        level_interval: stage.level_interval,
      })),
    }))
  }
  if (action === 'get') {
    return read(deps, request, buildId, (doc) => {
      const id = selectedStageId(doc, request)
      const stage = stageOf(doc, id)
      if (!stage) return fail('STAGE_NOT_FOUND', `阶段不存在：${id}`, 'stage_id')
      const entries = stageEntries(doc, id)
      return {
        stage,
        passives: entries?.passives ?? [],
        skills: entries?.skills.map((row) => row.skill) ?? [],
        slots: entries?.slots ?? [],
      }
    })
  }
  if (action === 'add') {
    return write(deps, request, buildId, (doc) => ({ stage_id: addStage(doc) }))
  }
  if (action === 'duplicate') {
    return write(deps, request, buildId, (doc) => {
      const checked = requireStage(doc, str(arg(request, 'stage_id')))
      if (!checked.ok) return checked
      const id = duplicateStage(doc, checked.data)
      return id ? { stage_id: id } : fail('STAGE_NOT_FOUND', '复制失败', 'stage_id')
    })
  }
  if (action === 'delete') {
    return write(deps, request, buildId, (doc) => {
      const checked = requireConfirm(request.confirm, 'stage.delete')
      if (!checked.ok) return checked
      const id = str(arg(request, 'stage_id'))
      const last = requireLastStage(doc, id)
      if (!last.ok) return last
      deleteStage(doc, id)
      return { deleted: id }
    })
  }
  if (action === 'move') {
    return write(deps, request, buildId, (doc) => {
      const source = str(arg(request, 'source_id'))
      const target = str(arg(request, 'target_id'))
      const a = requireStage(doc, source)
      const b = requireStage(doc, target)
      if (!a.ok) return a
      if (!b.ok) return b
      moveStage(doc, source, target)
      return { source_id: source, target_id: target }
    })
  }
  if (action === 'patch') {
    return write(deps, request, buildId, (doc) => {
      const id = str(arg(request, 'stage_id'))
      const checked = requireStage(doc, id)
      if (!checked.ok) return checked
      const patch: { name?: string; notes?: string; level_interval?: [number, number] } = {}
      if (typeof arg(request, 'name') === 'string') patch.name = str(arg(request, 'name'))
      if (typeof arg(request, 'notes') === 'string') patch.notes = str(arg(request, 'notes'))
      const interval = arg(request, 'level_interval')
      if (Array.isArray(interval) && interval.length === 2) {
        const checkedInterval = requireInterval(interval[0], interval[1])
        if (!checkedInterval.ok) return checkedInterval
        patch.level_interval = checkedInterval.data
      }
      if (!Object.keys(patch).length) return fail('INVALID_ARG', '没有可更新的字段', 'args')
      patchStage(doc, id, patch)
      return { stage_id: id, updated: Object.keys(patch) }
    })
  }
  return unknownAction(deps, buildId, action)
}

function paintModeOf(request: ToolRequest): PaintMode {
  const value = num(arg(request, 'weapon_set'))
  return value === 1 || value === 2 || value === 3 ? value : 0
}

function passiveTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Envelope {
  if (action === 'search') {
    return success(deps, buildId, queryNodes(
      deps.game.tree,
      deps.game.passiveIds,
      deps.game.locales,
      {
        query: str(arg(request, 'query')),
        ascendancy: str(arg(request, 'ascendancy')) || undefined,
        class: str(arg(request, 'class')) || undefined,
        ids: Array.isArray(arg(request, 'ids')) ? (arg(request, 'ids') as string[]) : undefined,
        limit: arg(request, 'limit'),
      },
    ))
  }
  if (action === 'describe') {
    return read(deps, request, buildId, (doc) => {
      const id = selectedStageId(doc, request)
      if (!stageOf(doc, id)) return fail('STAGE_NOT_FOUND', `阶段不存在：${id}`, 'stage_id')
      const rows = stageEntries(doc, id)?.passives ?? []
      const allocation = allocationFromPassives(rows, lookup(deps), deps.game.tree ?? undefined)
      const points = deps.game.tree
        ? countPoints(deps.game.tree, allocation)
        : { passive: 0, ascendancy: 0, shared: 0, weaponSet1: 0, weaponSet2: 0, weaponSet3: 0 }
      return { stage_id: id, passives: rows, points }
    })
  }
  if (action === 'allocate' || action === 'deallocate') {
    return write(deps, request, buildId, (doc) => {
      const stageId = selectedStageId(doc, request)
      if (!stageOf(doc, stageId)) return fail('STAGE_NOT_FOUND', `阶段不存在：${stageId}`, 'stage_id')
      const passiveId = str(arg(request, 'passive_id') || arg(request, 'node'))
      if (!passiveId) return fail('INVALID_ARG', '缺少 passive_id', 'passive_id')
      const skill = deps.game.passiveIds.byPassiveId[passiveId]
      if (skill === undefined) {
        return fail('PASSIVE_UNREACHABLE', `天赋 id 不存在：${passiveId}`, 'passive_id', '先调用 passive.search')
      }
      const tree = deps.game.tree
      const klass = tree?.classes.find((item) => item.name === doc.planner.class)
      if (!tree || !klass) return fail('ASCENDANCY_MISMATCH', '尚未选择职业', 'class')
      const table = lookup(deps)
      const ascendancy = doc.ascendancy ? table.nameByInternalId[doc.ascendancy] ?? '' : ''
      const before = allocationFromPassives(stageEntries(doc, stageId)?.passives ?? [], table, tree)
      const mode = paintModeOf(request)
      if (mode === 3 && !canUseThirdWeaponSet(doc)) {
        return fail('ASCENDANCY_MISMATCH', '武器组 III 只在决斗者的武器大师升华下开放', 'weapon_set')
      }
      if (!previewNode(tree, klass, ascendancy, before, skill, mode)) {
        return fail('PASSIVE_UNREACHABLE', `无法从起点连到该节点：${passiveId}`, 'passive_id')
      }
      const after = toggleNode(tree, klass, ascendancy, before, skill, mode)
      const oldSet = new Set([...before.allocatedNodes, ...before.ascendancyNodes])
      const newSet = new Set([...after.allocatedNodes, ...after.ascendancyNodes])
      applyAllocation(doc, stageId, after, table)
      return {
        stage_id: stageId,
        passive_id: passiveId,
        added: [...newSet].filter((id) => !oldSet.has(id)).map((id) => table.passiveIdBySkill[id] ?? String(id)),
        removed: [...oldSet].filter((id) => !newSet.has(id)).map((id) => table.passiveIdBySkill[id] ?? String(id)),
        mode,
      }
    })
  }
  if (action === 'clear') {
    return write(deps, request, buildId, (doc) => {
      const checked = requireConfirm(request.confirm, 'passive.clear')
      if (!checked.ok) return checked
      const stageId = selectedStageId(doc, request)
      if (!stageOf(doc, stageId)) return fail('STAGE_NOT_FOUND', `阶段不存在：${stageId}`, 'stage_id')
      clearStagePassives(doc, stageId)
      return { stage_id: stageId }
    })
  }
  if (action === 'export_image') {
    return read(deps, request, buildId, (doc) => {
      const tree = deps.game.tree
      if (!tree) return fail('INTERNAL', '天赋树未加载', 'tree')
      const stageId = selectedStageId(doc, request)
      if (!stageOf(doc, stageId)) return fail('STAGE_NOT_FOUND', `阶段不存在：${stageId}`, 'stage_id')
      const scope = (str(arg(request, 'scope')) || 'allocated') as TreeImageScope
      if (scope !== 'allocated' && scope !== 'full') {
        return fail('INVALID_ARG', 'scope 只能是 allocated 或 full', 'scope')
      }
      const passives = stageEntries(doc, stageId)?.passives ?? []
      const allocation = allocationFromPassives(passives, lookupFromGame(tree, deps.game.passiveIds), tree)
      const result = renderTreeImage({
        tree,
        passiveIds: passives.map((p) => p.id),
        passiveIdBySkill: deps.game.passiveIds.bySkill,
        skillByPassiveId: deps.game.passiveIds.byPassiveId,
        weaponSets: allocation.weaponSets,
        variantPicks: allocation.variantPicks,
        locales: deps.game.locales,
        scope,
      })
      return result ?? fail('INTERNAL', '图片生成失败', 'scope')
    })
  }
  return unknownAction(deps, buildId, action)
}

function skillTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Envelope {
  if (action === 'search') {
    return success(deps, buildId, queryGems(deps.game.catalog, {
      query: str(arg(request, 'query')),
      kind: (str(arg(request, 'kind')) || 'any') as 'any',
      color: str(arg(request, 'color')) as 'r' | undefined,
      category: str(arg(request, 'category')) || undefined,
      ids: Array.isArray(arg(request, 'ids')) ? (arg(request, 'ids') as string[]) : undefined,
      limit: arg(request, 'limit'),
    }))
  }
  if (action === 'list') {
    return read(deps, request, buildId, (doc) => {
      const stageId = selectedStageId(doc, request)
      if (!stageOf(doc, stageId)) return fail('STAGE_NOT_FOUND', `阶段不存在：${stageId}`, 'stage_id')
      const rows = stageEntries(doc, stageId)?.skills ?? []
      return {
        stage_id: stageId,
        skills: rows.map((row) => ({ skill_id: String(row.index), ...row.skill })),
      }
    })
  }
  if (action === 'add') {
    return write(deps, request, buildId, (doc) => {
      const stageId = selectedStageId(doc, request)
      const stage = requireStage(doc, stageId)
      if (!stage.ok) return stage
      const gemId = str(arg(request, 'gem_id'))
      const gem = requireGem(deps.game.catalog, gemId, 'main')
      if (!gem.ok) return gem
      const id = addSkill(doc, stageId, gemId)
      return id ? { skill_id: id, gem_id: gemId } : fail('INVALID_ARG', '添加失败', 'gem_id')
    })
  }
  if (action === 'replace' || action === 'set_level') {
    return write(deps, request, buildId, (doc) => {
      const skillId = str(arg(request, 'skill_id'))
      const checked = requireSkill(doc, skillId)
      if (!checked.ok) return checked
      const patch: { id?: string; gem_level?: number } = {}
      if (action === 'replace') {
        const gemId = str(arg(request, 'gem_id'))
        const gem = requireGem(deps.game.catalog, gemId, 'any')
        if (!gem.ok) return gem
        patch.id = gemId
      } else {
        const level = requireGemLevel(arg(request, 'gem_level'))
        if (!level.ok) return level
        patch.gem_level = level.data
      }
      patchSkill(doc, skillId, patch)
      return { skill_id: skillId, ...patch }
    })
  }
  if (action === 'remove') {
    return write(deps, request, buildId, (doc) => {
      const checked = requireConfirm(request.confirm, 'skill.remove')
      if (!checked.ok) return checked
      const skillId = str(arg(request, 'skill_id'))
      const target = requireSkill(doc, skillId)
      if (!target.ok) return target
      deleteSkill(doc, skillId)
      return { skill_id: skillId }
    })
  }
  if (action === 'move') {
    return write(deps, request, buildId, (doc) => {
      const stageId = selectedStageId(doc, request)
      const source = str(arg(request, 'source_id'))
      const target = str(arg(request, 'target_id'))
      const remap = moveSkill(doc, stageId, source, target)
      return remap ? { remap } : fail('SKILL_NOT_FOUND', '排序失败', 'source_id')
    })
  }
  if (action.startsWith('support_')) {
    return supportTools(action.slice('support_'.length), request, deps, buildId)
  }
  return unknownAction(deps, buildId, action)
}

function supportTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Envelope {
  return write(deps, request, buildId, (doc) => {
    const skillId = str(arg(request, 'skill_id'))
    const checked = requireSkill(doc, skillId)
    if (!checked.ok) return checked
    const skill = doc.skills[checked.data]
    const slot = num(arg(request, 'slot'))
    if (action === 'add') {
      const room = requireSupportRoom(skill)
      if (!room.ok) return room
      const gemId = str(arg(request, 'gem_id'))
      const gem = requireGem(deps.game.catalog, gemId, supportGemRole(skill))
      if (!gem.ok) return gem
      addSupport(doc, skillId, gemId)
      return { skill_id: skillId, gem_id: gemId, slot: (skill.support_skills?.length ?? 1) - 1 }
    }
    if (slot === undefined || !Number.isInteger(slot) || slot < 0 || slot >= (skill.support_skills?.length ?? 0)) {
      return fail('INVALID_ARG', '辅助槽位不存在', 'slot')
    }
    if (action === 'replace') {
      const gemId = str(arg(request, 'gem_id'))
      const gem = requireGem(deps.game.catalog, gemId, supportGemRole(skill))
      if (!gem.ok) return gem
      patchSupport(doc, skillId, slot, { id: gemId })
      return { skill_id: skillId, slot, gem_id: gemId }
    }
    if (action === 'set_level') {
      const level = requireGemLevel(arg(request, 'gem_level'))
      if (!level.ok) return level
      patchSupport(doc, skillId, slot, { gem_level: level.data })
      return { skill_id: skillId, slot, gem_level: level.data }
    }
    if (action === 'remove') {
      const confirm = requireConfirm(request.confirm, 'skill.support_remove')
      if (!confirm.ok) return confirm
      deleteSupport(doc, skillId, slot)
      return { skill_id: skillId, slot }
    }
    if (action === 'move') {
      const to = num(arg(request, 'to'))
      if (to === undefined || !Number.isInteger(to) || to < 0) {
        return fail('INVALID_ARG', '目标槽位无效', 'to')
      }
      moveSupport(doc, skillId, slot, to)
      return { skill_id: skillId, from: slot, to }
    }
    return fail('INVALID_ARG', `未知 action：support_${action}`, 'action')
  })
}

function equipmentTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Envelope {
  if (action === 'slots') {
    return read(deps, request, buildId, (doc) => ({
      slots: EQUIPMENT_SLOTS.map((slot) => ({
        id: slot.id,
        inventory_id: slot.inventoryId,
        label: slot.label,
        writable: !!slot.inventoryId,
        shown: slotShown(slot, doc),
      })),
    }))
  }
  if (action === 'get') {
    return read(deps, request, buildId, (doc) => {
      const stageId = selectedStageId(doc, request)
      if (!stageOf(doc, stageId)) return fail('STAGE_NOT_FOUND', `阶段不存在：${stageId}`, 'stage_id')
      return { stage_id: stageId, slots: stageEntries(doc, stageId)?.slots ?? [] }
    })
  }
  if (action === 'set' || action === 'clear') {
    return write(deps, request, buildId, (doc) => {
      const stageId = selectedStageId(doc, request)
      const stage = requireStage(doc, stageId)
      if (!stage.ok) return stage
      const inventoryId = str(arg(request, 'inventory_id') || arg(request, 'slot_id'))
      const slot = requireSlot(doc, inventoryId)
      if (!slot.ok) return slot
      const patch: { unique_name?: string; additional_text?: string } = {}
      if (action === 'set') {
        if (typeof arg(request, 'unique_name') === 'string') patch.unique_name = str(arg(request, 'unique_name'))
        if (typeof arg(request, 'additional_text') === 'string') patch.additional_text = str(arg(request, 'additional_text'))
        if (!Object.keys(patch).length) return fail('INVALID_ARG', '没有可更新的字段', 'args')
      } else {
        const confirm = requireConfirm(request.confirm, 'equipment.clear')
        if (!confirm.ok) return confirm
        patch.unique_name = ''
        patch.additional_text = ''
      }
      patchEquipment(doc, stageId, slot.data.inventoryId, patch)
      return { stage_id: stageId, inventory_id: slot.data.inventoryId, ...patch }
    })
  }
  return unknownAction(deps, buildId, action)
}

function catalogTools(
  action: string,
  request: ToolRequest,
  deps: ToolDeps,
  buildId: string,
): Envelope {
  if (action === 'gems') {
    return success(deps, buildId, queryGems(deps.game.catalog, {
      query: str(arg(request, 'query')),
      kind: (str(arg(request, 'kind')) || 'any') as 'any',
      color: str(arg(request, 'color')) as 'r' | undefined,
      category: str(arg(request, 'category')) || undefined,
      ids: Array.isArray(arg(request, 'ids')) ? (arg(request, 'ids') as string[]) : undefined,
      limit: arg(request, 'limit'),
    }))
  }
  if (action === 'gem') {
    const id = str(arg(request, 'id'))
    const page = queryGems(deps.game.catalog, { ids: [id] })
    return page.items.length
      ? success(deps, buildId, page.items[0])
      : failure(deps, buildId, { code: 'GEM_NOT_FOUND', message: `找不到宝石：${id}`, field: 'id' })
  }
  if (action === 'nodes') {
    return success(deps, buildId, queryNodes(
      deps.game.tree,
      deps.game.passiveIds,
      deps.game.locales,
      {
        query: str(arg(request, 'query')),
        class: str(arg(request, 'class')) || undefined,
        ascendancy: str(arg(request, 'ascendancy')) || undefined,
        ids: Array.isArray(arg(request, 'ids')) ? (arg(request, 'ids') as string[]) : undefined,
        limit: arg(request, 'limit'),
      },
    ))
  }
  if (action === 'classes') {
    return success(deps, buildId, { classes: queryClasses(deps.game.tree, deps.game.locales) })
  }
  if (action === 'slots') {
    return success(deps, buildId, {
      slots: EQUIPMENT_SLOTS.map((slot) => ({
        id: slot.id,
        inventory_id: slot.inventoryId,
        label: slot.label,
        writable: !!slot.inventoryId,
      })),
    })
  }
  if (action === 'status') {
    return success(deps, buildId, {
      manifest: deps.game.manifest,
      tree_error: deps.game.treeError,
      gem_count: deps.game.catalog.gems.length,
      domains: DOMAINS,
    })
  }
  return unknownAction(deps, buildId, action)
}
