import { describe, expect, it } from 'vitest'
import { SEED_CATALOG, type CatalogGem } from './catalog'
import { gemView, paginate, queryClasses, queryGems, queryNodes } from './query'
import { EMPTY_PASSIVE_IDS } from './passiveIds'
import type { TreeData } from '@poe2-toolkit/tree-core'

const gem = (id: string, name: string, overrides: Partial<CatalogGem> = {}): CatalogGem => ({
  id, name, kind: 'active', tags: [], color: 'r', requiredLevel: 1, ...overrides,
})

describe('query', () => {
  it('paginate 缺省 50，0 全量，超限截断', () => {
    const items = Array.from({ length: 120 }, (_, i) => i)
    expect(paginate(items, undefined)).toMatchObject({ total: 120, truncated: true })
    expect(paginate(items, undefined).items).toHaveLength(50)
    expect(paginate(items, 0)).toMatchObject({ total: 120, truncated: false })
    expect(paginate(items, 0).items).toHaveLength(120)
    expect(paginate(items, 10).items).toHaveLength(10)
  })

  it('gemView 对缺失繁体名保留 null 并标记回退', () => {
    expect(gemView(gem('a', '火球'))).toMatchObject({
      nameHant: null, hantFallback: true,
    })
    expect(gemView(gem('b', '冰火', { nameHant: '冰火', tagsHant: ['冰'] }))).toMatchObject({
      nameHant: '冰火', hantFallback: false, hantTagsFallback: false,
    })
  })

  it('queryGems 支持 ids 反查与 kind 过滤', () => {
    const catalog = {
      ...SEED_CATALOG,
      gems: [
        gem('main', '火球'),
        gem('sup', '精准辅助', { kind: 'support', nameHant: '精準輔助' }),
      ],
    }
    expect(queryGems(catalog, { ids: ['sup'] }).items[0]).toMatchObject({ id: 'sup', nameHant: '精準輔助' })
    expect(queryGems(catalog, { kind: 'support' }).items.map((item) => item.id)).toEqual(['sup'])
    expect(queryGems(catalog, { query: '火球' }).items.map((item) => item.id)).toEqual(['main'])
  })

  it('queryNodes 用 passive id 输出双语', () => {
    const tree = {
      version: 'x',
      nodes: { 4: { skill: 4, name: 'Shock Chance', stats: ['15% increased chance to Shock'], x: 1, y: 2, connections: [] } },
      classes: [],
      groups: {},
      jewelSlots: [],
      bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
      constants: {},
    } as unknown as TreeData
    const ids = { ...EMPTY_PASSIVE_IDS, bySkill: { 4: 'lightning14' }, byPassiveId: { lightning14: 4 } }
    const locales = {
      'zh-Hans': {
        language: 'zh-Hans',
        names: { 'Shock Chance': '感电几率' },
        stats: { '15% increased chance to Shock': '感电几率提高' },
      },
      'zh-Hant': {
        language: 'zh-Hant',
        names: { 'Shock Chance': '感電機率' },
        stats: {},
      },
    }
    const page = queryNodes(tree, ids, locales, { query: '感电' })
    expect(page.items).toHaveLength(1)
    expect(page.items[0]).toMatchObject({
      passive_id: 'lightning14', skill: 4, name: '感电几率', nameHant: '感電機率', hantFallback: false,
    })
    expect(queryNodes(tree, ids, locales, { ids: ['nope'] }).items).toHaveLength(0)
    expect(queryNodes(null, ids, locales, {}).items).toHaveLength(0)
  })

  it('queryClasses 输出职业与升华繁简标记', () => {
    const tree = {
      version: 'x',
      nodes: {},
      classes: [{ name: 'Witch', id: 1, ascendancies: [{ id: 'Infernalist', internalId: 'Witch1', name: 'Infernalist' }] }],
      groups: {},
      jewelSlots: [],
      bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
      constants: {},
    } as unknown as TreeData
    const rows = queryClasses(tree, {
      'zh-Hant': { language: 'zh-Hant', names: { Witch: '女巫' }, stats: {} },
    })
    expect(rows[0]).toMatchObject({ name: 'Witch', nameHant: '女巫', hantFallback: false })
    expect(rows[0].ascendancies[0]).toMatchObject({ internalId: 'Witch1', nameHant: null, hantFallback: true })
  })
})
