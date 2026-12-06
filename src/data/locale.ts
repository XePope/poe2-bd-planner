import { classOverrideNode, type TreeData, type TreeNode } from '@poe2-toolkit/tree-core'

export interface TreeLocale {
  language: string
  names: Record<string, string>
  stats: Record<string, string>
}

/** 天赋树规范化时会把 `[Shock]`、`[HitDamage|Hits]` 收成玩家看到的字。译文表的键还留着标记，这里收成同一套字再查。 */
export function cleanStatText(line: string): string {
  return line.replace(/\[(?:[^|\]]*\|)?([^\]]+)\]/g, '$1')
}

function indexStats(stats: Record<string, string>): Record<string, string> {
  const indexed: Record<string, string> = {}
  for (const [key, value] of Object.entries(stats)) {
    const shown = cleanStatText(value)
    const cleaned = cleanStatText(key)
    if (!indexed[cleaned]) {
      indexed[cleaned] = shown
    }
    if (cleaned !== key && !indexed[key]) {
      indexed[key] = shown
    }
  }
  return indexed
}

export function asTreeLocale(value: unknown): TreeLocale | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const record = value as { language?: unknown; names?: unknown; stats?: unknown }
  if (!record.names || typeof record.names !== 'object') {
    return null
  }
  const stats = record.stats && typeof record.stats === 'object'
    ? indexStats(record.stats as Record<string, string>)
    : {}
  return {
    language: typeof record.language === 'string' ? record.language : 'zh-CN',
    names: record.names as Record<string, string>,
    stats,
  }
}

export function applyLocale(node: TreeNode, locale: TreeLocale | null): TreeNode {
  if (!locale) {
    return node
  }
  const name = locale.names[node.name] ?? node.name
  let changed = name !== node.name
  const stats = node.stats.map((line) => {
    const next = locale.stats[line]
    if (!next || next === line) {
      return line
    }
    changed = true
    return next
  })
  if (!changed) {
    return node
  }
  return { ...node, name, stats }
}

export function nodeHaystack(
  data: TreeData,
  classId: number | null | undefined,
  ascendancy: string,
  node: TreeNode,
  locale: TreeLocale | null,
): string {
  const shown = classId != null
    ? classOverrideNode(data, classId, node, ascendancy || null)
    : node
  const chinese = locale?.names[shown.name] ?? ''
  return `${shown.name}\n${chinese}`
}

/** Class-specific name and stats, then Chinese where a translation exists. */
export function presentNode(
  data: TreeData,
  classId: number | null | undefined,
  ascendancy: string,
  node: TreeNode,
  locale: TreeLocale | null,
): TreeNode {
  const shown = classId != null
    ? classOverrideNode(data, classId, node, ascendancy || null)
    : node
  return applyLocale(shown, locale)
}
