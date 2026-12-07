import { describe, expect, it } from 'vitest'
import type { CatalogGem, GemCategory } from './catalog'
import { cutGroups, defaultGemCategory, orderedCategories } from './gemCutting'

function gem(name: string, tier: number, categories: string[], kind: CatalogGem['kind'] = 'active'): CatalogGem {
  return { id: name, name, kind, tags: [], color: 'g', requiredLevel: 1, categories, tier }
}

const categories: GemCategory[] = [
  { id: 'Ranger', name: '弓' },
  { id: 'Huntress', name: '战矛' },
  { id: 'Monk', name: '节杖' },
]

describe('gem cutting groups', () => {
  const gems = [
    gem('刺骨寒冰', 3, ['Huntress']),
    gem('回旋挥斩', 1, ['Huntress']),
    gem('闪电战矛', 3, ['Huntress']),
    gem('快速攻击', 1, ['Ranger'], 'support'),
    gem('熔岩冲击', 0, []),
  ]

  it('groups a weapon by roman tiers and leaves supports out', () => {
    const groups = cutGroups(gems, {
      kind: 'main',
      category: 'Huntress',
      equipped: new Set(),
      query: '',
      language: 'zh-Hans',
    })
    expect(groups.map((group) => group.label)).toEqual(['I', 'III'])
    expect(groups[0]?.gems.map((item) => item.name)).toEqual(['回旋挥斩'])
    expect(groups[1]?.gems.map((item) => item.name)).toEqual(['刺骨寒冰', '闪电战矛'])
  })

  it('puts gems without a tier under 其他 in 所有宝石', () => {
    const groups = cutGroups(gems, {
      kind: 'main',
      category: 'all',
      equipped: new Set(),
      query: '',
      language: 'zh-Hans',
    })
    expect(groups.map((group) => group.label)).toEqual(['I', 'III', '其他'])
    expect(groups.at(-1)?.gems.map((item) => item.name)).toEqual(['熔岩冲击'])
  })

  it('kind=any 同时列出主技能石与辅助宝石', () => {
    const groups = cutGroups(gems, {
      kind: 'any',
      category: 'all',
      equipped: new Set(),
      query: '',
      language: 'zh-Hans',
    })
    const names = groups.flatMap((group) => group.gems.map((item) => item.name)).sort()
    expect(names).toEqual(['回旋挥斩', '快速攻击', '熔岩冲击', '刺骨寒冰', '闪电战矛'].sort())
  })

  it('kind=any 搜索时匹配两类宝石', () => {
    const groups = cutGroups(gems, {
      kind: 'any',
      category: 'all',
      equipped: new Set(),
      query: '快速',
      language: 'zh-Hans',
    })
    expect(groups.flatMap((group) => group.gems.map((item) => item.name))).toEqual(['快速攻击'])
  })

  it('opens on the class category and keeps the game list order', () => {
    expect(defaultGemCategory('Huntress', categories)).toBe('Huntress')
    expect(defaultGemCategory('Warrior', categories)).toBe('all')
    expect(orderedCategories(categories).map((item) => item.name)).toEqual(['节杖', '战矛', '弓'])
  })
})
