import type { TreeData } from '@poe2-toolkit/tree-core'
import { gemTitle, type Catalog, type CatalogGem, type CatalogLanguage } from './catalog'
import { matchesQuery } from './gemCutting'
import type { PassiveIdIndex } from './passiveIds'
import type { TreeLocale } from './locale'

export const DEFAULT_LIMIT = 50
export const MAX_LIMIT = 1000

export interface Page<T> {
  items: T[]
  total: number
  truncated: boolean
}

/** limit: 0 表示全量；否则限制在 1..MAX_LIMIT，缺省 DEFAULT_LIMIT。 */
export function paginate<T>(items: T[], limit: unknown): Page<T> {
  const raw = limit === undefined || limit === null ? DEFAULT_LIMIT : Number(limit)
  if (!Number.isFinite(raw) || raw < 0) {
    return { items: items.slice(0, DEFAULT_LIMIT), total: items.length, truncated: items.length > DEFAULT_LIMIT }
  }
  if (raw === 0 || raw >= MAX_LIMIT) {
    return { items, total: items.length, truncated: false }
  }
  const size = Math.max(1, Math.floor(raw))
  return { items: items.slice(0, size), total: items.length, truncated: items.length > size }
}

export interface GemQuery {
  query?: string
  kind?: 'active' | 'support' | 'spirit' | 'any'
  color?: 'r' | 'g' | 'b' | 'w'
  category?: string
  ids?: string[]
  limit?: unknown
}

export interface GemView {
  id: string
  name: string
  nameHant: string | null
  hantFallback: boolean
  tags: string[]
  tagsHant: string[]
  hantTagsFallback: boolean
  kind: string
  color: string
  requiredLevel: number
  tier: number
  categories: string[]
}

/** 繁简双语输出。nameHant 缺失时保留 null 并标记回退，不让 agent 误以为存在独立繁体名。 */
export function gemView(gem: CatalogGem): GemView {
  return {
    id: gem.id,
    name: gem.name,
    nameHant: gem.nameHant ?? null,
    hantFallback: !gem.nameHant,
    tags: gem.tags,
    tagsHant: gem.tagsHant ?? gem.tags,
    hantTagsFallback: !gem.tagsHant?.length,
    kind: gem.kind,
    color: gem.color,
    requiredLevel: gem.requiredLevel,
    tier: gem.tier ?? 0,
    categories: gem.categories ?? [],
  }
}

export function queryGems(catalog: Catalog, options: GemQuery): Page<GemView> {
  const language: CatalogLanguage = 'zh-Hans'
  const query = (options.query ?? '').trim().toLowerCase()
  let picked = catalog.gems

  if (options.ids?.length) {
    const wanted = new Set(options.ids)
    picked = picked.filter((gem) => wanted.has(gem.id))
  }
  if (options.kind && options.kind !== 'any') {
    picked = picked.filter((gem) => gem.kind === options.kind)
  }
  if (options.color) {
    picked = picked.filter((gem) => gem.color === options.color)
  }
  const category = options.category
  if (category) {
    picked = picked.filter((gem) => gem.categories?.includes(category) ?? false)
  }
  if (query) {
    picked = picked.filter((gem) => matchesQuery(gem, query, language))
  }
  picked = [...picked].sort((a, b) => gemTitle(a, language).localeCompare(gemTitle(b, language), 'zh'))
  const page = paginate(picked, options.limit)
  return { ...page, items: page.items.map(gemView) }
}

export interface NodeView {
  passive_id: string
  skill: number
  name: string
  nameHant: string | null
  hantFallback: boolean
  stats: string[]
  statsHant: string[]
  ascendancy: string | null
  x: number
  y: number
}

function translate(value: string, dict: TreeLocale | null): string | null {
  return dict?.names[value] ?? null
}

function translateStat(value: string, dict: TreeLocale | null): string | null {
  return dict?.stats[value] ?? dict?.stats[value.replace(/\[[^\]]+\]/g, '')] ?? null
}

export interface NodeQuery {
  query?: string
  class?: string
  ascendancy?: string
  ids?: string[]
  limit?: unknown
}

export function queryNodes(
  tree: TreeData | null,
  passiveIds: PassiveIdIndex,
  locales: Record<string, TreeLocale>,
  options: NodeQuery,
): Page<NodeView> {
  if (!tree) {
    return { items: [], total: 0, truncated: false }
  }
  const primary = locales['zh-Hans'] ?? locales['zh-Hant'] ?? null
  const hant = locales['zh-Hant'] ?? null
  const query = (options.query ?? '').trim().toLowerCase()
  const wanted = options.ids?.length ? new Set(options.ids) : null
  const rows: NodeView[] = []

  for (const [key, node] of Object.entries(tree.nodes)) {
    const skill = node.skill ?? Number(key)
    const passive_id = passiveIds.bySkill[skill] ?? passiveIds.bySkill[Number(key)]
    if (!passive_id) continue
    if (wanted && !wanted.has(passive_id)) continue
    if (options.ascendancy && node.ascendancyName !== options.ascendancy) continue
    if (options.class && node.ascendancyName) continue
    const nameHant = translate(node.name, hant)
    const stats = node.stats ?? []
    const statsHant = stats.map((line) => translateStat(line, hant) ?? line)
    rows.push({
      passive_id,
      skill,
      name: translate(node.name, primary) ?? node.name,
      nameHant,
      hantFallback: nameHant === null,
      stats: stats.map((line) => translateStat(line, primary) ?? line),
      statsHant,
      ascendancy: node.ascendancyName ?? null,
      x: node.x ?? 0,
      y: node.y ?? 0,
    })
  }

  let picked = rows
  if (query) {
    picked = rows.filter((row) =>
      row.passive_id.toLowerCase().includes(query)
      || row.name.toLowerCase().includes(query)
      || (row.nameHant ?? '').toLowerCase().includes(query)
      || row.stats.some((line) => line.toLowerCase().includes(query)),
    )
  }
  picked.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  return paginate(picked, options.limit)
}

export interface ClassView {
  name: string
  id: number
  nameHant: string | null
  hantFallback: boolean
  ascendancies: Array<{ id: string; internalId: string; nameHant: string | null; hantFallback: boolean }>
}

export function queryClasses(
  tree: TreeData | null,
  locales: Record<string, TreeLocale>,
): ClassView[] {
  if (!tree) return []
  const hant = locales['zh-Hant'] ?? null
  return tree.classes.map((klass) => ({
    name: klass.name,
    id: klass.id,
    nameHant: translate(klass.name, hant),
    hantFallback: translate(klass.name, hant) === null,
    ascendancies: klass.ascendancies.map((asc) => ({
      id: asc.id,
      internalId: asc.internalId,
      nameHant: translate(asc.name, hant),
      hantFallback: translate(asc.name, hant) === null,
    })),
  }))
}
