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
import { readDraft } from '../model/officialBuild'
import { readGameCache } from '../data/loadGameData'
import { applyAllocation, type PaintMode, type PassiveTreeState } from '../model/treeEdit'

export type PlannerTab = 'overview' | 'tree' | 'skills' | 'equipment'

interface ToastState {
  message: string
  error?: boolean
}

interface BuildState {
  doc: BuildDocument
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
  moveStage: (stageId: string, direction: -1 | 1) => void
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
}

function currentLookup() {
  const data = readGameCache()
  return lookupFromGame(data.tree, data.passiveIds)
}

const initial = readDraft()

export const useBuildStore = create<BuildState>()(immer((set) => ({
  doc: initial,
  activeStageId: initial.planner.stages[0]?.id ?? '',
  tab: 'overview',
  skillId: null,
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
  replaceDocument: (doc) => set({
    doc,
    activeStageId: doc.planner.stages[0]?.id ?? '',
    skillId: firstSkillId(doc, doc.planner.stages[0]?.id ?? ''),
    slotId: 'weapon1',
    tab: 'overview',
  }),
  resetDocument: () => set((state) => {
    const doc = createDefaultDocument()
    state.doc = doc
    state.activeStageId = doc.planner.stages[0].id
    state.skillId = null
    state.slotId = 'weapon1'
    state.tab = 'overview'
  }),
  patchMeta: (patch) => set((state) => {
    setInfo(state.doc, patch)
  }),
  applyClass: (className) => set((state) => {
    setClass(state.doc, className)
  }),
  applyAscendancy: (ascendancy) => set((state) => {
    setAscendancy(state.doc, ascendancy)
  }),
  patchStage: (stageId, patch) => set((state) => {
    patchStage(state.doc, stageId, patch)
  }),
  addStage: () => {
    const id = addStage(useBuildStore.getState().doc)
    set((state) => {
      state.activeStageId = id
      state.skillId = null
    })
  },
  duplicateStage: (stageId) => {
    const id = duplicateStage(useBuildStore.getState().doc, stageId)
    if (!id) {
      return
    }
    set((state) => {
      state.activeStageId = id
      state.skillId = firstSkillId(state.doc, id)
    })
  },
  deleteStage: (stageId) => set((state) => {
    if (state.doc.planner.stages.length <= 1) {
      return
    }
    const index = state.doc.planner.stages.findIndex((stage) => stage.id === stageId)
    deleteStage(state.doc, stageId)
    if (state.activeStageId === stageId) {
      const next = state.doc.planner.stages[Math.max(0, index - 1)]
      state.activeStageId = next?.id ?? ''
      state.skillId = next ? firstSkillId(state.doc, next.id) : null
    }
  }),
  moveStage: (stageId, direction) => set((state) => {
    moveStage(state.doc, stageId, direction)
  }),
  setPassive: (stageId, tree) => set((state) => {
    applyAllocation(state.doc, stageId, tree, currentLookup())
  }),
  clearPassive: (stageId) => set((state) => {
    clearStagePassives(state.doc, stageId)
  }),
  addSkill: (stageId, gemId) => set((state) => {
    state.skillId = addSkill(state.doc, stageId, gemId)
  }),
  patchSkill: (stageId, skillId, patch) => set((state) => {
    void stageId
    patchSkill(state.doc, skillId, patch)
  }),
  deleteSkill: (stageId, skillId) => set((state) => {
    deleteSkill(state.doc, skillId)
    if (state.skillId === skillId) {
      state.skillId = firstSkillId(state.doc, stageId)
    }
  }),
  moveSkill: (stageId, sourceId, targetId) => set((state) => {
    const remap = moveSkill(state.doc, stageId, sourceId, targetId)
    if (remap && state.skillId && remap[state.skillId]) {
      state.skillId = remap[state.skillId]
    }
  }),
  moveSupport: (stageId, skillId, from, to) => set((state) => {
    void stageId
    moveSupport(state.doc, skillId, from, to)
  }),
  addSupport: (stageId, skillId, gemId) => set((state) => {
    void stageId
    addSupport(state.doc, skillId, gemId)
  }),
  patchSupport: (stageId, skillId, slot, patch) => set((state) => {
    void stageId
    patchSupport(state.doc, skillId, slot, patch)
  }),
  deleteSupport: (stageId, skillId, slot) => set((state) => {
    void stageId
    deleteSupport(state.doc, skillId, slot)
  }),
  patchEquipment: (stageId, slotId, patch) => set((state) => {
    patchEquipment(state.doc, stageId, slotId, patch)
  }),
})))

function firstSkillId(doc: BuildDocument, stageId: string): string | null {
  const skill = stageEntries(doc, stageId)?.skills[0]
  return skill ? String(skill.index) : null
}

export function useActiveStage(): PlannerStage | undefined {
  const doc = useBuildStore((state) => state.doc)
  const activeStageId = useBuildStore((state) => state.activeStageId)
  return doc.planner.stages.find((stage) => stage.id === activeStageId)
}
