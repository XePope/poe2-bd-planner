import type { DragEvent } from 'react'
import { localIconUrl } from '../../data/iconUrl'
import type { CatalogGem } from '../../data/catalog'

/**
 * 天赋页风格圆形槽位：外圈 + 内嵌宝石图标。未选宝石时显示占位圆点。
 * 图标来自 GGPK 提取的本地 PNG；没有图标或未收录时回退到宝石颜色圆点。
 */
export function GemIcon({
  gem,
  color,
  tier,
  label,
  onClick,
  onRemove,
  draggable,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  dragging,
  dropTarget,
}: {
  gem?: CatalogGem
  color?: CatalogGem['color']
  /** 切割等阶的罗马写法，例如 VIII、XI；没有等阶时不显示角标。 */
  tier?: string
  label: string
  onClick?: () => void
  onRemove?: () => void
  draggable?: boolean
  onDragStart?: (event: DragEvent<HTMLDivElement>) => void
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void
  onDragLeave?: (event: DragEvent<HTMLDivElement>) => void
  onDrop?: (event: DragEvent<HTMLDivElement>) => void
  onDragEnd?: (event: DragEvent<HTMLDivElement>) => void
  dragging?: boolean
  dropTarget?: boolean
}) {
  const tone = gem?.color ?? color ?? 'w'
  const icon = localIconUrl(gem?.icon)
  const interactive = Boolean(onClick)
  return (
    <div
      className={`gem-slot${gem ? ' filled' : ''}${interactive ? ' clickable' : ''}${dragging ? ' dragging' : ''}${dropTarget ? ' drop-target' : ''}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className={`gem-slot-face ${tone}`}
        title={label}
        aria-label={label}
        onClick={onClick}
        disabled={!interactive}
      >
        {icon ? (
          <img className="gem-slot-icon" src={icon} alt="" draggable={false} />
        ) : (
          <span className={`gem-slot-dot ${tone}`} />
        )}
        {gem && tier ? <span className="gem-slot-tier">{tier}</span> : null}
      </button>
      <span className="gem-slot-caption">{label}</span>
      {onRemove && gem ? (
        <button type="button" className="gem-slot-remove" title="移除" aria-label={`移除${label}`} onClick={onRemove}>
          ✕
        </button>
      ) : null}
    </div>
  )
}
