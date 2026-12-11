import { describe, expect, it } from 'vitest'
import { buildScene } from '@poe2-toolkit/tree-core'
import cache from '../generated/game-cache.json'
import { buildImageScene, frameScene } from './treeImage'
import { readGameCache } from '../data/loadGameData'
import type { TreeData } from '@poe2-toolkit/tree-core'

const game = readGameCache()
const data = game.tree as TreeData

describe('treeImage frameScene', () => {
  it('full 取主树边界', () => {
    const scene = buildScene(data)
    expect(frameScene(scene, { scope: 'full' })).toEqual(scene.mainBounds)
  })

  it('allocated 无分配时退回职业边界或主树边界', () => {
    const scene = buildScene(data)
    const frame = frameScene(scene, { scope: 'allocated', classId: 1 })
    expect(frame.maxX).toBeGreaterThan(frame.minX)
    expect(frame.maxY).toBeGreaterThan(frame.minY)
  })

  it('allocated 有分配时给出有限边界', () => {
    const skill = Object.keys(cache.tree.nodes)[0]
    const allocated = [Number(skill)]
    const scene = buildScene(data, { allocation: { allocated } })
    const frame = frameScene(scene, { scope: 'allocated' })
    expect(Number.isFinite(frame.minX)).toBe(true)
    expect(frame.maxX).toBeGreaterThan(frame.minX)
  })
})

describe('treeImage 武器组', () => {
  it('出图场景保留已分配节点的武器组标记', () => {
    const passiveId = Object.keys(game.passiveIds.byPassiveId)[0]
    const skill = game.passiveIds.byPassiveId[passiveId]
    const weaponSets = { [skill]: 2 as const }
    const scene = buildImageScene({
      tree: data,
      passiveIds: [passiveId],
      passiveIdBySkill: game.passiveIds.bySkill,
      skillByPassiveId: game.passiveIds.byPassiveId,
      weaponSets,
    })
    expect(scene.nodes.find((node) => node.skill === skill)?.weaponSet).toBe(2)
  })
})
