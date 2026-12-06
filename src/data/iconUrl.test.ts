import { describe, expect, it } from 'vitest'
import { localIconUrl } from './iconUrl'

const base = import.meta.env.BASE_URL || './'

describe('iconUrl', () => {
  it('maps official art paths to the local PNG cache', () => {
    expect(localIconUrl('Art/2DArt/SkillIcons/passives/Oracle/OracleNode.png')).toBe(
      `${base}icons/Art/2DArt/SkillIcons/passives/Oracle/OracleNode.png`,
    )
    expect(localIconUrl('Art/2DArt/SkillIcons/spark.png')).toBe(
      `${base}icons/Art/2DArt/SkillIcons/spark.png`,
    )
  })

  it('normalises other image extensions to PNG', () => {
    expect(localIconUrl('Art/2DArt/SkillIcons/spark.dds')).toBe(
      `${base}icons/Art/2DArt/SkillIcons/spark.png`,
    )
    expect(localIconUrl('Art/2DArt/SkillIcons/spark.webp')).toBe(
      `${base}icons/Art/2DArt/SkillIcons/spark.png`,
    )
  })

  it('returns null for paths that are not official art', () => {
    expect(localIconUrl('')).toBeNull()
    expect(localIconUrl(null)).toBeNull()
    expect(localIconUrl('spark')).toBeNull()
    expect(localIconUrl('passives/damage.webp')).toBeNull()
    expect(localIconUrl('Art/../secret.png')).toBeNull()
  })
})
