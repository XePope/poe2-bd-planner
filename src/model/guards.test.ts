import { describe, expect, it } from 'vitest'
import { createDefaultDocument, type BuildDocument } from './document'
import {
  ok,
  fail,
  requireConfirm,
  requireGemLevel,
  requireInterval,
  requireLastStage,
  requireSkill,
  requireSlot,
  requireStage,
  requireSupportRoom,
  supportGemRole,
} from './guards'

function doc(): BuildDocument {
  return createDefaultDocument()
}

describe('guards', () => {
  it('ok/fail 保留错误码与可选字段', () => {
    expect(ok(1)).toEqual({ ok: true, data: 1 })
    const result = fail('INVALID_ARG', 'bad', 'field', 'hint')
    expect(result).toEqual({
      ok: false,
      error: { code: 'INVALID_ARG', message: 'bad', field: 'field', hint: 'hint' },
    })
  })

  it('requireStage 拒绝不存在的阶段', () => {
    const value = doc()
    const validId = value.planner.stages[0].id
    expect(requireStage(value, validId).ok).toBe(true)
    expect(requireStage(value, 'nope')).toMatchObject({
      ok: false,
      error: { code: 'STAGE_NOT_FOUND', field: 'stage_id' },
    })
  })

  it('requireLastStage 只允许删除多余阶段', () => {
    const value = doc()
    value.planner.stages = [value.planner.stages[0]]
    const first = value.planner.stages[0].id
    expect(requireLastStage(value, first)).toMatchObject({
      ok: false,
      error: { code: 'LAST_STAGE' },
    })
    value.planner.stages.push({ id: 'more', name: 'more', notes: '', level_interval: [61, 100] })
    expect(requireLastStage(value, first).ok).toBe(true)
  })

  it('requireSkill 用下标定位并拒绝越界', () => {
    const value = doc()
    value.skills.push({ id: 'a' })
    expect(requireSkill(value, '0').ok).toBe(true)
    expect(requireSkill(value, '1')).toMatchObject({
      ok: false,
      error: { code: 'SKILL_NOT_FOUND' },
    })
  })

  it('requireSupportRoom 遵守五颗上限', () => {
    const skill = { id: 'a', support_skills: Array.from({ length: 5 }, (_, i) => ({ id: `s${i}` })) }
    expect(requireSupportRoom(skill)).toMatchObject({
      ok: false,
      error: { code: 'SUPPORT_LIMIT' },
    })
  })

  it('requireSlot 拒绝不写入文件的槽位与不存在槽位', () => {
    const value = doc()
    expect(requireSlot(value, 'flask2')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARG' },
    })
    expect(requireSlot(value, 'nope')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARG' },
    })
    expect(requireSlot(value, 'weapon1').ok).toBe(true)
  })

  it('requireInterval 限制 1-100 并自动排序', () => {
    expect(requireInterval(60, 20)).toEqual({ ok: true, data: [20, 60] })
    expect(requireInterval(0, 10)).toMatchObject({ ok: false, error: { code: 'INVALID_ARG' } })
    expect(requireInterval('x', 10)).toMatchObject({ ok: false, error: { code: 'INVALID_ARG' } })
  })

  it('requireGemLevel 限制 1-20', () => {
    expect(requireGemLevel(20)).toEqual({ ok: true, data: 20 })
    expect(requireGemLevel(21)).toMatchObject({ ok: false, error: { code: 'INVALID_ARG' } })
    expect(requireGemLevel(1.5)).toMatchObject({ ok: false, error: { code: 'INVALID_ARG' } })
  })

  it('supportGemRole 让升华主技能的后继槽位接受技能石', () => {
    const value = doc()
    value.skills = [{ id: 'Metadata/Items/Gem/SkillGemAscendancyTest' }]
    expect(supportGemRole(value.skills[0])).toBe('any')
    value.skills[0].id = 'Metadata/Items/Gem/Fireball'
    expect(supportGemRole(value.skills[0])).toBe('support')
  })

  it('requireConfirm 要求显式 true', () => {
    expect(requireConfirm(true, 'build.new').ok).toBe(true)
    expect(requireConfirm(undefined, 'build.new')).toMatchObject({
      ok: false,
      error: { code: 'CONFIRM_REQUIRED' },
    })
  })
})
