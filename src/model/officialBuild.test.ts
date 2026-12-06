import { describe, expect, it } from 'vitest'
import { indexPassiveIds } from '../data/passiveIds'
import {
  addSkill,
  addSupport,
  createDefaultDocument,
  patchEquipment,
  patchSkill,
  patchSupport,
  serializeBuild,
  setAscendancy,
  setClass,
  setInfo,
  stageEntries,
  type BuildLookup,
} from './document'
import { readBuildFile } from './officialBuild'
import { allocationFromPassives } from './treeEdit'

const lookup: BuildLookup = {
  classByInternalId: { Witch1: 'Witch', Monk1: 'Monk' },
  nameByInternalId: { Witch1: 'Infernalist', Monk1: 'Martial Artist' },
  internalByName: {
    Infernalist: 'Witch1',
    Witch1: 'Witch1',
    'Martial Artist': 'Monk1',
    Monk1: 'Monk1',
  },
  passiveIdBySkill: { 35426: 'strength89', 722: 'dexterity46', 1739: 'AscendancyMonk1Notable7' },
  skillByPassiveId: { strength89: 35426, dexterity46: 722, AscendancyMonk1Notable7: 1739 },
}

describe('official .build', () => {
  it('把数字天赋 id 配成官方字符串 id', () => {
    const index = indexPassiveIds({
      nodes: { '35426': { id: 'strength89', skill: 35426, name: 'Attribute' } },
    })
    expect(index.bySkill[35426]).toBe('strength89')
    expect(index.byPassiveId.strength89).toBe(35426)
  })

  it('导出的文件以官方 Build 为底，多出的字段挂在原记录上', () => {
    const doc = createDefaultDocument()
    setInfo(doc, { name: '电球女巫', author: '何' })
    setClass(doc, 'Witch')
    setAscendancy(doc, 'Witch1')
    const stageId = doc.planner.stages[0].id
    doc.passives.push({ id: 'strength89', level_interval: [1, 20], weapon_set: 1 })
    const spark = addSkill(doc, stageId, 'spark')
    const quake = addSkill(doc, stageId, 'Metadata/Items/Gems/SkillGemEarthquake')
    if (spark) {
      patchSkill(doc, spark, { gem_level: 12 })
    }
    if (quake) {
      patchSkill(doc, quake, { gem_level: 8 })
      addSupport(doc, quake, 'Metadata/Items/Gems/SupportGemFastForward')
      patchSupport(doc, quake, 0, { gem_level: 8 })
    }
    patchEquipment(doc, stageId, 'Weapon1', { unique_name: '某法杖', additional_text: '开荒用法杖' })

    const file = serializeBuild(doc)
    expect(file.name).toBe('电球女巫')
    expect(file.ascendancy).toBe('Witch1')
    expect(file.passives).toEqual([
      { id: 'strength89', level_interval: [1, 20], weapon_set: 1 },
    ])
    expect(file.skills).toEqual([
      { id: 'spark', planner_stage_id: stageId, level_interval: [1, 20], gem_level: 12 },
      {
        id: 'Metadata/Items/Gems/SkillGemEarthquake',
        planner_stage_id: stageId,
        level_interval: [1, 20],
        gem_level: 8,
        support_skills: [{ id: 'Metadata/Items/Gems/SupportGemFastForward', gem_level: 8 }],
      },
    ])
    expect(file.inventory_slots).toEqual([
      {
        inventory_id: 'Weapon1',
        planner_stage_id: stageId,
        level_interval: [1, 20],
        unique_name: '某法杖',
        additional_text: '开荒用法杖',
      },
    ])
    expect(file.planner).toEqual({
      class: 'Witch',
      stages: doc.planner.stages,
    })
    expect(file).not.toHaveProperty('version')
    expect(file).not.toHaveProperty('stages')

    const loaded = readBuildFile(JSON.stringify(file), lookup)
    expect(loaded.planner.class).toBe('Witch')
    expect(loaded.ascendancy).toBe('Witch1')
    expect(loaded.skills[0]?.gem_level).toBe(12)
    expect(loaded.inventory_slots[0]?.additional_text).toBe('开荒用法杖')
    const early = stageEntries(loaded, loaded.planner.stages[0].id)
    const lit = allocationFromPassives(early?.passives ?? [], lookup)
    expect(lit.allocatedNodes).toEqual([35426])
    expect(lit.weaponSets[35426]).toBe(1)
  })

  it('没有 planner 的官方文件按等级区间还原阶段', () => {
    const loaded = readBuildFile(JSON.stringify({
      name: 'Titan Warrior',
      author: 'Grinding Gear Games',
      ascendancy: 'Witch1',
      passives: [
        'melee17',
        { id: 'strength89', level_interval: [1, 20], weapon_set: 1 },
        { id: 'strength89', level_interval: [21, 100] },
      ],
      skills: [{
        id: 'Metadata/Items/Gems/SkillGemEarthquake',
        level_interval: [1, 20],
        support_skills: ['Metadata/Items/Gems/SupportGemFastForward'],
      }],
      inventory_slots: [{
        inventory_id: 'Weapon1',
        level_interval: [1, 20],
        unique_name: "Kalandra's Touch",
      }],
    }), lookup)
    expect(loaded.planner.class).toBe('Witch')
    expect(loaded.ascendancy).toBe('Witch1')
    expect(loaded.planner.stages.map((stage) => stage.level_interval)).toEqual([[1, 20], [21, 100]])
    expect(loaded.passives.map((passive) => passive.id)).toEqual(['melee17', 'strength89', 'strength89'])
    const early = loaded.planner.stages.find((stage) => stage.level_interval[1] === 20)
    const entries = early ? stageEntries(loaded, early.id) : undefined
    const lit = allocationFromPassives(entries?.passives ?? [], lookup)
    expect(lit.allocatedNodes).toEqual([35426])
    expect(lit.weaponSets[35426]).toBe(1)
    expect(entries?.skills[0]?.skill.id).toBe('Metadata/Items/Gems/SkillGemEarthquake')
    expect(entries?.skills[0]?.skill.support_skills?.[0]?.id).toBe('Metadata/Items/Gems/SupportGemFastForward')
    expect(entries?.slots.find((slot) => slot.inventory_id === 'Weapon1')?.unique_name).toBe("Kalandra's Touch")
  })

  it('游戏导出的文件用 Monk1，省略等级区间时整份文档共用一个阶段', () => {
    const loaded = readBuildFile(JSON.stringify({
      name: '孤城古城',
      author: 'poe.ninja',
      ascendancy: 'Monk1',
      passives: [
        { id: 'dexterity46' },
        { id: 'AscendancyMonk1Notable7' },
      ],
    }), lookup)
    expect(loaded.planner.class).toBe('Monk')
    expect(loaded.ascendancy).toBe('Monk1')
    expect(loaded.planner.stages).toHaveLength(1)
    expect(loaded.planner.stages[0]?.level_interval).toEqual([1, 100])
    const stageId = loaded.planner.stages[0].id
    expect(loaded.passives[0]).toEqual({ id: 'dexterity46', planner_stage_id: stageId })
    const entries = stageEntries(loaded, stageId)
    const lit = allocationFromPassives(entries?.passives ?? [], lookup)
    expect(lit.allocatedNodes).toEqual([722])
    expect(lit.ascendancyNodes).toEqual([1739])
    const file = serializeBuild(loaded)
    expect(file.passives).toEqual([
      { id: 'dexterity46', planner_stage_id: stageId },
      { id: 'AscendancyMonk1Notable7', planner_stage_id: stageId },
    ])
    expect(file.ascendancy).toBe('Monk1')
    expect(file.planner).toMatchObject({ class: 'Monk' })
  })
})
