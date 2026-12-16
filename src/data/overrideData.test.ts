import type { TreeData } from '@poe2-toolkit/tree-core'
import { buildScene, classOverrideNode } from '@poe2-toolkit/tree-core'
import { describe, expect, it } from 'vitest'
import { readGameCache } from './loadGameData'

const data = readGameCache().tree as TreeData

describe('职业 / 升华显示覆盖', () => {
  it('GGPK 覆盖行进入树数据，且每个目标节点都可查询', () => {
    const pairs = data.classes.flatMap((cls) => Object.entries(cls.overridePairs ?? {}))
    expect(pairs.length).toBeGreaterThan(0)
    for (const [, target] of pairs) {
      expect(data.nodes[target]?.icon).toBeTruthy()
    }
  })

  it('Abyssal Lich 替代 Lich，并带自己的显示覆盖', () => {
    const witch = data.classes.find((cls) => cls.id === 1)
    const lich = witch?.ascendancies.find((asc) => asc.name === 'Abyssal Lich')
    expect(lich?.replaces).toBe('Lich')
    expect(Object.keys(lich?.overridePairs ?? {}).length).toBeGreaterThan(0)
  })

  it('切换职业会改变节点的图标与名称，几何位置不变', () => {
    const skill = 4739 // 基础节点：Spell Damage -> 女巫的 Spell and Minion Damage
    const base = data.nodes[skill]
    const shown = classOverrideNode(data, 1, base, null)
    expect(shown.name).not.toBe(base.name)
    expect(shown.icon).not.toBe(base.icon)
    expect(shown.group).toBe(base.group)
    expect(shown.x).toBe(base.x)
    const plain = buildScene(data, { allocation: { allocated: [] } }).nodes.find((node) => node.skill === skill)
    const witch = buildScene(data, { allocation: { allocated: [], classId: 1 } }).nodes.find((node) => node.skill === skill)
    expect(plain?.icon).toBe(base.icon)
    expect(witch?.icon).toBe(shown.icon)
  })
})
