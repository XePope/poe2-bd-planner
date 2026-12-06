import type { TreeNode } from '@poe2-toolkit/tree-core'
import { describe, expect, it } from 'vitest'
import { applyLocale, asTreeLocale, type TreeLocale } from './locale'

const node = {
  skill: 18684,
  name: 'Avatar of Fire',
  stats: ['75% of Damage Converted to Fire Damage', 'Deal no Non-Fire Damage'],
} as TreeNode

const locale: TreeLocale = {
  language: 'zh-CN',
  names: { 'Avatar of Fire': '火焰化身' },
  stats: { '75% of Damage Converted to Fire Damage': '75% 伤害转化为火焰伤害' },
}

describe('applyLocale', () => {
  it('replaces names and the stat lines that have a full translation', () => {
    const shown = applyLocale(node, locale)
    expect(shown.name).toBe('火焰化身')
    expect(shown.stats[0]).toBe('75% 伤害转化为火焰伤害')
    expect(shown.stats[1]).toBe('Deal no Non-Fire Damage')
  })

  it('keeps the original node when no locale is loaded', () => {
    expect(applyLocale(node, null)).toBe(node)
  })

  it('matches a stat after the tree has stripped keyword markup', () => {
    const loaded = asTreeLocale({
      language: 'zh-Hans',
      names: {},
      stats: {
        '15% increased chance to [Shock]': '感电几率提高 15%',
        'Gain [Tailwind|Tailwind] on Skill use': '技能使用时获得[Tailwind|提速尾流]',
      },
    })
    const shown = applyLocale({
      ...node,
      stats: ['15% increased chance to Shock', 'Gain Tailwind on Skill use'],
    }, loaded)
    expect(shown.stats).toEqual(['感电几率提高 15%', '技能使用时获得提速尾流'])
  })
})
