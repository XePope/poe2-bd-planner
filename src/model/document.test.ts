import { describe, expect, it } from 'vitest'
import {
  addSkill,
  addStage,
  addSticker,
  addSupport,
  createDefaultDocument,
  copyStageTalent,
  duplicateStage,
  moveSkill,
  moveSupport,
  normalizeDocument,
  patchPassiveNote,
  patchSupport,
  removeSticker,
  reorderStickers,
  replaceStagePassives,
  serializeBuild,
  serializeStageBuilds,
  stageEntries,
} from './document'
import { canUseThirdWeaponSet, EQUIPMENT_SLOTS, slotById, slotShown } from './slots'

describe('normalizeDocument', () => {
  it('接受官方形状的默认文档', () => {
    const doc = createDefaultDocument()
    const again = normalizeDocument(JSON.parse(JSON.stringify(doc)) as unknown)
    expect(again.name).toBe('未命名 BD')
    expect(again.planner.stages).toHaveLength(3)
    expect(again.passives).toEqual([])
    expect(again.ascendancy).toBeUndefined()
    expect(again.planner).not.toHaveProperty('gems')
    expect(again.planner).not.toHaveProperty('items')
  })

  it('物品槽只保留官方文本', () => {
    const loaded = normalizeDocument({
      name: '帽',
      inventory_slots: [{
        inventory_id: 'Helm1',
        unique_name: '某头盔',
        additional_text: '高生命',
      }],
      planner: {
        class: '',
        stages: [{ id: 's', name: '全程', notes: '', level_interval: [1, 100] }],
      },
    })
    const helm = loaded.inventory_slots.find((slot) => slot.inventory_id === 'Helm1')
    expect(helm).toEqual({
      inventory_id: 'Helm1',
      planner_stage_id: 's',
      unique_name: '某头盔',
      additional_text: '高生命',
    })
    expect(EQUIPMENT_SLOTS.map((slot) => slot.inventoryId)).toContain('Helm1')
    expect(EQUIPMENT_SLOTS.map((slot) => slot.inventoryId).filter(Boolean)).toEqual([
      'Weapon2', 'Weapon3', 'Weapon1', 'Offhand1', 'Offhand2', 'Offhand3',
      'Helm1', 'BodyArmour1', 'Belt1',
      'Ring1', 'Gloves1', 'Amulet1', 'Ring3', 'Ring2', 'Boots1',
      'Flask1',
    ])
  })

  it('第三枚戒指只在女猎手的仪祭师下出现', () => {
    const ring = slotById('ring3')
    expect(ring?.inventoryId).toBe('Ring3')
    expect(slotShown(ring!, { planner: { class: 'Huntress' }, ascendancy: 'Huntress3' })).toBe(true)
    expect(slotShown(ring!, { planner: { class: 'Huntress' }, ascendancy: 'Huntress1' })).toBe(false)
    expect(slotShown(ring!, { planner: { class: 'Monk' }, ascendancy: 'Huntress3' })).toBe(false)
    expect(slotShown(slotById('ring1')!, { planner: { class: 'Monk' } })).toBe(true)
  })

  it('武器 III 与副手 III 只在决斗者的武器大师下出现', () => {
    const weapon3 = slotById('weapon3')
    const offhand3 = slotById('offhand3')
    expect(weapon3?.inventoryId).toBe('Weapon3')
    expect(offhand3?.inventoryId).toBe('Offhand3')
    const master = { planner: { class: 'Duelist' }, ascendancy: 'Duelist1' }
    expect(slotShown(weapon3!, master)).toBe(true)
    expect(slotShown(offhand3!, master)).toBe(true)
    expect(slotShown(weapon3!, { planner: { class: 'Duelist' }, ascendancy: 'Duelist2' })).toBe(false)
    expect(slotShown(weapon3!, { planner: { class: 'Monk' }, ascendancy: 'Duelist1' })).toBe(false)
    expect(canUseThirdWeaponSet({ planner: { class: 'Duelist' }, ascendancy: 'Duelist1' })).toBe(true)
    expect(canUseThirdWeaponSet({ planner: { class: 'Duelist' }, ascendancy: 'Duelist2' })).toBe(false)
  })

  it('右侧药剂与三枚饰品只作占位，不可写入', () => {
    for (const id of ['flask2', 'charm1', 'charm2', 'charm3']) {
      const slot = slotById(id)!
      expect(slot.placeholder).toBe(true)
      expect(slot.inventoryId).toBe('')
    }
    expect(slotById('flask1')?.placeholder).toBeUndefined()
  })

  it('拒绝不是 Build 的文件', () => {
    expect(() => normalizeDocument({ version: '1.0', game: 'poe1', meta: {}, stages: [{}] })).toThrow(/游戏的 \.build 文件/)
  })
})

describe('多阶段复用同一个 id', () => {
  it('同一个技能可以添加到多个阶段，每段各带自己的等级区间', () => {
    const doc = createDefaultDocument()
    const early = doc.planner.stages[0]
    const late = doc.planner.stages[2]
    const first = addSkill(doc, early.id, 'Metadata/Items/Gems/SkillGemSpark')
    const second = addSkill(doc, late.id, 'Metadata/Items/Gems/SkillGemSpark')
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    expect(doc.skills).toHaveLength(2)
    expect(doc.skills[0].level_interval).toEqual(early.level_interval)
    expect(doc.skills[1].level_interval).toEqual(late.level_interval)
  })
})

describe('技能组排序', () => {
  it('拖动技能只重排当前阶段，不改变其他阶段的记录和下标映射', () => {
    const doc = createDefaultDocument()
    const early = doc.planner.stages[0]
    const late = doc.planner.stages[2]
    const a = addSkill(doc, early.id, 'Metadata/Items/Gems/SkillGemSpark')!
    const b = addSkill(doc, early.id, 'Metadata/Items/Gems/SkillGemFrostbolt')!
    const c = addSkill(doc, early.id, 'Metadata/Items/Gems/SkillGemFireball')!
    addSkill(doc, late.id, 'Metadata/Items/Gems/SkillGemSpark')

    const remap = moveSkill(doc, early.id, a, c)
    expect(remap).toEqual({ [a]: c, [b]: a, [c]: b })
    expect(stageEntries(doc, early.id)?.skills.map((row) => row.skill.id)).toEqual([
      'Metadata/Items/Gems/SkillGemFrostbolt',
      'Metadata/Items/Gems/SkillGemFireball',
      'Metadata/Items/Gems/SkillGemSpark',
    ])
    expect(stageEntries(doc, late.id)?.skills.map((row) => row.index)).toEqual([3])
  })
})

describe('阶段按标记隔离', () => {
  const skillId = 'Metadata/Items/Gems/SkillGemSpark'

  it('同区间的两个阶段各有自己的技能，互不干扰', () => {
    const doc = createDefaultDocument()
    const [a, b] = doc.planner.stages
    b.level_interval = [...a.level_interval] as [number, number]
    addSkill(doc, a.id, skillId)
    const bSkill = addSkill(doc, b.id, 'Metadata/Items/Gems/SkillGemFrostbolt')

    expect(stageEntries(doc, a.id)?.skills.map((row) => row.skill.id)).toEqual([skillId])
    expect(stageEntries(doc, b.id)?.skills.map((row) => row.skill.id)).toEqual(['Metadata/Items/Gems/SkillGemFrostbolt'])
    expect(doc.skills.every((skill) => skill.planner_stage_id)).toBe(true)
    expect(bSkill).not.toBeNull()
  })

  it('复制阶段克隆记录给副本，改动副本不影响原阶段', () => {
    const doc = createDefaultDocument()
    const source = doc.planner.stages[0]
    addSkill(doc, source.id, skillId)
    const id = duplicateStage(doc, source.id)
    expect(id).not.toBeNull()

    const copySkills = stageEntries(doc, id!)?.skills ?? []
    expect(copySkills).toHaveLength(1)
    expect(copySkills[0].skill.planner_stage_id).toBe(id)
    expect(stageEntries(doc, source.id)?.skills[0].skill.planner_stage_id).toBe(source.id)
    expect(doc.skills).toHaveLength(2)
  })

  it('单阶段旧文档复制后，副本拿到独立记录', () => {
    const doc = normalizeDocument({
      name: '全程',
      passives: [{ id: 'dexterity46' }],
      planner: { class: '', stages: [] },
    })
    const id = duplicateStage(doc, doc.planner.stages[0].id)!
    expect(doc.passives).toHaveLength(2)
    expect(stageEntries(doc, id)?.passives.map((row) => row.id)).toEqual(['dexterity46'])
  })

  it('复制天赋覆盖目标阶段，改写归属并保留武器组与顺序标签', () => {
    const doc = createDefaultDocument()
    const [source, target] = doc.planner.stages
    replaceStagePassives(doc, source.id, [{
      id: 'dexterity46',
      planner_stage_id: source.id,
      weapon_set: 2,
      additional_text: '备注',
      planner_shared_stages: [source.id],
    }])
    const stickerId = addSticker(doc, source.id, 'dexterity46')!

    expect(copyStageTalent(doc, source.id, [source.id, target.id])).toBe(1)

    const copied = stageEntries(doc, target.id)?.passives ?? []
    expect(copied).toHaveLength(1)
    expect(copied[0]).toMatchObject({
      id: 'dexterity46',
      planner_stage_id: target.id,
      weapon_set: 2,
      additional_text: '备注',
      level_interval: target.level_interval,
    })
    expect(copied[0]).not.toHaveProperty('planner_shared_stages')
    const targetStickers = doc.planner.stages.find((item) => item.id === target.id)?.stickers ?? []
    expect(targetStickers).toHaveLength(1)
    expect(targetStickers[0].id).not.toBe(stickerId)
    expect(stageEntries(doc, source.id)?.passives).toHaveLength(1)
  })

  it('占满 1-100 时仍可新增阶段', () => {
    const doc = createDefaultDocument()
    const id = addStage(doc)
    expect(doc.planner.stages).toHaveLength(4)
    expect(doc.planner.stages[3].id).toBe(id)
  })

  it('旧文件按等级区间推断阶段归属，无区间记录归到第一阶段', () => {
    const doc = normalizeDocument({
      name: '旧文件',
      passives: [
        { id: 'a', level_interval: [1, 20] },
        { id: 'b', level_interval: [61, 100] },
        { id: 'c' },
      ],
    })
    const stages = doc.planner.stages
    expect(stages).toHaveLength(2)
    expect(doc.passives[0].planner_stage_id).toBe(stages[0].id)
    expect(doc.passives[1].planner_stage_id).toBe(stages[1].id)
    expect(doc.passives[2].planner_stage_id).toBe(stages[0].id)
  })

  it('导出再打开保留阶段归属', () => {
    const doc = createDefaultDocument()
    const stage = doc.planner.stages[1]
    addSkill(doc, stage.id, skillId)
    const restored = normalizeDocument(serializeBuild(doc))
    expect(stageEntries(restored, restored.planner.stages[1].id)?.skills.map((row) => row.skill.id)).toEqual([skillId])
  })
})

describe('跨阶段共用天赋导出', () => {
  const id = 'attack_speed25'

  function docWithSharedPassive(weaponSet?: 1 | 2) {
    const doc = createDefaultDocument()
    const [early, late] = doc.planner.stages
    doc.passives.push(
      {
        id,
        planner_stage_id: early.id,
        level_interval: [...early.level_interval] as [number, number],
        ...(weaponSet ? { weapon_set: weaponSet } : {}),
      },
      {
        id,
        planner_stage_id: late.id,
        level_interval: [...late.level_interval] as [number, number],
        ...(weaponSet ? { weapon_set: weaponSet } : {}),
      },
    )
    return { doc, early, late }
  }

  it('同一天赋跨阶段合并为一条连续区间记录', () => {
    const { doc, early, late } = docWithSharedPassive()
    const file = serializeBuild(doc) as { passives: Array<Record<string, unknown>> }
    expect(file.passives).toHaveLength(1)
    expect(file.passives[0].level_interval).toEqual([1, 60])
    expect(file.passives[0].planner_shared_stages).toEqual([early.id, late.id])
  })

  it('导出再打开后每个阶段仍各有这条天赋', () => {
    const { doc, early, late } = docWithSharedPassive()
    const restored = normalizeDocument(serializeBuild(doc))
    const earlyId = restored.planner.stages[0].id
    const lateId = restored.planner.stages[1].id
    expect(restored.passives).toHaveLength(2)
    expect(stageEntries(restored, earlyId)?.passives.map((row) => row.id)).toEqual([id])
    expect(stageEntries(restored, lateId)?.passives.map((row) => row.id)).toEqual([id])
    expect(restored.passives[0].planner_stage_id).toBe(earlyId)
    expect(restored.passives[1].planner_stage_id).toBe(lateId)
    expect(restored.passives[0].level_interval).toEqual(early.level_interval)
    expect(restored.passives[1].level_interval).toEqual(late.level_interval)
    expect(restored.passives.every((row) => !row.planner_shared_stages)).toBe(true)
    expect(early.id).not.toBe(late.id)
  })

  it('武器组不同的同 id 也合并，避免游戏只认第一条导致后一阶段缺失', () => {
    const doc = createDefaultDocument()
    const [early, late] = doc.planner.stages
    doc.passives.push(
      { id, planner_stage_id: early.id, level_interval: early.level_interval, weapon_set: 1 },
      { id, planner_stage_id: late.id, level_interval: late.level_interval, weapon_set: 2 },
    )
    const file = serializeBuild(doc) as { passives: Array<Record<string, unknown>> }
    expect(file.passives).toHaveLength(1)
    expect(file.passives[0].level_interval).toEqual([1, 60])
    expect(file.passives[0].planner_shared_stages).toEqual([early.id, late.id])
    expect(file.passives[0].planner_shared_weapon_sets).toEqual({ [early.id]: 1, [late.id]: 2 })
  })

  it('四个共用节点混用武器组时，每种 id 仍只导出一条', () => {
    const doc = createDefaultDocument()
    const [early, late] = doc.planner.stages
    const ids = ['attack45', 'attack43', 'attack42', 'attack41__']
    for (const id of ids) {
      doc.passives.push({ id, planner_stage_id: early.id, level_interval: early.level_interval })
      doc.passives.push({ id, planner_stage_id: late.id, level_interval: late.level_interval, weapon_set: 1 })
    }
    const file = serializeBuild(doc) as { passives: Array<Record<string, unknown>> }
    expect(file.passives).toHaveLength(4)
    expect(file.passives.map((row) => row.id)).toEqual(ids)
    expect(file.passives.every((row) => (row.planner_shared_stages as string[]).length === 2)).toBe(true)
  })

  it('合并记录重新打开后，各阶段恢复自己的武器组', () => {
    const doc = createDefaultDocument()
    const [early, late] = doc.planner.stages
    doc.passives.push(
      { id, planner_stage_id: early.id, level_interval: early.level_interval },
      { id, planner_stage_id: late.id, level_interval: late.level_interval, weapon_set: 2 },
    )
    const restored = normalizeDocument(serializeBuild(doc))
    const [first, second] = restored.planner.stages
    expect(restored.passives).toHaveLength(2)
    expect(stageEntries(restored, first.id)?.passives[0].weapon_set).toBeUndefined()
    expect(stageEntries(restored, second.id)?.passives[0].weapon_set).toBe(2)
    expect(restored.passives.every((row) => !row.planner_shared_weapon_sets)).toBe(true)
  })

  it('武器组 III 在跨阶段合并与还原中完整保留', () => {
    const doc = createDefaultDocument()
    const [early, late] = doc.planner.stages
    doc.passives.push(
      { id, planner_stage_id: early.id, level_interval: early.level_interval, weapon_set: 1 },
      { id, planner_stage_id: late.id, level_interval: late.level_interval, weapon_set: 3 },
    )
    const file = serializeBuild(doc) as { passives: Array<Record<string, unknown>> }
    expect(file.passives).toHaveLength(1)
    expect(file.passives[0].planner_shared_weapon_sets).toEqual({ [early.id]: 1, [late.id]: 3 })
    const restored = normalizeDocument(serializeBuild(doc))
    const [first, second] = restored.planner.stages
    expect(stageEntries(restored, first.id)?.passives[0].weapon_set).toBe(1)
    expect(stageEntries(restored, second.id)?.passives[0].weapon_set).toBe(3)
  })
})

describe('按阶段导出文件', () => {
  const gemA = 'Metadata/Items/Gems/SkillGemSpark'
  const gemB = 'Metadata/Items/Gems/SkillGemFrostbolt'
  const supportA = 'Metadata/Items/Gems/SupportGemFastForward'
  const shared = 'attack_speed25'

  function buildDoc() {
    const doc = createDefaultDocument()
    doc.name = '测试BD'
    const [early, mid, late] = doc.planner.stages
    doc.passives.push(
      { id: shared, planner_stage_id: early.id, level_interval: early.level_interval, weapon_set: 1 },
      { id: shared, planner_stage_id: late.id, level_interval: late.level_interval, weapon_set: 2 },
      { id: 'dexterity46', planner_stage_id: early.id, level_interval: early.level_interval },
    )
    const earlySkill = addSkill(doc, early.id, gemA)!
    addSupport(doc, earlySkill, supportA)
    addSkill(doc, mid.id, gemB)
    doc.inventory_slots.push({ inventory_id: 'Weapon1', planner_stage_id: early.id, unique_name: '某武器' })
    return { doc, early, mid, late }
  }

  it('按阶段拆成 N 个文件，标题与文件名带阶段名和等级范围', () => {
    const { doc, early, mid, late } = buildDoc()
    const files = serializeStageBuilds(doc)
    expect(files).toHaveLength(3)
    expect(files.map((item) => item.stageId)).toEqual([early.id, mid.id, late.id])
    expect(files[0].fileName).toBe('测试BD - 开荒 Lv1-20.build')
    expect(files[1].fileName).toBe('测试BD - 过渡 Lv21-60.build')
    expect(files[2].fileName).toBe('测试BD - 终局成型 Lv61-100.build')
    expect(new Set(files.map((item) => item.fileName)).size).toBe(3)
  })

  it('每个文件只含该阶段记录，且记录清除等级限制（任意等级可见）', () => {
    const { doc, early } = buildDoc()
    const files = serializeStageBuilds(doc)
    type FileShape = {
      name: string
      passives?: Array<{ id: string; level_interval?: [number, number]; weapon_set?: number; planner_stage_id?: string }>
      skills?: Array<{
        id: string
        level_interval?: [number, number]
        support_skills?: Array<{ id: string; level_interval?: [number, number] }>
        planner_stage_id?: string
      }>
      inventory_slots?: Array<{
        inventory_id: string
        level_interval?: [number, number]
        planner_stage_id?: string
        unique_name?: string
      }>
      planner: { stages: Array<{ id: string; level_interval: [number, number] }> }
    }
    const earlyFile = files[0].file as unknown as FileShape
    expect(earlyFile.name).toContain('开荒')
    expect(earlyFile.name).toContain('Lv1-20')
    expect(earlyFile.planner.stages).toHaveLength(1)
    expect(earlyFile.planner.stages[0].id).toBe(early.id)
    expect(earlyFile.planner.stages[0].level_interval).toEqual([1, 20])
    expect((earlyFile.passives ?? []).map((p) => p.id).sort()).toEqual([shared, 'dexterity46'].sort())
    for (const passive of earlyFile.passives ?? []) {
      expect(passive).not.toHaveProperty('level_interval')
      expect(passive.planner_stage_id).toBe(early.id)
    }
    expect((earlyFile.skills ?? []).map((s) => s.id)).toEqual([gemA])
    expect(earlyFile.skills?.[0]).not.toHaveProperty('level_interval')
    expect(earlyFile.skills?.[0].support_skills?.[0].id).toBe(supportA)
    expect(earlyFile.skills?.[0].support_skills?.[0]).not.toHaveProperty('level_interval')
    expect(earlyFile.inventory_slots).toHaveLength(1)
    expect(earlyFile.inventory_slots?.[0]).toMatchObject({
      inventory_id: 'Weapon1',
      planner_stage_id: early.id,
      unique_name: '某武器',
    })
    expect(earlyFile.inventory_slots?.[0]).not.toHaveProperty('level_interval')

    const midFile = files[1].file as unknown as FileShape
    expect(midFile.name).toContain('过渡')
    expect(midFile.name).toContain('Lv21-60')
    expect((midFile.skills ?? []).map((s) => s.id)).toEqual([gemB])
    expect(midFile.skills?.[0]).not.toHaveProperty('level_interval')
    expect(midFile.passives ?? []).toEqual([])
    expect(midFile.inventory_slots ?? []).toEqual([])

    const lateFile = files[2].file as unknown as FileShape
    expect((lateFile.passives ?? []).map((p) => p.id)).toEqual([shared])
    expect(lateFile.passives?.[0]).not.toHaveProperty('level_interval')
    expect(lateFile.passives?.[0].weapon_set).toBe(2)
    expect(lateFile.skills ?? []).toEqual([])
  })

  it('跨阶段共用天赋不合并，各阶段文件保留武器组且不写等级区间', () => {
    const { doc } = buildDoc()
    const files = serializeStageBuilds(doc)
    type Passive = { id: string; level_interval?: [number, number]; weapon_set?: number; planner_shared_stages?: string[] }
    const early = (files[0].file as { passives: Passive[] }).passives.find((p) => p.id === shared)
    const late = (files[2].file as { passives: Passive[] }).passives.find((p) => p.id === shared)
    expect(early).not.toHaveProperty('level_interval')
    expect(early?.weapon_set).toBe(1)
    expect(late).not.toHaveProperty('level_interval')
    expect(late?.weapon_set).toBe(2)
    expect(early?.planner_shared_stages).toBeUndefined()
    expect(late?.planner_shared_stages).toBeUndefined()
  })

  it('每个阶段文件可单独重新打开，阶段归属与记录完整', () => {
    const { doc, early, late } = buildDoc()
    const files = serializeStageBuilds(doc)
    const restoredEarly = normalizeDocument(JSON.parse(JSON.stringify(files[0].file)) as unknown)
    expect(restoredEarly.planner.stages).toHaveLength(1)
    expect(restoredEarly.planner.stages[0].level_interval).toEqual([1, 20])
    const stageId = restoredEarly.planner.stages[0].id
    expect(stageId).toBe(early.id)
    expect(stageEntries(restoredEarly, stageId)?.passives.map((p) => p.id).sort()).toEqual([shared, 'dexterity46'].sort())
    expect(stageEntries(restoredEarly, stageId)?.skills[0].skill.id).toBe(gemA)
    expect(stageEntries(restoredEarly, stageId)?.slots).toHaveLength(1)

    const restoredLate = normalizeDocument(JSON.parse(JSON.stringify(files[2].file)) as unknown)
    const lateStageId = restoredLate.planner.stages[0].id
    expect(lateStageId).toBe(late.id)
    expect(restoredLate.passives).toHaveLength(1)
    expect(restoredLate.passives[0]).toMatchObject({ id: shared, weapon_set: 2 })
    expect(restoredLate.passives[0]).not.toHaveProperty('level_interval')
  })

  it('长标题不会截掉文件名里的等级范围，同名阶段自动编号避免覆盖', () => {
    const doc = createDefaultDocument()
    doc.name = '一个非常非常长的BD标题用来测试文件名长度限制是否会把等级范围截掉导致分不清阶段'
    doc.planner.stages[1].name = doc.planner.stages[0].name
    doc.planner.stages[1].level_interval = [...doc.planner.stages[0].level_interval] as [number, number]
    const files = serializeStageBuilds(doc)
    expect(files[0].fileName).toContain('Lv1-20')
    expect(files[1].fileName).toContain('Lv1-20')
    expect(files[0].fileName).not.toBe(files[1].fileName)
    expect(files.every((item) => item.fileName.endsWith('.build'))).toBe(true)
    expect(files.every((item) => item.fileName.length <= 80)).toBe(true)
  })

  it('升华技能派生的技能组同样不写等级区间', () => {
    const doc = createDefaultDocument()
    const stage = doc.planner.stages[0]
    const ascendancy = 'Metadata/Items/Gem/SkillGemAscendancyUnboundAvatar'
    const skillId = addSkill(doc, stage.id, ascendancy)!
    addSupport(doc, skillId, gemA)
    const files = serializeStageBuilds(doc)
    type SkillFile = { skills: Array<{ id: string; level_interval?: [number, number]; planner_linked_from?: string }> }
    const skills = (files[0].file as unknown as SkillFile).skills
    expect(skills).toHaveLength(2)
    expect(skills[1]).toMatchObject({ id: gemA, planner_linked_from: ascendancy })
    expect(skills[1]).not.toHaveProperty('level_interval')
  })
})

describe('辅助宝石槽位替换', () => {
  it('按槽位换宝石时保留顺序，并清掉旧宝石的等级', () => {
    const doc = createDefaultDocument()
    const stageId = doc.planner.stages[0].id
    const skillId = addSkill(doc, stageId, 'Metadata/Items/Gems/SkillGemEarthquake')
    expect(skillId).toBeTruthy()
    if (!skillId) return
    addSupport(doc, skillId, 'Metadata/Items/Gems/SupportGemFastForward')
    addSupport(doc, skillId, 'Metadata/Items/Gems/SupportGemDeadlyCurrent')
    patchSupport(doc, skillId, 0, { gem_level: 12 })

    patchSupport(doc, skillId, 0, { id: 'Metadata/Items/Gems/SupportGemMartialTempo' })

    const supports = stageEntries(doc, stageId)?.skills[0].skill.support_skills ?? []
    expect(supports.map((row) => row.id)).toEqual([
      'Metadata/Items/Gems/SupportGemMartialTempo',
      'Metadata/Items/Gems/SupportGemDeadlyCurrent',
    ])
    expect(supports[0].gem_level).toBeUndefined()
  })

  it('辅助宝石只在自己之间换序，跟随宝石的 gem_level 一起移动', () => {
    const doc = createDefaultDocument()
    const stageId = doc.planner.stages[0].id
    const skillId = addSkill(doc, stageId, 'Metadata/Items/Gems/SkillGemEarthquake')!
    addSupport(doc, skillId, 'Metadata/Items/Gems/SupportGemFastForward')
    addSupport(doc, skillId, 'Metadata/Items/Gems/SupportGemDeadlyCurrent')
    addSupport(doc, skillId, 'Metadata/Items/Gems/SupportGemMartialTempo')
    patchSupport(doc, skillId, 0, { gem_level: 12 })

    moveSupport(doc, skillId, 0, 2)
    const supports = stageEntries(doc, stageId)?.skills[0].skill.support_skills ?? []
    expect(supports.map((row) => row.id)).toEqual([
      'Metadata/Items/Gems/SupportGemDeadlyCurrent',
      'Metadata/Items/Gems/SupportGemMartialTempo',
      'Metadata/Items/Gems/SupportGemFastForward',
    ])
    expect(supports[2].gem_level).toBe(12)

    moveSupport(doc, skillId, 2, 3)
    expect(stageEntries(doc, stageId)?.skills[0].skill.support_skills?.[2].id).toBe('Metadata/Items/Gems/SupportGemFastForward')
  })

  it('空 id 不会清掉槽位', () => {
    const doc = createDefaultDocument()
    const stageId = doc.planner.stages[0].id
    const skillId = addSkill(doc, stageId, 'Metadata/Items/Gems/SkillGemEarthquake')
    expect(skillId).toBeTruthy()
    if (!skillId) return
    addSupport(doc, skillId, 'Metadata/Items/Gems/SupportGemFastForward')
    patchSupport(doc, skillId, 0, { id: '' })
    expect(stageEntries(doc, stageId)?.skills[0].skill.support_skills?.[0].id).toBe('Metadata/Items/Gems/SupportGemFastForward')
  })
})

describe('升华技能串联主动石导出', () => {
  const ascendancy = 'Metadata/Items/Gem/SkillGemAscendancyUnboundAvatar'
  const activeA = 'Metadata/Items/Gems/SkillGemSpark'
  const activeB = 'Metadata/Items/Gems/SkillGemFireball'
  const supportA = 'Metadata/Items/Gems/SupportGemFastForward'
  const supportB = 'Metadata/Items/Gems/SupportGemDeadlyCurrent'

  function docWithLinkedActives() {
    const doc = createDefaultDocument()
    const stageId = doc.planner.stages[0].id
    const skillId = addSkill(doc, stageId, ascendancy)!
    addSupport(doc, skillId, activeA)
    addSupport(doc, skillId, supportA)
    addSupport(doc, skillId, activeB)
    addSupport(doc, skillId, supportB)
    patchSupport(doc, skillId, 0, { gem_level: 12 })
    return doc
  }

  it('每个主动石派生一条独立技能组，带上全部辅助石和来源标记', () => {
    const file = serializeBuild(docWithLinkedActives()) as { skills: Array<Record<string, unknown>> }
    // 原技能组原样保留，另加两条派生技能组
    expect(file.skills).toHaveLength(3)
    expect(file.skills[0].id).toBe(ascendancy)
    expect((file.skills[0].support_skills as Array<{ id: string }>).map((row) => row.id)).toEqual([
      activeA, supportA, activeB, supportB,
    ])

    const derivedA = file.skills[1]
    expect(derivedA.id).toBe(activeA)
    expect(derivedA.gem_level).toBe(12)
    expect(derivedA.planner_linked_from).toBe(ascendancy)
    expect((derivedA.support_skills as Array<{ id: string }>).map((row) => row.id)).toEqual([supportA, supportB])

    const derivedB = file.skills[2]
    expect(derivedB.id).toBe(activeB)
    expect(derivedB.planner_linked_from).toBe(ascendancy)
    expect((derivedB.support_skills as Array<{ id: string }>).map((row) => row.id)).toEqual([supportA, supportB])
  })

  it('普通技能只有辅助石时不派生技能组', () => {
    const doc = createDefaultDocument()
    const stageId = doc.planner.stages[0].id
    const skillId = addSkill(doc, stageId, 'Metadata/Items/Gems/SkillGemEarthquake')!
    addSupport(doc, skillId, supportA)
    const file = serializeBuild(doc) as { skills: Array<Record<string, unknown>> }
    expect(file.skills).toHaveLength(1)
    expect(file.skills[0].planner_linked_from).toBeUndefined()
  })

  it('导入时丢弃派生技能组，原技能组的串联关系完整保留', () => {
    const file = serializeBuild(docWithLinkedActives())
    const again = normalizeDocument(JSON.parse(JSON.stringify(file)) as unknown)
    expect(again.skills).toHaveLength(1)
    expect(again.skills[0].id).toBe(ascendancy)
    expect(again.skills[0].support_skills?.map((row) => row.id)).toEqual([
      activeA, supportA, activeB, supportB,
    ])
    expect(again.skills[0].planner_linked_from).toBeUndefined()
  })

  it('派生技能组的辅助石带 gem_level 一起写出', () => {
    const doc = docWithLinkedActives()
    patchSupport(doc, '0', 1, { gem_level: 9 })
    const file = serializeBuild(doc) as { skills: Array<Record<string, unknown>> }
    const derived = file.skills[1].support_skills as Array<Record<string, unknown>>
    expect(derived[0].gem_level).toBe(9)
  })
})

describe('天赋标签贴排序', () => {
  function withStickers() {
    const doc = createDefaultDocument()
    const stageId = doc.planner.stages[0].id
    const ids: string[] = ['A', 'B', 'C'].map((passive) => addSticker(doc, stageId, passive) ?? '')
    return { doc, stageId, ids }
  }

  it('新建贴纸追加到末尾，文本默认留空', () => {
    const { doc, stageId } = withStickers()
    const stickers = doc.planner.stages[0].stickers ?? []
    expect(stickers.map((sticker) => sticker.passive_id)).toEqual(['A', 'B', 'C'])
    expect(stickers.every((sticker) => sticker.text === '')).toBe(true)
    const added = addSticker(doc, stageId, 'D')
    expect(added).toBeTruthy()
    expect(doc.planner.stages[0].stickers?.map((sticker) => sticker.passive_id)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('前后拖动只改顺序，不动其它字段', () => {
    const { doc, stageId, ids } = withStickers()
    reorderStickers(doc, stageId, 0, 2)
    const stickers = doc.planner.stages[0].stickers ?? []
    expect(stickers.map((sticker) => sticker.passive_id)).toEqual(['B', 'C', 'A'])
    expect(stickers.map((sticker) => sticker.id)).toEqual([ids[1], ids[2], ids[0]])
  })

  it('越界或原地拖动不动数组', () => {
    const { doc, stageId } = withStickers()
    reorderStickers(doc, stageId, 1, 1)
    reorderStickers(doc, stageId, 5, 0)
    reorderStickers(doc, stageId, 0, 9)
    expect(doc.planner.stages[0].stickers?.map((sticker) => sticker.passive_id)).toEqual(['A', 'B', 'C'])
  })

  it('删除后剩余贴纸按新位置编号', () => {
    const { doc, stageId, ids } = withStickers()
    removeSticker(doc, stageId, ids[0])
    const stickers = doc.planner.stages[0].stickers ?? []
    expect(stickers.map((sticker) => sticker.passive_id)).toEqual(['B', 'C'])
  })
})

describe('天赋选择备注', () => {
  const id = 'QuestFlagRewardPassiveCroneDropUsed'

  function docWithNote() {
    const doc = createDefaultDocument()
    const [early, late] = doc.planner.stages
    doc.passives.push(
      {
        id,
        planner_stage_id: early.id,
        level_interval: [...early.level_interval] as [number, number],
      },
      {
        id,
        planner_stage_id: late.id,
        level_interval: [...late.level_interval] as [number, number],
      },
    )
    return { doc, early, late }
  }

  it('写入备注后各阶段都看得到，导出再打开仍保留', () => {
    const { doc } = docWithNote()
    patchPassiveNote(doc, id, '  剧情选了冰冷抗性  ')
    expect(doc.passives.every((row) => row.additional_text === '剧情选了冰冷抗性')).toBe(true)

    const file = serializeBuild(doc) as { passives: Array<Record<string, unknown>> }
    expect(file.passives[0].additional_text).toBe('剧情选了冰冷抗性')
    const restored = normalizeDocument(serializeBuild(doc))
    expect(restored.passives.every((row) => row.additional_text === '剧情选了冰冷抗性')).toBe(true)
  })

  it('清空备注会删除字段，不留空字符串', () => {
    const { doc } = docWithNote()
    patchPassiveNote(doc, id, '先写上')
    patchPassiveNote(doc, id, '   ')
    expect(doc.passives.every((row) => row.additional_text === undefined)).toBe(true)
    const file = serializeBuild(doc) as { passives: Array<Record<string, unknown>> }
    expect(file.passives[0].additional_text).toBeUndefined()
  })

  it('不存在的编号不改动任何记录', () => {
    const { doc } = docWithNote()
    patchPassiveNote(doc, 'not-a-node', 'x')
    expect(doc.passives.every((row) => row.additional_text === undefined)).toBe(true)
  })
})

describe('planner_variant', () => {
  it('读写战争之课的战团选择，并在跨阶段合并后按阶段还原', () => {
    const doc = createDefaultDocument()
    const [early, late] = doc.planner.stages
    doc.passives.push({
      id: 'AscendancyDuelist1StyleSelection2',
      planner_stage_id: early.id,
      level_interval: early.level_interval,
      planner_variant: 19007,
    })
    doc.passives.push({
      id: 'AscendancyDuelist1StyleSelection2',
      planner_stage_id: late.id,
      level_interval: late.level_interval,
      planner_variant: 19993,
    })
    const file = serializeBuild(doc) as { passives: Array<Record<string, unknown>> }
    expect(file.passives).toHaveLength(1)
    expect(file.passives[0].planner_shared_variants).toEqual({ [early.id]: 19007, [late.id]: 19993 })
    const restored = normalizeDocument(serializeBuild(doc))
    expect(restored.passives.map((row) => row.planner_variant)).toEqual([19007, 19993])
  })
})
