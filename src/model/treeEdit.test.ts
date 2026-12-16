import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizeGggTree } from '@poe2-toolkit/tree-core/ggg'
import type { GggTreeJson } from '@poe2-toolkit/tree-core/ggg'
import { emptyTree } from './treeEdit'
import { countPoints, toggleNode } from './treeEdit'

const treeFile = path.resolve('data/passive-tree.json')

describe.skipIf(!existsSync(treeFile))('toggleNode', () => {
  const data = normalizeGggTree(
    JSON.parse(readFileSync(treeFile, 'utf8')) as GggTreeJson,
    '0_5',
  )
  const witch = data.classes.find((entry) => entry.name === 'Witch')
  if (!witch) {
    throw new Error('缺少女巫职业')
  }
  const neighbor = data.nodes[witch.startNode]?.connections[0]?.id

  it('从职业起点沿边点亮，再点一次取消', () => {
    expect(neighbor).toBeTypeOf('number')
    const allocated = toggleNode(data, witch, 'Infernalist', emptyTree(), neighbor, 0)
    expect(allocated.allocatedNodes).toContain(neighbor)
    expect(countPoints(data, allocated).passive).toBeGreaterThan(0)
    const cleared = toggleNode(data, witch, 'Infernalist', allocated, neighbor, 0)
    expect(cleared.allocatedNodes).not.toContain(neighbor)
  })

  it('武器组点数与共用节点独立计数', () => {
    const allocated = toggleNode(data, witch, 'Infernalist', emptyTree(), neighbor, 0)
    const shared = countPoints(data, allocated)
    expect(shared.shared).toBe(shared.passive)
    expect(shared.weaponSet1).toBe(0)
    expect(shared.weaponSet2).toBe(0)

    const group1 = { ...allocated, weaponSets: { [neighbor!]: 1 as const } }
    const only1 = countPoints(data, group1)
    expect(only1.weaponSet1).toBe(shared.passive)
    expect(only1.shared).toBe(0)
    expect(only1.weaponSet2).toBe(0)
    expect(only1.weaponSet3).toBe(0)
  })

  it('武器组 III 点亮后归入 weaponSet3，取消时不会误删', () => {
    expect(neighbor).toBeTypeOf('number')
    const group3 = toggleNode(data, witch, 'Infernalist', emptyTree(), neighbor, 3)
    expect(group3.weaponSets[neighbor!]).toBe(3)
    const counted = countPoints(data, group3)
    expect(counted.weaponSet3).toBe(counted.passive)
    expect(counted.shared).toBe(0)
    // 库补丁让移除逻辑认识第三组：再点一次应清空该组。
    const cleared = toggleNode(data, witch, 'Infernalist', group3, neighbor, 3)
    expect(cleared.allocatedNodes).not.toContain(neighbor)
    expect(countPoints(data, cleared).weaponSet3).toBe(0)
  })
})
