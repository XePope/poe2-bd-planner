export interface PassiveIdIndex {
  bySkill: Record<number, string>
  byPassiveId: Record<string, number>
}

export const EMPTY_PASSIVE_IDS: PassiveIdIndex = { bySkill: {}, byPassiveId: {} }

/** GGG 天赋树导出里，数字 skill 和 Build Planner 用的 PassiveSkills id（如 strength89）成对出现。 */
export function indexPassiveIds(raw: unknown): PassiveIdIndex {
  const bySkill: Record<number, string> = {}
  const byPassiveId: Record<string, number> = {}
  const nodes = raw && typeof raw === 'object'
    ? (raw as { nodes?: unknown }).nodes
    : null
  if (!nodes || typeof nodes !== 'object') {
    return { bySkill, byPassiveId }
  }
  for (const node of Object.values(nodes as Record<string, unknown>)) {
    if (!node || typeof node !== 'object') {
      continue
    }
    const row = node as { id?: unknown; skill?: unknown }
    const skill = typeof row.skill === 'number' ? row.skill : Number(row.skill)
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    if (!id || !Number.isFinite(skill)) {
      continue
    }
    bySkill[skill] = id
    byPassiveId[id] = skill
  }
  return { bySkill, byPassiveId }
}
