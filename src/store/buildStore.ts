import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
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
  patchEquipment,
  patchSkill,
  patchStage,
  patchSupport,
  stageEntries,
  setAscendancy,
  setClass,
  setInfo,
  createDefaultDocument,
  type BuildDocument,
  type BuildInventorySlot,
  type BuildSkill,
  type PlannerStage,
} from '../model/document'
import { readBuildFile } from '../model/officialBuild'
import { readGameCache } from '../data/loadGameData'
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
  clearPassive: (stageId: string) => void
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
  applyToBuild: (id: string, mutator: (doc: BuildDocument) => void) => boolean
  getBuildDoc: (id: string | null) => BuildDocument | undefined
  buildRevision: (id: string | null) => number
  bumpRevision: (id: string) => void
}

function currentLookup() {
  const data = readGameCache()
  return lookupFromGame(data.tree, data.passiveIds)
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

/** 编辑动作的单一写入口：改完 doc 后同步回当前 build，保证 UI 与 registry 只有一份真相。 */
function editing(set: Setter, run: (state: BuildState) => void) {
  set((state) => {
    run(state)
    const entry = state.registry.builds.find((item) => item.id === state.registry.activeId)
    if (entry) {
      entry.doc = state.doc
      entry.dirty = true
      entry.revision = (entry.revision ?? 0) + 1
    }
  })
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
  patchStage: (stageId, patch) => editing(set, (state) => { patchStage(state.doc, stageId, patch) }),
  addStage: () => editing(set, (state) => {
    const id = addStage(state.doc)
    state.activeStageId = id
    state.skillId = null
  }),
  duplicateStage: (stageId) => editing(set, (state) => {
    const id = duplicateStage(state.doc, stageId)
    if (!id) return
    state.activeStageId = id
    state.skillId = firstSkillId(state.doc, id)
  }),
  deleteStage: (stageId) => editing(set, (state) => {
    if (state.doc.planner.stages.length <= 1) return
    const index = state.doc.planner.stages.findIndex((stage) => stage.id === stageId)
    deleteStage(state.doc, stageId)
    if (state.activeStageId === stageId) {
      const next = state.doc.planner.stages[Math.max(0, index - 1)]
      state.activeStageId = next?.id ?? ''
      state.skillId = next ? firstSkillId(state.doc, next.id) : null
    }
  }),
  moveStage: (sourceId, targetId) => editing(set, (state) => {
    moveStage(state.doc, sourceId, targetId)
  }),
  setPassive: (stageId, tree) => editing(set, (state) => {
    applyAllocation(state.doc, stageId, tree, currentLookup())
  }),
  clearPassive: (stageId) => editing(set, (state) => {
    clearStagePassives(state.doc, stageId)
  }),
  addSkill: (stageId, gemId) => editing(set, (state) => {
    state.skillId = addSkill(state.doc, stageId, gemId)
  }),
  patchSkill: (stageId, skillId, patch) => editing(set, (state) => {
    void stageId
    patchSkill(state.doc, skillId, patch)
  }),
  deleteSkill: (stageId, skillId) => editing(set, (state) => {
    deleteSkill(state.doc, skillId)
    if (state.skillId === skillId) state.skillId = firstSkillId(state.doc, stageId)
  }),
  moveSkill: (stageId, sourceId, targetId) => editing(set, (state) => {
    const remap = moveSkill(state.doc, stageId, sourceId, targetId)
    if (remap && state.skillId && remap[state.skillId]) state.skillId = remap[state.skillId]
  }),
  moveSupport: (stageId, skillId, from, to) => editing(set, (state) => {
    void stageId
    moveSupport(state.doc, skillId, from, to)
  }),
  addSupport: (stageId, skillId, gemId) => editing(set, (state) => {
    void stageId
    addSupport(state.doc, skillId, gemId)
  }),
  patchSupport: (stageId, skillId, slot, patch) => editing(set, (state) => {
    void stageId
    patchSupport(state.doc, skillId, slot, patch)
  }),
  deleteSupport: (stageId, skillId, slot) => editing(set, (state) => {
    void stageId
    deleteSupport(state.doc, skillId, slot)
  }),
  patchEquipment: (stageId, slotId, patch) => editing(set, (state) => {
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
    set((state) => {
      const target = state.registry.builds.find((item) => item.id === id)
      if (!target) return
      if (state.registry.activeId === id) {
        mutator(state.doc)
        target.doc = state.doc
      } else {
        mutator(target.doc)
      }
      target.dirty = true
      target.revision = (target.revision ?? 0) + 1
      writeRegistry(state.registry)
    })
    return true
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
