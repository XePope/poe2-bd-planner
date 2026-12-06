import type { TreeData } from '@poe2-toolkit/tree-core'
import rawCache from '../generated/game-cache.json?raw'
import {
  SEED_CATALOG,
  type Catalog,
  type CatalogGem,
  type GemCategory,
  type CatalogSection,
  type DataManifest,
} from './catalog'
import { asTreeLocale, type TreeLocale } from './locale'
import { indexPassiveIds, type PassiveIdIndex } from './passiveIds'

export interface GameData {
  tree: TreeData | null
  treeError: string | null
  locales: Record<string, TreeLocale>
  passiveIds: PassiveIdIndex
  catalog: Catalog
  manifest: DataManifest | null
}

interface StaticCache {
  manifest?: unknown
  tree?: unknown
  passiveIds?: unknown
  locales?: unknown
  catalog?: unknown
}

function listOf<T>(value: unknown, key: string): T[] {
  if (!value || typeof value !== 'object') {
    return []
  }
  const list = (value as Record<string, unknown>)[key]
  return Array.isArray(list) ? list as T[] : []
}

function asManifest(value: unknown): DataManifest | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const row = value as Partial<DataManifest>
  if (typeof row.treeVersion !== 'string') {
    return null
  }
  return {
    treeVersion: row.treeVersion,
    treeTag: typeof row.treeTag === 'string' ? row.treeTag : '',
    treeSource: typeof row.treeSource === 'string' ? row.treeSource : '',
    patch: typeof row.patch === 'string' ? row.patch : null,
    extractedAt: typeof row.extractedAt === 'string' ? row.extractedAt : null,
  }
}

function asPassiveIds(value: unknown, tree: unknown): PassiveIdIndex {
  if (!value || typeof value !== 'object') {
    return indexPassiveIds(tree)
  }
  const row = value as Partial<PassiveIdIndex>
  if (!row.bySkill || typeof row.bySkill !== 'object' || !row.byPassiveId || typeof row.byPassiveId !== 'object') {
    return indexPassiveIds(tree)
  }
  return { bySkill: row.bySkill, byPassiveId: row.byPassiveId }
}

function asTree(value: unknown): TreeData | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const row = value as Partial<TreeData>
  if (!row.nodes || typeof row.nodes !== 'object' || !Array.isArray(row.classes)) {
    return null
  }
  return row as TreeData
}

function readLocales(value: unknown): Record<string, TreeLocale> {
  const locales: Record<string, TreeLocale> = {}
  if (!value || typeof value !== 'object') {
    return locales
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const locale = asTreeLocale(entry)
    if (locale) {
      locales[key] = locale
    }
  }
  return locales
}

let cachedGameData: GameData | null = null

/** 读取构建时写好的静态缓存。页面不再请求 data/*.json。同一份结果会复用。 */
export function readGameCache(): GameData {
  if (!cachedGameData) {
    cachedGameData = loadGameCache()
  }
  return cachedGameData
}

function loadGameCache(): GameData {
  let parsed: StaticCache
  try {
    parsed = JSON.parse(rawCache) as StaticCache
  } catch {
    return {
      tree: null,
      treeError: '天赋树没有加载出来。',
      locales: {},
      passiveIds: indexPassiveIds(null),
      catalog: SEED_CATALOG,
      manifest: null,
    }
  }

  const tree = asTree(parsed.tree)
  const catalogRaw = parsed.catalog
  const gemFile = catalogRaw && typeof catalogRaw === 'object' ? (catalogRaw as { gems?: unknown }).gems : null
  const gemList = listOf<CatalogGem>(gemFile, 'gems')
  const gemCategories = listOf<GemCategory>(gemFile, 'categories')
  const present: Array<[CatalogSection, unknown[]]> = [
    ['gems', gemList],
  ]
  const seedSections = present.filter(([, list]) => list.length === 0).map(([section]) => section)

  return {
    tree,
    treeError: tree
      ? null
      : '天赋树没有加载出来。',
    locales: readLocales(parsed.locales),
    passiveIds: asPassiveIds(parsed.passiveIds, parsed.tree),
    manifest: asManifest(parsed.manifest),
    catalog: seedSections.length === present.length
      ? SEED_CATALOG
      : {
          source: 'extract',
          seedSections,
          gems: gemList.length ? gemList : SEED_CATALOG.gems,
          gemCategories,
        },
  }
}
