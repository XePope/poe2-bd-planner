import type { PlacedConnection, Scene } from '@poe2-toolkit/tree-core'

/**
 * 连线美术：直线与弧线共用同一套矢量三明治（铜色轨 + 黑缝 + 亮金芯）。
 * 屏幕（MasteryBackdrop 的 canvas 层）与导出（treeImage）都调用这里。
 */

export const RAIL_WIDTH = 3.6
export const RAIL_GAP = 4.8
const RAIL_COLOR = '#7d6836'
const RAIL_ACTIVE = '#fcde86'
const RAIL_GAP_INACTIVE = '#141518'

export interface RailView {
  project: (x: number, y: number) => { x: number; y: number }
  scale: number
  width: number
  height: number
}

/** 把一条连线（直线或弧线）接进当前路径，起点处 moveTo，避免连笔。 */
function tracePath(
  ctx: CanvasRenderingContext2D,
  conn: PlacedConnection,
  view: RailView,
  ox: number,
  oy: number,
): void {
  if (conn.kind === 'arc' && conn.arc) {
    const arc = conn.arc
    const start = view.project(
      arc.cx + ox + arc.radius * Math.cos(arc.startAngle),
      arc.cy + oy + arc.radius * Math.sin(arc.startAngle),
    )
    ctx.moveTo(start.x, start.y)
    const centre = view.project(arc.cx + ox, arc.cy + oy)
    ctx.arc(centre.x, centre.y, arc.radius * view.scale, arc.startAngle, arc.endAngle, arc.clockwise)
    return
  }
  const a = view.project(conn.a.x + ox, conn.a.y + oy)
  const b = view.project(conn.b.x + ox, conn.b.y + oy)
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
}

/**
 * 整层连线：铜色底轨 → 未激活的黑缝 → 激活的亮金芯。
 * 直线与弧线在同一批路径里画，线宽、配色、端点处理完全一致。
 */
export function drawRails(
  ctx: CanvasRenderingContext2D,
  connections: readonly PlacedConnection[],
  view: RailView,
  shift: { x: number; y: number } | null = null,
): void {
  if (connections.length === 0) {
    return
  }
  const ox = shift?.x ?? 0
  const oy = shift?.y ?? 0
  const pass = (picked: readonly PlacedConnection[], color: string, width: number) => {
    if (picked.length === 0) {
      return
    }
    ctx.strokeStyle = color
    // 极小缩放下 0.15px 会被抗锯齿抹掉，给描边一个下限。
    ctx.lineWidth = Math.max(0.9, width * view.scale)
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const conn of picked) {
      tracePath(ctx, conn, view, ox, oy)
    }
    ctx.stroke()
  }
  ctx.save()
  ctx.lineJoin = 'round'
  pass(connections, RAIL_COLOR, RAIL_GAP + RAIL_WIDTH * 2)
  pass(connections.filter((conn) => !conn.active), RAIL_GAP_INACTIVE, RAIL_GAP)
  pass(connections.filter((conn) => conn.active), RAIL_ACTIVE, RAIL_WIDTH)
  ctx.restore()
}

/** 按 tree-react 的图层规则切分连线：主树一层，激活升华盘一层（带位移）。 */
export function railLayers(
  scene: Scene,
  ascendancyOwner: string | null | undefined,
): { main: PlacedConnection[]; ascendancy: PlacedConnection[] } {
  const main: PlacedConnection[] = []
  const ascendancy: PlacedConnection[] = []
  for (const conn of scene.connections) {
    if (!conn.ascendancy) {
      main.push(conn)
    } else if (ascendancyOwner && conn.ascendancy === ascendancyOwner) {
      ascendancy.push(conn)
    }
  }
  return { main, ascendancy }
}
