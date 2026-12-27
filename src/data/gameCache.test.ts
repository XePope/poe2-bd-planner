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

  it('战争之课带上三个战团选项，空白占位带标记', () => {
    const lessons = (cache.tree.nodes as Record<string, {
      isMultipleChoiceVariant?: boolean
      variantChoices?: Array<{ id: number; name: string; icon: string; stats: string[] }>
    }>)['635']
    expect(lessons.isMultipleChoiceVariant).toBe(true)
    expect(lessons.variantChoices?.map((choice) => choice.id)).toEqual([19007, 19993, 20051])
    expect(lessons.variantChoices?.map((choice) => choice.name)).toEqual(['Redblade', 'Mutewind', 'Brinerot'])
    expect(lessons.variantChoices?.[0]?.stats).toEqual(['Grants Skill: {Forge of the Molten One}'])
    expect(cache.locales['zh-Hans']?.stats['Grants Skill: {Forge of the Molten One}']).toBe('获得技能：熔岩者的锻炉')
    expect(cache.locales['zh-Hans']?.names.Redblade).toBe('红刃')
    const nodesBySkill = cache.tree.nodes as Record<string, { warbandPlaceholder?: boolean; unlockNodes?: number[] }>
    for (const skill of ['65349', '2714', '56149', '36093']) {
      expect(nodesBySkill[skill]?.warbandPlaceholder).toBe(true)
    }
    expect(nodesBySkill['52449']?.unlockNodes).toEqual([19007])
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
