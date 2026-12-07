export type GemKind = 'active' | 'support' | 'spirit'
export type GemColor = 'r' | 'g' | 'b' | 'w'

export type CatalogLanguage = 'zh-Hans' | 'zh-Hant'
export type CatalogSection = 'gems'

export interface CatalogGem {
  id: string
  name: string
  nameHant?: string
  kind: GemKind
  tags: string[]
  tagsHant?: string[]
  color: GemColor
  requiredLevel: number
  /** 官方美术路径，由 localIconUrl 映射到 GGPK 提取的本地 PNG。 */
  icon?: string
  /** SkillCraftingData 的 id，一颗宝石可以出现在多个切割分类里。 */
  categories?: string[]
  /** 切割等阶，对应游戏里的 I、III、V。0 或省略表示不进等阶分组。 */
  tier?: number
}

export interface GemCategory {
  id: string
  name: string
  nameHant?: string
}

export function gemTitle(gem: CatalogGem, language: CatalogLanguage): string {
  return language === 'zh-Hant' && gem.nameHant ? gem.nameHant : gem.name
}

export function gemTagList(gem: CatalogGem, language: CatalogLanguage): string[] {
  return language === 'zh-Hant' && gem.tagsHant?.length ? gem.tagsHant : gem.tags
}

/** 升华宝石来自 SkillGemAscendancy 系列，可命令触发其他技能，后继槽位因此也能放主技能石。 */
export function isAscendancyGem(id: string): boolean {
  return /SkillGemAscendancy/.test(id)
}

export function categoryTitle(category: GemCategory, language: CatalogLanguage): string {
  return language === 'zh-Hant' && category.nameHant ? category.nameHant : category.name
}

export interface Catalog {
  source: 'seed' | 'extract'
  seedSections: CatalogSection[]
  gems: CatalogGem[]
  gemCategories: GemCategory[]
}

export interface DataManifest {
  treeVersion: string
  treeTag: string
  treeSource: string
  patch: string | null
  extractedAt: string | null
}

function gem(
  id: string,
  name: string,
  kind: GemKind,
  color: GemColor,
  tags: string[],
  requiredLevel = 1,
): CatalogGem {
  return { id, name, kind, color, tags, requiredLevel }
}

export const SEED_CATALOG: Catalog = {
  source: 'seed',
  seedSections: ['gems'],
  gemCategories: [],
  gems: [
    gem('spark', '电球', 'active', 'b', ['法术', '闪电', '投射物']),
    gem('arc', '电弧', 'active', 'b', ['法术', '闪电']),
    gem('fireball', '火球', 'active', 'r', ['法术', '火焰', '投射物']),
    gem('frost-bolt', '冰霜弹', 'active', 'b', ['法术', '冰冷', '投射物']),
    gem('rolling-magma', '翻滚熔岩', 'active', 'r', ['法术', '火焰', '投射物']),
    gem('contagion', '传染', 'active', 'g', ['法术', '混沌']),
    gem('essence-drain', '精髓吸取', 'active', 'g', ['法术', '混沌']),
    gem('lightning-arrow', '闪电箭', 'active', 'g', ['攻击', '闪电', '投射物']),
    gem('falling-thunder', '崩雷', 'active', 'g', ['攻击', '闪电']),
    gem('ice-strike', '冰击', 'active', 'g', ['攻击', '冰冷', '近战']),
    gem('boneshatter', '碎骨', 'active', 'g', ['攻击', '近战', '物理']),
    gem('earthquake', '地震', 'active', 'g', ['攻击', '近战', '猛击']),
    gem('added-lightning', '附加闪电伤害', 'support', 'b', ['闪电']),
    gem('added-fire', '附加火焰伤害', 'support', 'r', ['火焰']),
    gem('added-cold', '附加冰冷伤害', 'support', 'b', ['冰冷']),
    gem('elemental-focus', '元素集中', 'support', 'b', ['元素']),
    gem('controlled-destruction', '控制度毁灭', 'support', 'b', ['法术']),
    gem('concentrated-effect', '集中效应', 'support', 'b', ['范围']),
    gem('martial-tempo', '武技节拍', 'support', 'g', ['攻击']),
    gem('brutality', '残暴', 'support', 'r', ['物理']),
    gem('inspiration', '激励', 'support', 'b', ['法术']),
    gem('herald-of-thunder', '雷霆之捷', 'spirit', 'b', ['捷', '闪电']),
    gem('herald-of-ash', '灰烬之捷', 'spirit', 'r', ['捷', '火焰']),
    gem('herald-of-ice', '寒冰之捷', 'spirit', 'b', ['捷', '冰冷']),
    gem('clarity', '清晰', 'spirit', 'b', ['光环']),
  ],
}
