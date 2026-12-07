import { categoryLabel, cutGroups, orderedCategories, type GemCutKind } from '../../data/gemCutting'
import { gemTitle, type Catalog, type CatalogGem, type CatalogLanguage } from '../../data/catalog'
import { localIconUrl } from '../../data/iconUrl'

export function GemCutting({
  catalog,
  language,
  kind,
  category,
  equipped,
  query,
  onCategory,
  onQuery,
  onPick,
}: {
  catalog: Catalog
  language: CatalogLanguage
  kind: GemCutKind
  category: string
  equipped: ReadonlySet<string>
  query: string
  onCategory: (category: string) => void
  onQuery: (query: string) => void
  onPick: (id: string) => void
}) {
  const categories = orderedCategories(catalog.gemCategories)
  const groups = cutGroups(catalog.gems, { kind, category, equipped, query, language })
  const empty = category === 'equipped' ? '这一阶段还没有这类宝石。' : '这个分类里没有符合的宝石。'

  return (
    <>
      <input
        type="search"
        className="gem-search"
        value={query}
        placeholder="搜索名称"
        aria-label="搜索名称"
        onFocus={() => onCategory('all')}
        onChange={(event) => onQuery(event.target.value)}
      />
      <div className="gem-cut">
        <div className="gem-cut-nav" role="tablist" aria-label="宝石分类">
          {categories.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={category === item.id}
              className={category === item.id ? 'active' : ''}
              onClick={() => onCategory(item.id)}
            >
              {categoryLabel(item, language)}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={category === 'equipped'}
            className={category === 'equipped' ? 'active' : ''}
            onClick={() => onCategory('equipped')}
          >
            已装备宝石
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={category === 'all'}
            className={category === 'all' ? 'active' : ''}
            onClick={() => onCategory('all')}
          >
            所有宝石
          </button>
        </div>
        <div className="gem-cut-main">
          <div className="gem-cut-board">
            {groups.length === 0 ? <p className="empty-note">{empty}</p> : null}
            {groups.map((group) => (
              <section key={group.tier} className="gem-tier">
                <div className="gem-tier-mark">{group.label}</div>
                <div className="gem-grid">
                  {group.gems.map((gem) => (
                    <GemCard key={gem.id} gem={gem} language={language} onPick={onPick} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}

function GemCard({ gem, language, onPick }: { gem: CatalogGem; language: CatalogLanguage; onPick: (id: string) => void }) {
  const icon = localIconUrl(gem.icon)
  return (
    <button type="button" className={`gem-card ${gem.color}`} onClick={() => onPick(gem.id)} title={gemTitle(gem, language)}>
      {icon ? (
        <img className="gem-card-icon" src={icon} alt="" draggable={false} />
      ) : (
        <span className={`gem-dot ${gem.color}`} />
      )}
      <span className="gem-card-name">{gemTitle(gem, language)}</span>
    </button>
  )
}
