import { describe, expect, it } from 'vitest'
import cache from '../generated/game-cache.json'

const nodes = Object.values(cache.tree.nodes)

describe('game-cache 天赋树数据完整性', () => {
  it('不带入未启用的 [DNT-UNUSED] 占位节点', () => {
    const bad = nodes.filter((node) =>
      (node.stats ?? []).some((line) => line.includes('DNT-UNUSED')),
    )
    expect(bad.map((node) => node.skill)).toEqual([])
  })

  it('不带入未启用升华盘的残留节点', () => {
    // 这些 skill 属于 ascendancy 表里标了 [DNT-UNUSED] 的未启用升华，
    // 官方导出会剔除其全部节点。历史数据曾残留 Ranger2（Arcane Archer）
    // 等盘，双击时能点出空白无图标节点。
    const removedSkills = [11023, 7336, 50878, 30837, 2373, 24665]
    for (const skill of removedSkills) {
      expect(nodes.some((node) => node.skill === skill)).toBe(false)
    }
  })
})
