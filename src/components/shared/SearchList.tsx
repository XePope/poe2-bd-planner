export interface SearchListItem {
  id: string
  name: string
  meta?: string
  color?: string
}

export function SearchList({
  query,
  onQuery,
  items,
  onPick,
  placeholder,
  empty,
}: {
  query: string
  onQuery: (value: string) => void
  items: SearchListItem[]
  onPick: (id: string) => void
  placeholder: string
  empty: string
}) {
  return (
    <div>
      <input
        type="search"
        value={query}
        placeholder={placeholder}
        onChange={(event) => onQuery(event.target.value)}
      />
      <div className="picker" style={{ marginTop: 8 }}>
        {items.length === 0 ? <div className="empty-note" style={{ padding: 8 }}>{empty}</div> : null}
        {items.map((item) => (
          <button key={item.id} type="button" onClick={() => onPick(item.id)}>
            {item.color ? <span className={`gem-dot ${item.color}`} /> : null}
            <span>
              {item.name}
              {item.meta ? <div className="sub">{item.meta}</div> : null}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
