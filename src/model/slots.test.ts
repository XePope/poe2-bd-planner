import { describe, expect, it } from 'vitest'
import cache from '../generated/game-cache.json'
import { EQUIPMENT_SLOTS, THIRD_SET_WHEN } from './slots'

function expectUnlock(className: string, ascendancy: string, label: string) {
  const klass = cache.tree.classes.find((item) => item.name === className)
  expect(klass, `${label}：职业 ${className} 不存在于 game-cache`).toBeDefined()
  expect(
    klass!.ascendancies.some((item) => item.internalId === ascendancy),
    `${label}：升华 ${ascendancy} 不存在于 ${className} 的升华列表`,
  ).toBe(true)
}

describe('装备槽解锁条件与 game-cache 对齐', () => {
  it('THIRD_SET_WHEN 与各槽位 when 的职业/升华 ID 都真实存在', () => {
    expectUnlock(THIRD_SET_WHEN.className, THIRD_SET_WHEN.ascendancy, 'THIRD_SET_WHEN')
    for (const slot of EQUIPMENT_SLOTS) {
      if (slot.when) expectUnlock(slot.when.className, slot.when.ascendancy, `槽 ${slot.id}`)
    }
  })
})
