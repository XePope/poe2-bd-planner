import { categoryTitle, gemTagList, gemTitle, type CatalogGem, type CatalogLanguage, type GemCategory } from './catalog'

/** any 用于升华主技能的后继槽位：主技能石和辅助技能石都能放。 */
export type GemCutKind = 'main' | 'support' | 'any'

/** 游戏宝石切割左侧列表的顺序。Id 是 SkillCraftingData.Id。 */
const CATEGORY_ORDER = ['Monk', 'Assassin', 'Sorceress', 'Witch', 'Druid', 'Templar', 'Brute', 'Marauder', 'Mercenary', 'Gladiator', 'Huntress', 'Ranger']

/** 当前职业打开切割界面时先落到的分类。战士没有单独的一类。 */
const CLASS_CATEGORY: Record<string, string> = {
  Witch: 'Witch',
  Ranger: 'Ranger',
  Sorceress: 'Sorceress',
  Huntress: 'Huntress',
  Mercenary: 'Mercenary',
  Monk: 'Monk',
  Druid: 'Druid',
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI']

export interface GemCutGroup {
  tier: number
  label: string
  gems: CatalogGem[]
}

export function orderedCategories(categories: GemCategory[]): GemCategory[] {
  const rank = new Map(CATEGORY_ORDER.map((id, index) => [id, index]))
  return [...categories].sort((left, right) => (rank.get(left.id) ?? 99) - (rank.get(right.id) ?? 99))
}

export function defaultGemCategory(className: string, categories: GemCategory[]): string {
  const id = CLASS_CATEGORY[className]
  if (id && categories.some((category) => category.id === id)) {
    return id
  }
  return 'all'
}

export function gemTierLabel(tier: number): string {
  return ROMAN[tier] ?? String(tier)
}

/** 宝石模糊匹配。UI 选择与 MCP catalog 查询共用，避免两边搜出不同结果。 */
export function matchesQuery(gem: CatalogGem, query: string, language: CatalogLanguage): boolean {
  if (!query) {
    return true
  }
  const title = gemTitle(gem, language).toLowerCase()
  const tags = gemTagList(gem, language)
  return title.includes(query)
    || gem.name.toLowerCase().includes(query)
    || (gem.nameHant ?? '').toLowerCase().includes(query)
    || tags.some((tag) => tag.toLowerCase().includes(query))
}

export function cutGroups(
  gems: CatalogGem[],
  options: {
    kind: GemCutKind
    category: string
    equipped: ReadonlySet<string>
    query: string
    language: CatalogLanguage
  },
): GemCutGroup[] {
  const query = options.query.trim().toLowerCase()
  const picked = gems.filter((gem) => {
    const kindOk = options.kind === 'any' ? true : options.kind === 'support' ? gem.kind === 'support' : gem.kind !== 'support'
    if (!kindOk || !matchesQuery(gem, query, options.language)) {
      return false
    }
    if (options.category === 'all') {
      return true
    }
    if (options.category === 'equipped') {
      return options.equipped.has(gem.id)
    }
    return gem.categories?.includes(options.category) ?? false
  })
  const buckets = new Map<number, CatalogGem[]>()
  for (const gem of picked) {
    const tier = gem.tier && gem.tier > 0 ? gem.tier : 0
    const list = buckets.get(tier) ?? []
    list.push(gem)
    buckets.set(tier, list)
  }
  return [...buckets.keys()]
    .sort((left, right) => (left === 0 ? 1 : right === 0 ? -1 : left - right))
    .map((tier) => ({
      tier,
      label: tier === 0 ? '其他' : gemTierLabel(tier),
      gems: (buckets.get(tier) ?? []).sort((left, right) => gemTitle(left, options.language).localeCompare(gemTitle(right, options.language), 'zh')),
    }))
}

export function categoryLabel(category: GemCategory, language: CatalogLanguage): string {
  return categoryTitle(category, language)
}
