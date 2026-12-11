import { describe, expect, it } from 'vitest'
import { useBuildStore } from './buildStore'

describe('阶段操作连续性', () => {
  it('新增、复制、删除阶段后仍可继续新增或复制', () => {
    const store = useBuildStore.getState()
    store.resetDocument()
    const first = useBuildStore.getState().doc.planner.stages[0].id
    useBuildStore.getState().addStage()
    expect(useBuildStore.getState().doc.planner.stages).toHaveLength(4)

    useBuildStore.getState().duplicateStage(first)
    expect(useBuildStore.getState().doc.planner.stages).toHaveLength(5)

    useBuildStore.getState().deleteStage(first)
    expect(useBuildStore.getState().doc.planner.stages).toHaveLength(4)

    expect(() => useBuildStore.getState().addStage()).not.toThrow()
    expect(useBuildStore.getState().doc.planner.stages).toHaveLength(5)
  })

  it('复制天赋覆盖目标阶段只产生一次提交', () => {
    useBuildStore.getState().resetDocument()
    const state = useBuildStore.getState()
    const [source, target] = state.doc.planner.stages
    useBuildStore.setState((draft) => {
      draft.doc.passives.push({ id: 'source-node', planner_stage_id: source.id })
      draft.doc.passives.push({ id: 'target-node', planner_stage_id: target.id })
    })
    const id = state.registry.activeId
    const before = state.buildRevision(id)

    expect(useBuildStore.getState().copyTalentToStages(source.id, [target.id])).toBe(true)

    const after = useBuildStore.getState()
    expect(after.doc.passives.filter((row) => row.planner_stage_id === target.id).map((row) => row.id))
      .toEqual(['source-node'])
    expect(after.doc.passives.filter((row) => row.planner_stage_id === source.id).map((row) => row.id))
      .toEqual(['source-node'])
    expect(after.buildRevision(id)).toBe(before + 1)
  })

  it('在 Immer draft 中复制带技能的阶段', () => {
    useBuildStore.getState().resetDocument()
    const source = useBuildStore.getState().doc.planner.stages[0].id
    useBuildStore.setState((state) => {
      state.doc.skills.push({
        id: 'test-gem',
        planner_stage_id: source,
        support_skills: [{ id: 'test-support', gem_level: 3 }],
      })
    })

    expect(() => useBuildStore.getState().duplicateStage(source)).not.toThrow()
    const doc = useBuildStore.getState().doc
    const copy = doc.planner.stages[1].id
    const copied = doc.skills.find((skill) => skill.planner_stage_id === copy)
    expect(copied?.support_skills).toEqual([{ id: 'test-support', gem_level: 3 }])
    expect(doc.skills).toHaveLength(2)
  })
})
