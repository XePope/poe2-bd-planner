import { describe, expect, it } from 'vitest'
import { gemTagList, gemTitle, isAscendancyGem, type CatalogGem } from './catalog'

const gem: CatalogGem = {
  id: 'Metadata/Items/Gems/SkillGemVolcanicFissure',
  name: '火山裂缝',
  nameHant: '炎火脈動',
  kind: 'active',
  tags: ['攻击', '火焰'],
  tagsHant: ['攻擊', '火焰'],
  color: 'r',
  requiredLevel: 1,
}

describe('gem names', () => {
  it('uses the simplified name by default', () => {
    expect(gemTitle(gem, 'zh-Hans')).toBe('火山裂缝')
    expect(gemTagList(gem, 'zh-Hans')).toEqual(['攻击', '火焰'])
  })

  it('uses the traditional name when that language is selected', () => {
    expect(gemTitle(gem, 'zh-Hant')).toBe('炎火脈動')
    expect(gemTagList(gem, 'zh-Hant')).toEqual(['攻擊', '火焰'])
  })

  it('keeps the simplified name when no traditional name is stored', () => {
    const hansOnly: CatalogGem = { ...gem, nameHant: undefined, tagsHant: undefined }
    expect(gemTitle(hansOnly, 'zh-Hant')).toBe('火山裂缝')
    expect(gemTagList(hansOnly, 'zh-Hant')).toEqual(['攻击', '火焰'])
  })
})

describe('ascendancy gems', () => {
  it('recognises both SkillGemAscendancy path spellings', () => {
    expect(isAscendancyGem('Metadata/Items/Gem/SkillGemAscendancyUnboundAvatar')).toBe(true)
    expect(isAscendancyGem('Metadata/Items/Gems/SkillGemAscendancyVirtuousBarrier')).toBe(true)
  })

  it('does not treat normal or unique gems as ascendancy', () => {
    expect(isAscendancyGem('Metadata/Items/Gems/SkillGemVolcanicFissure')).toBe(false)
    expect(isAscendancyGem('Metadata/Items/Gem/UniqueSkillGemWitheringPresence')).toBe(false)
  })
})
