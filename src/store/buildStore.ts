import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import {
  addSkill,
  addStage,
  addSticker,
  addSupport,
  clearStagePassives,
  copyStageTalent,
  deleteSkill,
  deleteStage,
  deleteSupport,
  duplicateStage,
  lookupFromGame,
  moveSkill,
  moveStage,
  moveSticker,
  moveSupport,
  patchEquipment,
  patchPassiveNote,
  patchSkill,
  patchStage,
  patchSupport,
  removeSticker,
  reorderStickers,
  stageEntries,
  setAscendancy,
  setClass,
  setInfo,
  updateStickerText,
  createDefaultDocument,
  type BuildDocument,
  type BuildInventorySlot,
  type BuildSkill,
  type PlannerStage,
} from '../model/document'
import { readBuildFile } from '../model/officialBuild'
import { readGameCache } from '../data/loadGameData'
import {
  requireGem,
  requireGemLevel,
  requireInterval,
  requireLastStage,
  requireSkill,
  requireSlot,
  requireStage,
  requireSupportRoom,
  supportGemRole,
  type Result,
} from '../model/guards'
import { applyAllocation, type PaintMode, type PassiveTreeState } from '../model/treeEdit'
import {
  activeEntry,
  newBuildId,
  readRegistry,
  writeRegistry,
  type BuildRegistry,
} from '../model/buildRegistry'

export type PlannerTab = 'overview' | 'tree' | 'skills' | 'equipment'

interface ToastState {
  message: string
  error?: boolean
}

export interface BuildSummary {
  id: string
  name: string
  sourcePath: string | null
  dirty: boolean
}

interface BuildState {
  doc: BuildDocument
  registry: BuildRegistry
  activeStageId: string
  tab: PlannerTab
  skillId: string | null
  slotId: string
  paintMode: PaintMode
  toast: ToastState | null
  draftAt: number | null
  setTab: (tab: PlannerTab) => void
  setStage: (id: string) => void
  setPaintMode: (mode: PaintMode) => void
  selectSkill: (id: string | null) => void
  selectSlot: (id: string) => void
  showToast: (message: string, error?: boolean) => void
  clearToast: () => void
  markDraft: (at: number) => void
  replaceDocument: (doc: BuildDocument) => void
  resetDocument: () => void
  patchMeta: (patch: Partial<Pick<BuildDocument, 'name' | 'author' | 'link' | 'description'>>) => void
  applyClass: (className: string) => void
  applyAscendancy: (ascendancy: string) => void
  patchStage: (stageId: string, patch: { name?: string; notes?: string; level_interval?: PlannerStage['level_interval'] }) => void
  addStage: () => void
  duplicateStage: (stageId: string) => void
  deleteStage: (stageId: string) => void
  moveStage: (sourceId: string, targetId: string) => void
  setPassive: (stageId: string, tree: PassiveTreeState) => void
  patchPassiveNote: (passiveId: string, note: string) => void
  clearPassive: (stageId: string) => void
  copyTalentToStages: (sourceStageId: string, targetStageIds: string[]) => boolean
  addSticker: (stageId: string, passiveId: string) => void
  moveSticker: (stageId: string, stickerId: string, dx: number, dy: number) => void
  updateStickerText: (stageId: string, stickerId: string, text: string) => void
  removeSticker: (stageId: string, stickerId: string) => void
  reorderStickers: (stageId: string, from: number, to: number) => void
  addSkill: (stageId: string, gemId: string) => void
  patchSkill: (stageId: string, skillId: string, patch: Partial<Pick<BuildSkill, 'id' | 'gem_level'>>) => void
  deleteSkill: (stageId: string, skillId: string) => void
  moveSkill: (stageId: string, sourceId: string, targetId: string) => void
  moveSupport: (stageId: string, skillId: string, from: number, to: number) => void
  addSupport: (stageId: string, skillId: string, gemId: string) => void
  patchSupport: (stageId: string, skillId: string, slot: number, patch: { id?: string; gem_level?: number }) => void
  deleteSupport: (stageId: string, skillId: string, slot: number) => void
  patchEquipment: (stageId: string, inventoryId: string, patch: Partial<Pick<BuildInventorySlot, 'unique_name' | 'additional_text'>>) => void
  listBuilds: () => BuildSummary[]
  newBuild: () => string
  openBuild: (doc: BuildDocument, sourcePath: string | null) => string
  selectBuild: (id: string) => boolean
  closeBuild: (id: string) => boolean
  markSaved: (id: string, path: string) => void
  commitDoc: () => void
  applyToBuild: (id: string, mutator: (doc: BuildDocument) => boolean | void) => boolean
  getBuildDoc: (id: string | null) => BuildDocument | undefined
  buildRevision: (id: string | null) => number
  bumpRevision: (id: string) => void
}

function currentLookup() {
  const data = readGameCache()
  return lookupFromGame(data.tree, data.passiveIds)
}

/** UI 与 MCP 共用同一份宝石目录做校验，规则集中在 guards.ts。 */
function currentCatalog() {
  return readGameCache().catalog
}

function firstSkillId(doc: BuildDocument, stageId: string): string | null {
  const skill = stageEntries(doc, stageId)?.skills[0]
  return skill ? String(skill.index) : null
}

function viewFor(doc: BuildDocument) {
  return {
    doc,
    activeStageId: doc.planner.stages[0]?.id ?? '',
    skillId: firstSkillId(doc, doc.planner.stages[0]?.id ?? ''),
    slotId: 'weapon1',
    tab: 'overview' as PlannerTab,
  }
}

const initialRegistry = readRegistry()
const initialDoc = activeEntry(initialRegistry).doc

type Setter = (updater: (state: BuildState) => void) => void

/**
 * 编辑动作唯一的提交口：同步 doc 回容器、标记 dirty、递增 revision、按需落盘。
 * UI 的 editing 与 MCP 的 applyToBuild 都经由此处，避免两条 surface 各维护一份版本语义。
 * 激活文档由 DraftSaver 统一落盘；非激活文档没有草稿兜底，必须立即写 registry。
 */
function commitEdit(state: BuildState, id: string): void {
  const entry = state.registry.builds.find((item) => item.id === id)
  if (!entry) return
  if (state.registry.activeId === id) {
    entry.doc = state.doc
  } else {
    writeRegistry(state.registry)
  }
  entry.dirty = true
  entry.revision = (entry.revision ?? 0) + 1
}

/** UI surface 的编辑入口。回调返回 false 表示校验未通过：不提交、不递增 revision。 */
function editing(set: Setter, run: (state: BuildState) => boolean | void) {
  set((state) => {
    if (run(state) === false) return
    commitEdit(state, state.registry.activeId)
  })
}

/** 校验失败时写入统一提示并返回 true（表示应中止）。判定规则来自 guards，与 MCP 共用同一份。 */
function reject(state: BuildState, result: Result<unknown>): boolean {
  if (result.ok) return false
  state.toast = { message: result.error.message, error: true }
  return true
}

export const useBuildStore = create<BuildState>()(immer((set, get) => ({
  doc: initialDoc,
  registry: initialRegistry,
  activeStageId: initialDoc.planner.stages[0]?.id ?? '',
  tab: 'overview',
  skillId: firstSkillId(initialDoc, initialDoc.planner.stages[0]?.id ?? ''),
  slotId: 'weapon1',
  paintMode: 0,
  toast: null,
  draftAt: null,
  setTab: (tab) => set({ tab }),
  setStage: (id) => set((state) => {
    state.activeStageId = id
    state.skillId = firstSkillId(state.doc, id)
  }),
  setPaintMode: (mode) => set({ paintMode: mode }),
  selectSkill: (id) => set({ skillId: id }),
  selectSlot: (id) => set({ slotId: id }),
  showToast: (message, error) => set({ toast: { message, error } }),
  clearToast: () => set({ toast: null }),
  markDraft: (at) => set({ draftAt: at }),
  replaceDocument: (doc) => {
    const state = get()
    const id = state.registry.activeId
    editing(set, (draft) => {
      Object.assign(draft, viewFor(doc))
      const entry = draft.registry.builds.find((item) => item.id === id)
      if (entry) {
        entry.doc = doc
        entry.dirty = true
      }
    })
  },
  resetDocument: () => {
    const doc = createDefaultDocument()
    get().replaceDocument(doc)
  },
  patchMeta: (patch) => editing(set, (state) => { setInfo(state.doc, patch) }),
  applyClass: (className) => editing(set, (state) => { setClass(state.doc, className) }),
  applyAscendancy: (ascendancy) => editing(set, (state) => { setAscendancy(state.doc, ascendancy) }),
  patchStage: (stageId, patch) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    if (patch.level_interval !== undefined) {
      const checked = requireInterval(patch.level_interval[0], patch.level_interval[1])
      if (reject(state, checked)) return false
    }
    patchStage(state.doc, stageId, patch)
  }),
  addStage: () => editing(set, (state) => {
    const id = addStage(state.doc)
    state.activeStageId = id
    state.skillId = null
  }),
  duplicateStage: (stageId) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    const id = duplicateStage(state.doc, stageId)
    if (!id) return false
    state.activeStageId = id
    state.skillId = firstSkillId(state.doc, id)
  }),
  deleteStage: (stageId) => editing(set, (state) => {
    if (reject(state, requireLastStage(state.doc, stageId))) return false
    const index = state.doc.planner.stages.findIndex((stage) => stage.id === stageId)
    deleteStage(state.doc, stageId)
    if (state.activeStageId === stageId) {
      const next = state.doc.planner.stages[Math.max(0, index - 1)]
      state.activeStageId = next?.id ?? ''
      state.skillId = next ? firstSkillId(state.doc, next.id) : null
    }
  }),
  moveStage: (sourceId, targetId) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, sourceId))) return false
    if (reject(state, requireStage(state.doc, targetId))) return false
    moveStage(state.doc, sourceId, targetId)
  }),
  setPassive: (stageId, tree) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    applyAllocation(state.doc, stageId, tree, currentLookup())
  }),
  patchPassiveNote: (passiveId, note) => editing(set, (state) => {
    patchPassiveNote(state.doc, passiveId, note)
  }),
  clearPassive: (stageId) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    clearStagePassives(state.doc, stageId)
  }),
  copyTalentToStages: (sourceStageId, targetStageIds) => {
    let ok = false
    editing(set, (state) => {
      if (reject(state, requireStage(state.doc, sourceStageId))) return false
      const targets = targetStageIds.filter((id) => id !== sourceStageId)
      if (!targets.length) {
        state.toast = { message: '请选择要覆盖的阶段。', error: true }
        return false
      }
      for (const id of targets) {
        if (reject(state, requireStage(state.doc, id))) return false
      }
      if (!copyStageTalent(state.doc, sourceStageId, targets)) {
        state.toast = { message: '没有可覆盖的阶段。', error: true }
        return false
      }
      ok = true
    })
    return ok
  },
  addSticker: (stageId, passiveId) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    if (addSticker(state.doc, stageId, passiveId) === null) return false
  }),
  moveSticker: (stageId, stickerId, dx, dy) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    moveSticker(state.doc, stageId, stickerId, dx, dy)
  }),
  updateStickerText: (stageId, stickerId, text) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    updateStickerText(state.doc, stageId, stickerId, text)
  }),
  removeSticker: (stageId, stickerId) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    removeSticker(state.doc, stageId, stickerId)
  }),
  reorderStickers: (stageId, from, to) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    reorderStickers(state.doc, stageId, from, to)
  }),
  addSkill: (stageId, gemId) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    const gem = requireGem(currentCatalog(), gemId, 'main')
    if (reject(state, gem)) return false
    const id = addSkill(state.doc, stageId, gemId)
    if (!id) return false
    state.skillId = id
  }),
  patchSkill: (stageId, skillId, patch) => editing(set, (state) => {
    void stageId
    if (reject(state, requireSkill(state.doc, skillId))) return false
    if (patch.id !== undefined) {
      const gem = requireGem(currentCatalog(), patch.id, 'any')
      if (reject(state, gem)) return false
    }
    if (patch.gem_level !== undefined) {
      const level = requireGemLevel(patch.gem_level)
      if (reject(state, level)) return false
    }
    patchSkill(state.doc, skillId, patch)
  }),
  deleteSkill: (stageId, skillId) => editing(set, (state) => {
    if (reject(state, requireSkill(state.doc, skillId))) return false
    deleteSkill(state.doc, skillId)
    if (state.skillId === skillId) state.skillId = firstSkillId(state.doc, stageId)
  }),
  moveSkill: (stageId, sourceId, targetId) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    const remap = moveSkill(state.doc, stageId, sourceId, targetId)
    if (!remap) return false
    if (state.skillId && remap[state.skillId]) state.skillId = remap[state.skillId]
  }),
  moveSupport: (stageId, skillId, from, to) => editing(set, (state) => {
    void stageId
    if (reject(state, requireSkill(state.doc, skillId))) return false
    moveSupport(state.doc, skillId, from, to)
  }),
  addSupport: (stageId, skillId, gemId) => editing(set, (state) => {
    void stageId
    const checked = requireSkill(state.doc, skillId)
    if (!checked.ok) { reject(state, checked); return false }
    const main = state.doc.skills[checked.data]
    if (reject(state, requireSupportRoom(main))) return false
    const gem = requireGem(currentCatalog(), gemId, supportGemRole(main))
    if (reject(state, gem)) return false
    addSupport(state.doc, skillId, gemId)
  }),
  patchSupport: (stageId, skillId, slot, patch) => editing(set, (state) => {
    void stageId
    const checked = requireSkill(state.doc, skillId)
    if (!checked.ok) { reject(state, checked); return false }
    if (patch.id !== undefined) {
      const main = state.doc.skills[checked.data]
      const gem = requireGem(currentCatalog(), patch.id, supportGemRole(main))
      if (reject(state, gem)) return false
    }
    if (patch.gem_level !== undefined) {
      const level = requireGemLevel(patch.gem_level)
      if (reject(state, level)) return false
    }
    patchSupport(state.doc, skillId, slot, patch)
  }),
  deleteSupport: (stageId, skillId, slot) => editing(set, (state) => {
    void stageId
    if (reject(state, requireSkill(state.doc, skillId))) return false
    deleteSupport(state.doc, skillId, slot)
  }),
  patchEquipment: (stageId, slotId, patch) => editing(set, (state) => {
    if (reject(state, requireStage(state.doc, stageId))) return false
    const slot = requireSlot(state.doc, slotId)
    if (reject(state, slot)) return false
    patchEquipment(state.doc, stageId, slotId, patch)
  }),
  listBuilds: () => get().registry.builds.map((entry) => ({
    id: entry.id,
    name: entry.doc.name,
    sourcePath: entry.sourcePath,
    dirty: entry.dirty,
  })),
  newBuild: () => {
    const id = newBuildId()
    set((state) => {
      state.registry.builds.push({ id, doc: createDefaultDocument(), sourcePath: null, dirty: false, revision: 0 })
      state.registry.activeId = id
      Object.assign(state, viewFor(state.registry.builds[state.registry.builds.length - 1].doc))
      writeRegistry(state.registry)
    })
    return id
  },
  openBuild: (doc, sourcePath) => {
    const existing = sourcePath
      ? get().registry.builds.find((entry) => entry.sourcePath === sourcePath)
      : undefined
    if (existing) {
      const id = existing.id
      set((state) => {
        const target = state.registry.builds.find((item) => item.id === id)
        if (target) {
          target.doc = doc
          target.dirty = true
          target.revision = (target.revision ?? 0) + 1
        }
        state.registry.activeId = id
        Object.assign(state, viewFor(doc))
        writeRegistry(state.registry)
      })
      return id
    }
    const id = newBuildId()
    set((state) => {
      state.registry.builds.push({ id, doc, sourcePath, dirty: true, revision: 0 })
      state.registry.activeId = id
      Object.assign(state, viewFor(doc))
      writeRegistry(state.registry)
    })
    return id
  },
  selectBuild: (id) => {
    if (!get().registry.builds.some((entry) => entry.id === id)) return false
    if (get().registry.activeId === id) return true
    set((state) => {
      const current = state.registry.builds.find((entry) => entry.id === state.registry.activeId)
      if (current) current.doc = state.doc
      state.registry.activeId = id
      const target = state.registry.builds.find((entry) => entry.id === id)
      if (target) Object.assign(state, viewFor(target.doc))
      writeRegistry(state.registry)
    })
    return true
  },
  closeBuild: (id) => {
    const builds = get().registry.builds
    if (builds.length <= 1) return false
    set((state) => {
      const current = state.registry.builds.find((entry) => entry.id === state.registry.activeId)
      if (current) current.doc = state.doc
      const index = state.registry.builds.findIndex((entry) => entry.id === id)
      if (index < 0) return
      state.registry.builds.splice(index, 1)
      if (state.registry.activeId === id) {
        const next = state.registry.builds[Math.max(0, index - 1)]
        state.registry.activeId = next.id
        Object.assign(state, viewFor(next.doc))
      }
      writeRegistry(state.registry)
    })
    return true
  },
  markSaved: (id, path) => set((state) => {
    const entry = state.registry.builds.find((item) => item.id === id)
    if (entry) {
      entry.sourcePath = path
      entry.dirty = false
    }
    writeRegistry(state.registry)
  }),
  commitDoc: () => set((state) => {
    const entry = state.registry.builds.find((item) => item.id === state.registry.activeId)
    if (entry) entry.doc = state.doc
    writeRegistry(state.registry)
  }),
  applyToBuild: (id, mutator) => {
    const entry = get().registry.builds.find((item) => item.id === id)
    if (!entry) return false
    let applied = false
    set((state) => {
      const target = state.registry.builds.find((item) => item.id === id)
      if (!target) return
      const doc = state.registry.activeId === id ? state.doc : target.doc
      // 与 UI 共用同一中止语义：回调返回 false 表示校验未通过，不提交、不递增 revision。
      if (mutator(doc) === false) return
      commitEdit(state, id)
      applied = true
    })
    return applied
  },
  getBuildDoc: (id) => {
    const state = get()
    if (!id || id === state.registry.activeId) return state.doc
    return state.registry.builds.find((entry) => entry.id === id)?.doc
  },
  buildRevision: (id) => {
    const state = get()
    const entry = id && id !== state.registry.activeId
      ? state.registry.builds.find((item) => item.id === id)
      : state.registry.builds.find((item) => item.id === state.registry.activeId)
    return entry?.revision ?? 0
  },
  bumpRevision: (id) => set((state) => {
    const entry = state.registry.builds.find((item) => item.id === id)
    if (entry) entry.revision = (entry.revision ?? 0) + 1
  }),
})))

export function useActiveStage(): PlannerStage | undefined {
  const doc = useBuildStore((state) => state.doc)
  const activeStageId = useBuildStore((state) => state.activeStageId)
  return doc.planner.stages.find((stage) => stage.id === activeStageId)
}

export { readBuildFile }
