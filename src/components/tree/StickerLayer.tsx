import { useMemo, useRef, useState } from 'react'
import type { PlacedNode, Scene, Viewport } from '@poe2-toolkit/tree-core'
import type { BuildLookup, PassiveSticker } from '../../model/document'
import { useBuildStore } from '../../store/buildStore'
import { nodeWorldPoint, worldToScreen, clamp } from './viewportMirror'

interface StickerLayerProps {
  scene: Scene
  viewport: Viewport
  activeAscendancy?: string
  stageId: string
  stickers: PassiveSticker[]
  lookup: BuildLookup
}

interface Anchor {
  sticker: PassiveSticker
  /** 在 stickers 数组里的位置 + 1，就是贴纸显示的序号。 */
  order: number
  node: PlacedNode
  /** 贴纸中心屏幕坐标（拖动中优先取本地未提交的偏移）。 */
  sx: number
  sy: number
  /** 指引线在节点圆盘外缘的落点。 */
  ex: number
  ey: number
  /** 节点圆心：小圆点落在这里，一眼能看出指向哪个点。 */
  nx: number
  ny: number
}

/**
 * 天赋标签贴覆盖层：贴纸可拖动、双击改文本，指引线始终指向锚定的天赋点。
 * 贴纸位置以「相对节点的世界坐标偏移」存储，平移缩放时随树一起动。
 */
export function StickerLayer({ scene, viewport, activeAscendancy, stageId, stickers, lookup }: StickerLayerProps) {
  const moveSticker = useBuildStore((state) => state.moveSticker)
  const updateStickerText = useBuildStore((state) => state.updateStickerText)
  const removeSticker = useBuildStore((state) => state.removeSticker)
  const [editingId, setEditingId] = useState<string | null>(null)
  // 拖动过程中先走本地偏移，松手才写文档，避免每个 pointermove 都涨一次 revision。
  const [dragOffset, setDragOffset] = useState<{ id: string; dx: number; dy: number } | null>(null)
  // 与 dragOffset 同步的最新值，供 pointerup 落库。
  const dragOffsetRef = useRef<{ id: string; dx: number; dy: number } | null>(null)
  const dragRef = useRef<{
    id: string
    startX: number
    startY: number
    baseDx: number
    baseDy: number
    /** 按下时贴纸中心的屏幕坐标，拖动位移以它为基准。 */
    originX: number
    originY: number
    /** 贴纸中心允许的屏幕范围：留在画布内，别压到右侧操作面板。 */
    minX: number
    maxX: number
    minY: number
    maxY: number
  } | null>(null)

  const anchors = useMemo(() => {
    const out: Anchor[] = []
    for (const [index, sticker] of stickers.entries()) {
      const skill = lookup.skillByPassiveId[sticker.passive_id]
      if (skill == null) {
        continue
      }
      const node = scene.nodes.find((candidate) => candidate.skill === skill)
      if (!node) {
        continue
      }
      const world = nodeWorldPoint(scene, node, activeAscendancy)
      const offset = dragOffset && dragOffset.id === sticker.id ? dragOffset : sticker
      const centre = worldToScreen(viewport, world.x + offset.dx, world.y + offset.dy)
      const nodeScreen = worldToScreen(viewport, world.x, world.y)
      const dist = Math.hypot(nodeScreen.x - centre.x, nodeScreen.y - centre.y)
      // 线画到节点圆盘边缘（世界半径换算成屏幕像素，留 4px 空隙）；距离太近就贴着贴纸画。
      const stop = Math.min(dist, node.radius * viewport.scale + 4)
      const ratio = dist > 0 ? (dist - stop) / dist : 0
      out.push({
        sticker,
        order: index + 1,
        node,
        sx: centre.x,
        sy: centre.y,
        ex: centre.x + (nodeScreen.x - centre.x) * ratio,
        ey: centre.y + (nodeScreen.y - centre.y) * ratio,
        // 圆点固定落在节点圆心（线仍停在圆盘外缘，不压住图标）。
        nx: nodeScreen.x,
        ny: nodeScreen.y,
      })
    }
    return out
  }, [scene, viewport, activeAscendancy, stickers, lookup, dragOffset])

  const beginDrag = (sticker: PassiveSticker) => (event: React.PointerEvent<HTMLDivElement>) => {
    if (editingId === sticker.id) {
      return
    }
    // 拦截在贴纸层：冒泡到宿主会被视口镜像当成画布平移。
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const pill = event.currentTarget.getBoundingClientRect()
    const layer = event.currentTarget.parentElement?.getBoundingClientRect()
    const halfW = pill.width / 2
    const halfH = pill.height / 2
    const margin = 4
    dragRef.current = {
      id: sticker.id,
      startX: event.clientX,
      startY: event.clientY,
      baseDx: sticker.dx,
      baseDy: sticker.dy,
      originX: pill.x + halfW,
      originY: pill.y + halfH,
      minX: layer ? layer.x + halfW + margin : -Infinity,
      maxX: layer ? layer.x + layer.width - halfW - margin : Infinity,
      minY: layer ? layer.y + halfH + margin : -Infinity,
      maxY: layer ? layer.y + layer.height - halfH - margin : Infinity,
    }
    dragOffsetRef.current = null
  }

  const onDragMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) {
      return
    }
    event.stopPropagation()
    // 先按屏幕像素夹在画布内，再换算回世界坐标，缩放时手感不变。
    const cx = clamp(drag.originX + (event.clientX - drag.startX), drag.minX, drag.maxX)
    const cy = clamp(drag.originY + (event.clientY - drag.startY), drag.minY, drag.maxY)
    const dx = drag.baseDx + (cx - drag.originX) / viewport.scale
    const dy = drag.baseDy + (cy - drag.originY) / viewport.scale
    dragOffsetRef.current = { id: drag.id, dx, dy }
    setDragOffset({ id: drag.id, dx, dy })
  }

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) {
      return
    }
    event.stopPropagation()
    dragRef.current = null
    // 松手时用 ref 里的最新偏移落库。不能写在 setDragOffset 的 updater 里：
    // updater 会在渲染阶段执行，那里改 store 会触发 setState-in-render 警告。
    const current = dragOffsetRef.current
    setDragOffset(null)
    if (current) {
      moveSticker(stageId, current.id, current.dx, current.dy)
    }
  }

  const commitText = (sticker: PassiveSticker, value: string) => {
    setEditingId(null)
    const text = value.trim()
    if (text !== sticker.text) {
      updateStickerText(stageId, sticker.id, text)
    }
  }

  return (
    <div className="sticker-layer">
      <svg className="sticker-lines">
        {anchors.map((anchor) => (
          <g key={anchor.sticker.id}>
            <line className="sticker-line-glow" x1={anchor.sx} y1={anchor.sy} x2={anchor.ex} y2={anchor.ey} />
            <line className="sticker-line" x1={anchor.sx} y1={anchor.sy} x2={anchor.ex} y2={anchor.ey} />
            <circle className="sticker-dot" cx={anchor.nx} cy={anchor.ny} r={3} />
          </g>
        ))}
      </svg>
      {anchors.map((anchor) => (
        <div
          key={anchor.sticker.id}
          className="sticker"
          style={{ left: anchor.sx, top: anchor.sy }}
          onPointerDown={beginDrag(anchor.sticker)}
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={(event) => {
            event.stopPropagation()
            setEditingId(anchor.sticker.id)
          }}
        >
          <span className="sticker-index">{anchor.order}</span>
          {editingId === anchor.sticker.id ? (
            <input
              className="sticker-input"
              defaultValue={anchor.sticker.text}
              placeholder="备注"
              autoFocus
              onFocus={(event) => event.target.select()}
              onPointerDown={(event) => event.stopPropagation()}
              onBlur={(event) => commitText(anchor.sticker, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  commitText(anchor.sticker, event.currentTarget.value)
                } else if (event.key === 'Escape') {
                  setEditingId(null)
                }
              }}
            />
          ) : anchor.sticker.text ? (
            <span className="sticker-text">{anchor.sticker.text}</span>
          ) : null}
          <button
            type="button"
            className="sticker-del"
            title="删除贴纸"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              removeSticker(stageId, anchor.sticker.id)
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
