import { buildScene, type TreeData } from '@poe2-toolkit/tree-core'
import { describe, expect, it } from 'vitest'
import { readGameCache } from '../data/loadGameData'
import { lookupFromGame } from './document'
import { allocationFromPassives, applyAllocation, emptyTree, toggleNode } from './treeEdit'
import { createDefaultDocument } from './document'
import {
  applyWarbandScene,
  chooseWarband,
  overlayWarbandNode,
  reconcileVariants,
  sceneAllocatedIds,
  warbandChoiceIndex,
  warbandParents,
  withWarbandChoices,
} from './warband'

const game = readGameCache()
const data = game.tree as TreeData
const lookup = lookupFromGame(data, game.passiveIds)
const duelist = data.classes.find((entry) => entry.name === 'Duelist')
if (!duelist) {
  throw new Error('缺少决斗者职业')
}

const LESSONS = 635
const REDBLADE = 19007
const MUTEWIND = 19993
const RED_NOTABLE = 52449
const MUTE_NOTABLE = 26959
const BLANK = 65349

function sceneSkills(allocated: number[], picks: Record<number, number> = {}) {
  const state = { ...emptyTree(), ascendancyNodes: allocated, variantPicks: picks }
  const scene = applyWarbandScene(buildScene(data, {
    allocation: { allocated: sceneAllocatedIds(state) },
  }), data, picks)
  return new Set(scene.nodes.map((node) => node.skill))
}

describe('战争之课战团选择', () => {
  it('只有战争之课的选项会解开相邻要点', () => {
    expect(warbandParents(data).map((node) => node.skill)).toEqual([LESSONS])
  })

  it('未选战团时显示空白占位，隐藏三套战团要点', () => {
    const shown = sceneSkills([LESSONS])
    expect(shown.has(BLANK)).toBe(true)
    expect(shown.has(RED_NOTABLE)).toBe(false)
    expect(shown.has(MUTE_NOTABLE)).toBe(false)
  })

  it('选定红刃后藏起空白占位，只揭开红刃要点', () => {
    const shown = sceneSkills([LESSONS], { [LESSONS]: REDBLADE })
    expect(shown.has(BLANK)).toBe(false)
    expect(shown.has(RED_NOTABLE)).toBe(true)
    expect(shown.has(MUTE_NOTABLE)).toBe(false)
    const node = overlayWarbandNode(data, data.nodes[LESSONS], { [LESSONS]: REDBLADE })
    expect(node.name).toBe('Redblade')
    expect(node.stats).toEqual(['Grants Skill: {Forge of the Molten One}'])
  })

  it('点亮战争之课后，战团选项按普通升华节点画在旁边', () => {
    const sceneFor = (allocated: number[], picks: Record<number, number> = {}) => {
      const state = { ...emptyTree(), ascendancyNodes: allocated, variantPicks: picks }
      const scene = applyWarbandScene(buildScene(data, {
        allocation: { allocated: sceneAllocatedIds(state) },
      }), data, picks)
      return withWarbandChoices(scene, data, picks)
    }
    const choices = [...warbandChoiceIndex(data).keys()]
    expect(choices).toHaveLength(3)
    expect(sceneFor([]).nodes.some((node) => choices.includes(node.skill))).toBe(false)

    const scene = sceneFor([LESSONS], { [LESSONS]: REDBLADE })
    const normal = scene.nodes.find((node) => node.kind === 'ascendancyNormal' && !choices.includes(node.skill))
    const placed = scene.nodes.filter((node) => choices.includes(node.skill))
    expect(placed).toHaveLength(3)
    for (const node of placed) {
      expect(node.kind).toBe('ascendancyNormal')
      expect(node.frameSize).toBe(normal?.frameSize)
      expect(node.ascendancy).toBe('Master at Arms')
      expect(node.allocated).toBe(node.skill === REDBLADE)
      expect(scene.connections.some((edge) => edge.from === LESSONS && edge.to === node.skill)).toBe(true)
    }
  })

  it('改选静风会丢掉红刃要点', () => {
    const picked = chooseWarband(data, {
      ...emptyTree(),
      ascendancyNodes: [LESSONS, RED_NOTABLE],
      variantPicks: { [LESSONS]: REDBLADE },
    }, LESSONS, MUTEWIND)
    expect(picked.variantPicks[LESSONS]).toBe(MUTEWIND)
    expect(picked.ascendancyNodes).toEqual([LESSONS])
  })

  it('取消战争之课会清掉战团选择和已点的战团要点', () => {
    const cleared = reconcileVariants(data, {
      ...emptyTree(),
      ascendancyNodes: [RED_NOTABLE],
      variantPicks: { [LESSONS]: REDBLADE },
    })
    expect(cleared.variantPicks[LESSONS]).toBeUndefined()
    expect(cleared.ascendancyNodes).toEqual([])
  })

  it('空白占位不能点亮', () => {
    const before = { ...emptyTree(), ascendancyNodes: [LESSONS] }
    expect(toggleNode(data, duelist, 'Master at Arms', before, BLANK, 0)).toEqual(before)
  })

  it('战团选择写进 planner_variant，读档后还能揭开要点', () => {
    const doc = createDefaultDocument()
    const stageId = doc.planner.stages[0].id
    applyAllocation(doc, stageId, {
      ...emptyTree(),
      ascendancyNodes: [LESSONS, RED_NOTABLE],
      variantPicks: { [LESSONS]: REDBLADE },
    }, lookup)
    const saved = doc.passives.find((row) => row.id === 'AscendancyDuelist1StyleSelection2')
    expect(saved?.planner_variant).toBe(REDBLADE)
    const restored = allocationFromPassives(doc.passives, lookup, data)
    expect(restored.variantPicks[LESSONS]).toBe(REDBLADE)
    expect(restored.ascendancyNodes).toContain(RED_NOTABLE)
  })
})
