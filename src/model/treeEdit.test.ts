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

  it('武器组点数包含共用节点', () => {
    const allocated = toggleNode(data, witch, 'Infernalist', emptyTree(), neighbor, 0)
    const shared = countPoints(data, allocated)
    expect(shared.weapon1).toBe(shared.passive)
    expect(shared.weapon2).toBe(shared.passive)

    const group1 = { ...allocated, weaponSets: { [neighbor!]: 1 as const } }
    const only1 = countPoints(data, group1)
    expect(only1.weapon1).toBe(shared.passive)
    expect(only1.weapon2).toBe(0)
  })
})
