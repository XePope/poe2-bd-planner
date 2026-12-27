import type { TreeData } from '@poe2-toolkit/tree-core'
import { describe, expect, it } from 'vitest'
import { readGameCache } from '../data/loadGameData'
import { collectActiveStats, mergeStats } from './statSummary'

const game = readGameCache()
const data = game.tree as TreeData

describe('mergeStats', () => {
  it('合并同类词缀数值并记录来源', () => {
    const merged = mergeStats([
      { skill: 1, name: '力量节点', raw: ['+8 to Strength'], localized: ['+8 力量'] },
      { skill: 2, name: '另一个力量', raw: ['+5 to Strength'], localized: ['+5 力量'] },
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].text).toBe('+13 力量')
    expect(merged[0].count).toBe(2)
    expect(merged[0].sources.map((source) => source.name)).toEqual(['力量节点', '另一个力量'])
  })

  it('译文数值位置与英文不同时仍能正确套回', () => {
    const merged = mergeStats([
      { skill: 1, name: 'A', raw: ['10% increased Attack Speed'], localized: ['攻击速度提高 10%'] },
      { skill: 2, name: 'B', raw: ['5% increased Attack Speed'], localized: ['攻击速度提高 5%'] },
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].text).toBe('攻击速度提高 15%')
  })

  it('不同词缀不混并', () => {
    const merged = mergeStats([
      { skill: 1, name: 'A', raw: ['12% increased Fire Damage'], localized: ['火焰伤害提高 12%'] },
      { skill: 2, name: 'B', raw: ['12% increased Cold Damage'], localized: ['冰霜伤害提高 12%'] },
    ])
    expect(merged).toHaveLength(2)
    expect(merged.map((stat) => stat.text)).toEqual(['火焰伤害提高 12%', '冰霜伤害提高 12%'])
  })

  it('无数值词缀去重，同一节点的重复词缀只记一次来源', () => {
    const merged = mergeStats([
      { skill: 1, name: 'A', raw: ['You can apply an additional Curse'], localized: ['你能施加一个额外诅咒'] },
      {
        skill: 1,
        name: 'A',
        raw: ['You can apply an additional Curse'],
        localized: ['你能施加一个额外诅咒'],
      },
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].text).toBe('你能施加一个额外诅咒')
    expect(merged[0].count).toBe(2)
    expect(merged[0].sources).toHaveLength(1)
  })

  it('译文数值顺序与英文相反时按对应关系套回，不错位', () => {
    const merged = mergeStats([
      {
        skill: 1,
        name: 'A',
        raw: ['8% to A and 12% to B'],
        localized: ['B 12% 和 A 8%'],
      },
      {
        skill: 2,
        name: 'B',
        raw: ['5% to A and 3% to B'],
        localized: ['B 3% 和 A 5%'],
      },
    ])
    expect(merged[0].text).toBe('B 15% 和 A 13%')
  })

  it('小数数值合并后去掉多余的零', () => {
    const merged = mergeStats([
      { skill: 1, name: 'A', raw: ['+1.5% to X'], localized: ['+1.5% 某属性'] },
      { skill: 2, name: 'B', raw: ['+2.5% to X'], localized: ['+2.5% 某属性'] },
    ])
    expect(merged[0].text).toBe('+4% 某属性')
  })

  it('原文与译文长度不一致时按较短的一方处理', () => {
    const merged = mergeStats([
      { skill: 1, name: 'A', raw: ['+8 to Strength', '+3 to Dexterity'], localized: ['+8 力量'] },
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0].text).toBe('+8 力量')
  })
})

describe.skipIf(!data)('collectActiveStats 真实数据', () => {
  const locale = game.locales['zh-Hant'] ?? null

  it('同类属性节点合并为一条，数值相加', () => {
    const skills = Object.values(data.nodes)
      .filter((node) => node.stats.length === 1 && node.stats[0] === '+5 to any Attribute')
      .slice(0, 3)
      .map((node) => node.skill)
    expect(skills).toHaveLength(3)
    const stats = collectActiveStats(
      data,
      null,
      '',
      { allocatedNodes: skills, ascendancyNodes: [], weaponSets: {}, variantPicks: {} },
      locale,
    )
    expect(stats).toHaveLength(1)
    expect(stats[0].text).toBe(locale?.stats['+5 to any Attribute']?.replace('5', '15'))
    expect(stats[0].count).toBe(3)
  })

  it('多数值且中英文语序不同的词缀保留中文译文', () => {
    const pair = Object.entries(locale?.stats ?? {})
      .find(([english]) => !/\d/.test(english) && Object.values(data.nodes).some((node) => node.stats.includes(english)))
    expect(pair).toBeTruthy()
    const [english, translated] = pair!
    const skill = Object.values(data.nodes).find((node) => node.stats.includes(english))!.skill
    const stats = collectActiveStats(
      data,
      null,
      '',
      { allocatedNodes: [skill], ascendancyNodes: [], weaponSets: {}, variantPicks: {} },
      locale,
    )
    expect(stats.some((item) => item.text === translated)).toBe(true)
  })

  it('批量节点合并后不残留占位符或 NaN', () => {
    const skills = Object.values(data.nodes).slice(0, 60).map((node) => node.skill)
    const stats = collectActiveStats(
      data,
      null,
      '',
      { allocatedNodes: skills, ascendancyNodes: [], weaponSets: {}, variantPicks: {} },
      locale,
    )
    expect(stats.length).toBeGreaterThan(0)
    for (const stat of stats) {
      expect(stat.text).not.toContain('#')
      expect(stat.text).not.toContain('NaN')
    }
  })
})
