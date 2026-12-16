import type { PlacedConnection, Scene } from '@poe2-toolkit/tree-core'
import type { WeaponSet } from './document'

/**
 * 连线美术：直线与弧线共用同一套矢量三明治（铜色轨 + 黑缝 + 亮金芯）。
 * 屏幕（MasteryBackdrop 的 canvas 层）与导出（treeImage）都调用这里。
 */

export const RAIL_WIDTH = 3.6
export const RAIL_GAP = 4.8
const RAIL_COLOR = '#7d6836'
const RAIL_ACTIVE = '#fcde86'
const RAIL_GAP_INACTIVE = '#141518'
/** 与 tree-react 的 DEFAULT_TREE_COLORS.weaponSet 一致：组 I 红、组 II 绿、组 III 紫（武器大师）。 */
const RAIL_SET_ACTIVE: Record<WeaponSet, string> = { 1: '#e05252', 2: '#4fbf7a', 3: '#a855f7' }
/**
 * 三层各自的线宽下限。整树导出时缩放比只有 0.05，三层理论宽度都不足 1px；
 * 若共用一个下限会被压成等宽，黑缝（与背景同色）盖掉铜底轨，连线整条消失。
 * 分层下限保证铜轨最宽、黑缝居中、亮芯最细，低缩放下仍看得出双轨。
 */
const RAIL_MIN_TRACK = 3
const RAIL_MIN_GAP = 1
const RAIL_MIN_ACTIVE = 1.4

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
  const pass = (picked: readonly PlacedConnection[], color: string, width: number, minWidth: number) => {
    if (picked.length === 0) {
      return
    }
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(minWidth, width * view.scale)
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const conn of picked) {
      tracePath(ctx, conn, view, ox, oy)
    }
    ctx.stroke()
  }
  ctx.save()
  ctx.lineJoin = 'round'
  pass(connections, RAIL_COLOR, RAIL_GAP + RAIL_WIDTH * 2, RAIL_MIN_TRACK)
  pass(connections.filter((conn) => !conn.active), RAIL_GAP_INACTIVE, RAIL_GAP, RAIL_MIN_GAP)
  // 共用节点保持金色；跨组连线在 buildScene 里被标为未激活，不进入这一层。
  for (const set of [undefined, 1, 2, 3] as const) {
    const picked = connections.filter((conn) => conn.active && conn.weaponSet === set)
    pass(picked, set === undefined ? RAIL_ACTIVE : RAIL_SET_ACTIVE[set], RAIL_WIDTH, RAIL_MIN_ACTIVE)
  }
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
