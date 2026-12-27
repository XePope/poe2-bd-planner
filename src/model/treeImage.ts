import {
  buildScene,
  classBounds,
  type PlacedNode,
  type Scene,
  type TreeData,
  type WorldRect,
} from '@poe2-toolkit/tree-core'
import { frameKeyFor, iconKeyFor, type RenderResources } from '@poe2-toolkit/tree-react'
import { drawMasteryBackdrop, loadMasteryArt } from './masteryArt'
import { drawRails } from './railArt'
import { centreImagesFor, loadCentreArt, type CentreImage } from '../data/centreArt'
import type { TreeLocale } from '../data/locale'
import type { WeaponSet } from './document'
import { applyWarbandScene, overlayWarbandNode, sceneAllocatedIds } from './warband'
import type { PassiveTreeState } from './treeEdit'

export type TreeImageScope = 'allocated' | 'full'

/** 导出时画在节点旁的标签贴：世界坐标偏移 + 列表顺序（序号从 1 开始）。 */
export interface TreeImageSticker {
  passiveId: string
  dx: number
  dy: number
  index: number
  /** 贴纸备注文本（可为空，只有序号）。 */
  label?: string
}

export interface TreeImageOptions {
  tree: TreeData
  /** 当前阶段的 passive id 列表，含主树与升华。 */
  passiveIds: string[]
  /** 数字 skill id → passive id 的映射。 */
  passiveIdBySkill: Record<number, string>
  skillByPassiveId: Record<string, number>
  /** 数字 skill id → 武器组；已分配节点的外框与激活连线按组着色。 */
  weaponSets?: Record<number, WeaponSet>
  /** 战争之课等变体选择：选项 skill 记在父节点上，用来揭开展示对应要点。 */
  variantPicks?: Record<number, number>
  classId?: number | null
  locales?: Record<string, TreeLocale>
  scope?: TreeImageScope
  width?: number
  height?: number
  /** 与屏幕一致的贴图资源（节点图标、外框）；缺省时退回纯色圆点。 */
  resources?: RenderResources
  /** 激活的升华盘：盘内节点会被平移进中枢，贴纸锚点要跟着走。 */
  ascendancy?: string | null
  /** 标签贴，顺序即序号。 */
  stickers?: TreeImageSticker[]
}

export interface TreeImageResult {
  dataUrl: string
  width: number
  height: number
  scope: TreeImageScope
  nodeCount: number
}

/** 背景色。连线参数在 model/railArt 里（屏幕与导出共用）。 */
const BACKDROP = '#141518'
/** 整树有五千多个节点，1600×1000 时每个只有 4px；全图默认放大到 5200×3400。 */
const FULL_WIDTH = 5200
const FULL_HEIGHT = 3400
/** 未点亮图标的压暗色，与 tree-react 的 ICON_DIM（0x808080）一致。 */
const ICON_DIM_RGB = '128,128,128'
/** 与 .sticker 的一组 CSS 变量/尺寸对齐，导出图里的药丸才和屏幕上一模一样。 */
const STICKER_COLOR = '#faa61a'
const STICKER_INK = '#16171a'
const STICKER_BG = 'rgba(26,27,30,0.92)'
const STICKER_RADIUS = 10
const STICKER_BORDER = 1
const STICKER_PAD_LEFT = 2
const STICKER_PAD_RIGHT = 6
const STICKER_PAD_Y = 2
const STICKER_GAP = 4
const STICKER_BADGE = 18
const STICKER_LINE_HEIGHT = 20
const STICKER_MIN_WIDTH = 26
const STICKER_FONT_SIZE = 13
const STICKER_BADGE_FONT_SIZE = 11

/** 与 tree-react 的 DEFAULT_TREE_COLORS.weaponSet 一致（组 III 为武器大师升华的紫色）。 */
const WEAPON_SET_COLOR: Record<WeaponSet, string> = { 1: '#e05252', 2: '#4fbf7a', 3: '#a855f7' }

const KIND_COLOR: Record<string, string> = {
  normal: '#3a5b54',
  notable: '#6fe0d0',
  keystone: '#d9b86a',
  mastery: '#8a6fd0',
  jewel: '#d06f9a',
  attribute: '#4a6a62',
  classStart: '#9aa7a3',
  ascendancyStart: '#d9b86a',
  ascendancyNormal: '#5a7a72',
  ascendancyNotable: '#7fd0c0',
}

/** 从中心沿单位方向 u 走到圆角矩形边界的距离（胶囊不是圆，不能拿 max(宽,高)/2 代替）。 */
function pillBoundary(halfW: number, halfH: number, radius: number, ux: number, uy: number): number {
  const tx = ux !== 0 ? halfW / Math.abs(ux) : Infinity
  const ty = uy !== 0 ? halfH / Math.abs(uy) : Infinity
  let t = Math.min(tx, ty)
  const cx = Math.sign(ux) * (halfW - radius)
  const cy = Math.sign(uy) * (halfH - radius)
  const px = ux * t
  const py = uy * t
  // 命中点落在角上时，要按那个角的小圆求交，否则竖直/水平以外会多出或少了几个像素。
  if (Math.abs(px) > halfW - radius && Math.abs(py) > halfH - radius) {
    const b = ux * cx + uy * cy
    const c = cx * cx + cy * cy - radius * radius
    const disc = b * b - c
    if (disc >= 0) {
      t = b + Math.sqrt(disc)
    }
  }
  return t
}

function translate(name: string, locale: TreeLocale | null): string {
  return locale?.names[name] ?? name
}

/**
 * Pixi 的 Sprite.tint 是逐像素乘色。canvas 用离屏 multiply 叠色，再用原图
 * alpha 做蒙版，透明区域不会沾上组色。
 */
function tintedFrame(image: CanvasImageSource, size: number, color: string): HTMLCanvasElement | null {
  const side = Math.max(1, Math.ceil(size))
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return null
  }
  ctx.drawImage(image, 0, 0, side, side)
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = color
  ctx.fillRect(0, 0, side, side)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(image, 0, 0, side, side)
  return canvas
}

/** 出图场景：与屏幕一样由 buildScene 给已分配节点和激活连线打武器组标记。 */
export function buildImageScene(options: TreeImageOptions): Scene {
  const allocated: number[] = []
  for (const id of options.passiveIds) {
    const skill = options.skillByPassiveId[id]
    if (skill !== undefined) {
      allocated.push(skill)
    }
  }
  const state: PassiveTreeState = {
    allocatedNodes: allocated,
    ascendancyNodes: [],
    weaponSets: options.weaponSets ?? {},
    variantPicks: options.variantPicks ?? {},
  }
  return applyWarbandScene(buildScene(options.tree, {
    allocation: {
      ...(options.classId ? { classId: options.classId } : {}),
      allocated: sceneAllocatedIds(state),
      ...(options.weaponSets ? { weaponSets: options.weaponSets } : {}),
    },
  }), options.tree, options.variantPicks)
}

export function frameScene(scene: Scene, options: Pick<TreeImageOptions, 'scope' | 'classId'>): WorldRect {
  if (options.scope === 'full') {
    return scene.mainBounds
  }
  const classFrame = options.classId ? classBounds(scene, options.classId) : null
  // 只按已点亮的节点取范围：allocatedBoundsWithCentre 会并进中枢大圆，一出图就是整棵树。
  const lit = scene.nodes.filter((node) => node.allocated)
  if (lit.length === 0) {
    return classFrame ?? scene.mainBounds
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const node of lit) {
    minX = Math.min(minX, node.x - node.radius)
    minY = Math.min(minY, node.y - node.radius)
    maxX = Math.max(maxX, node.x + node.radius)
    maxY = Math.max(maxY, node.y + node.radius)
  }
  // 四周留一成白，导出图才和屏幕上的取景是一个量级。
  const pad = Math.max(maxX - minX, maxY - minY) * 0.1
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  }
}

/** 标签贴指向的节点和贴纸本身也要进画面，否则导出的「已分配图」会把贴纸裁在外面。 */
function withStickers(rect: WorldRect, scene: Scene, options: TreeImageOptions): WorldRect {
  const stickers = options.stickers ?? []
  if (stickers.length === 0) {
    return rect
  }
  const nodeBySkill = new Map(scene.nodes.map((node) => [node.skill, node]))
  const result = { ...rect }
  for (const sticker of stickers) {
    const skill = options.skillByPassiveId[sticker.passiveId]
    const node = skill === undefined ? undefined : nodeBySkill.get(skill)
    if (!node) {
      continue
    }
    const margin = Math.max(node.radius, 220)
    for (const x of [node.x + sticker.dx, node.x]) {
      result.minX = Math.min(result.minX, x - margin)
      result.maxX = Math.max(result.maxX, x + margin)
    }
    for (const y of [node.y + sticker.dy, node.y]) {
      result.minY = Math.min(result.minY, y - margin)
      result.maxY = Math.max(result.maxY, y + margin)
    }
  }
  return result
}

/** 激活升华盘的世界位移，与 tree-react 的 ascendancyOffset 同义。 */
function discOffset(scene: Scene, activeAscendancy: string | null | undefined): { x: number; y: number } | null {
  if (!activeAscendancy) {
    return null
  }
  const disc = scene.centre.ascendancies.find((item) => item.id === activeAscendancy)
  if (!disc) {
    return null
  }
  return { x: scene.centre.centre.x - disc.worldAnchor.x, y: scene.centre.centre.y - disc.worldAnchor.y }
}

/**
 * 导出用入口：先把专精底板贴图加载完，再同步画图，避免导出图缺底板。
 * 界面用 {@link renderTreeImageBlob}，这里保留给 MCP（要 data URL 的字符串结果）。
 */
export async function renderTreeImageWithArt(options: TreeImageOptions): Promise<TreeImageResult | null> {
  await Promise.all([loadMasteryArt(options.tree), loadCentreArt()])
  return renderTreeImage(options)
}

/**
 * 界面导出入口：返回 `Blob` 而不是 base64 data URL。
 * PNG 转码一次性在浏览器侧完成，省掉 data URL 的 33% 体积和主线程字符串拼接。
 */
export async function renderTreeImageBlob(options: TreeImageOptions): Promise<{ blob: Blob; width: number; height: number; scope: TreeImageScope; nodeCount: number } | null> {
  await Promise.all([loadMasteryArt(options.tree), loadCentreArt()])
  const drawn = drawTreeImage(options)
  if (!drawn) {
    return null
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    drawn.canvas.toBlob((value) => resolve(value), 'image/png')
  })
  if (!blob) {
    return null
  }
  return { blob, width: drawn.width, height: drawn.height, scope: drawn.scope, nodeCount: drawn.nodeCount }
}

/**
 * 用 2D canvas 画天赋路径图。取景可以是整树，也可以是当前分配范围，
 * 但画法与 TreeView 的屏幕渲染保持一致（双轨连线、节点外框与图标、标签贴序号）。
 */
export function renderTreeImage(options: TreeImageOptions): TreeImageResult | null {
  const drawn = drawTreeImage(options)
  if (!drawn) {
    return null
  }
  return {
    dataUrl: drawn.canvas.toDataURL('image/png'),
    width: drawn.width,
    height: drawn.height,
    scope: drawn.scope,
    nodeCount: drawn.nodeCount,
  }
}

/** 真正画图的一次性实现：屏幕与导出共用同一套美术，只在这里落笔。 */
function drawTreeImage(options: TreeImageOptions): {
  canvas: HTMLCanvasElement
  width: number
  height: number
  scope: TreeImageScope
  nodeCount: number
} | null {
  const full = options.scope === 'full'
  const width = options.width ?? (full ? FULL_WIDTH : 1600)
  const height = options.height ?? (full ? FULL_HEIGHT : 1000)
  const scene = buildImageScene(options)
  const frame = withStickers(frameScene(scene, options), scene, options)
  const spanX = frame.maxX - frame.minX || 1
  const spanY = frame.maxY - frame.minY || 1
  const scale = Math.min(width / spanX, height / spanY)
  const offsetX = (width - spanX * scale) / 2
  const offsetY = (height - spanY * scale) / 2
  // 与 TreeView 的 worldToScreen 同一方向（y 向下），否则导出图会上下颠倒。
  const project = (x: number, y: number) => ({
    x: offsetX + (x - frame.minX) * scale,
    y: offsetY + (y - frame.minY) * scale,
  })

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return null
  }
  ctx.fillStyle = BACKDROP
  ctx.fillRect(0, 0, width, height)

  // 专精分组底板：和屏幕上那一层用同一个绘制函数。
  drawMasteryBackdrop(ctx, scene, {
    project: (x, y) => project(x, y),
    scale,
    width,
    height,
  })

  const offset = discOffset(scene, options.ascendancy)
  const ascendancyOwner = options.ascendancy
    ? scene.centre.ascendancies.find((item) => item.id === options.ascendancy)?.replaces ?? options.ascendancy
    : undefined
  const worldPoint = (node: PlacedNode) => {
    const shift = node.ascendancy && node.ascendancy === ascendancyOwner ? offset : null
    return { x: node.x + (shift?.x ?? 0), y: node.y + (shift?.y ?? 0) }
  }

  const frames = options.resources?.manifest.frames ?? {}
  const atlases = options.resources?.atlases ?? {}
  const texture = (key: string | null): CanvasImageSource | null => {
    if (!key) {
      return null
    }
    const entry = frames[key]
    return entry ? atlases[entry.atlas] ?? null : null
  }

  // 中枢立绘与金环：与 tree-react 的 buildCentre 一致（立绘 → 激活金环 → 静态外环，
  // 全部按世界半径换算尺寸，金环按职业起始角旋转）。屏幕上它们在连线层下面。
  const centreImage = (art: CentreImage | undefined, radius: number, rotation = 0) => {
    if (!art || radius <= 0) {
      return
    }
    const size = radius * 2 * scale
    if (size < 4) {
      return
    }
    const point = project(scene.centre.centre.x, scene.centre.centre.y)
    ctx.save()
    ctx.translate(point.x, point.y)
    if (rotation) {
      ctx.rotate(rotation)
    }
    const { sx, sy, sw, sh } = art.crop
    ctx.drawImage(art.image, sx, sy, sw, sh, -size / 2, -size / 2, size, size)
    ctx.restore()
  }
  {
    const art = centreImagesFor(
      options.classId != null ? scene.centre.classes.find((cls) => cls.classId === options.classId)?.name : undefined,
      options.ascendancy ?? undefined,
    )
    const ring = scene.centre.ring
    const active = options.classId != null
      ? scene.centre.classes.find((cls) => cls.classId === options.classId)
      : undefined
    centreImage(art.portrait, ring.artRadius)
    if (active && art.ringActive) {
      centreImage(art.ringActive, ring.activeRadius, active.ringRotation)
    }
    centreImage(art.ringStatic, ring.frameRadius)
  }

  // 专精（mastery）节点在屏幕上不绘制（tree-react 把它们交给 masteryEffects，
  // 而本地数据里 masteryEffects 为空），导出也保持一致，不画空圈。
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // 连线：与屏幕上 MasteryBackdrop 调用同一个函数，所以导出图和屏幕看到的是同一套美术。
  const railView = {
    project: (x: number, y: number) => project(x, y),
    scale,
    width,
    height,
  }
  // 升华盘的连线在世界里离主树很远，只有激活的那个盘才按位移搬进中枢（与屏幕一致）。
  const mainRails = scene.connections.filter((edge) => !edge.ascendancy)
  const ascRails = options.ascendancy ? scene.connections.filter((edge) => edge.ascendancy === ascendancyOwner) : []
  drawRails(ctx, mainRails, railView, null)
  if (ascRails.length > 0) {
    drawRails(ctx, ascRails, railView, offset)
  }

  let drawn = 0
  for (const node of scene.nodes) {
    // 升华盘的节点在世界里离主树很远，未激活的盘屏幕上一个也不画，导出同样跳过，
    // 否则整树图边上会多出几簇树上没有的点。
    if (node.ascendancy && node.ascendancy !== ascendancyOwner) {
      continue
    }
    if (node.kind === 'mastery') {
      if (node.allocated) {
        drawn += 1
      }
      continue
    }
    const point = project(worldPoint(node).x, worldPoint(node).y)
    const iconSize = node.iconSize * scale
    const frameSize = node.frameSize * scale
    const frameImage = frameSize > 0 ? texture(frameKeyFor(node.kind, node.allocated)) : null
    const iconImage = texture(iconKeyFor(node.kind, node.icon))
    if (node.allocated) {
      drawn += 1
    }
    // 顺序与 tree-react 的 buildNode 一致：先图标、后外框，外框会盖住图标外缘
    // （宝石孔那一类外框中身不透明，顺序反了会盖住底下的孔位图案）。
    if (iconImage && iconSize > 0) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(point.x, point.y, iconSize / 2, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(iconImage, point.x - iconSize / 2, point.y - iconSize / 2, iconSize, iconSize)
      if (!node.allocated) {
        // 未点亮是 50% 灰乘算，和屏幕的 tile 一样压暗但保留色相；用 alpha 会发白。
        ctx.globalCompositeOperation = 'multiply'
        ctx.fillStyle = `rgba(${ICON_DIM_RGB},1)`
        ctx.fillRect(point.x - iconSize / 2, point.y - iconSize / 2, iconSize, iconSize)
      }
      ctx.restore()
    }
    // 未分配与已分配是两张官方图，不再叠半透明，否则比屏幕淡。
    if (frameImage && frameSize > 0) {
      const set = node.allocated ? node.weaponSet : undefined
      const frame = set ? tintedFrame(frameImage, frameSize, WEAPON_SET_COLOR[set]) ?? frameImage : frameImage
      ctx.drawImage(frame, point.x - frameSize / 2, point.y - frameSize / 2, frameSize, frameSize)
    } else if (!iconImage) {
      // 没有任何贴图资源时（MCP 后台出图）退回小圆点，颜色仍按节点类型区分。
      const radius = Math.max(1.5, (node.radius || node.iconSize / 2) * scale)
      ctx.beginPath()
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
      ctx.fillStyle = KIND_COLOR[node.kind] ?? '#6b6f7a'
      ctx.globalAlpha = node.allocated ? 1 : 0.4
      ctx.fill()
      ctx.globalAlpha = 1
    }
    // 没有贴图资源时（MCP 后台出图）保留文字标注，和屏幕渲染无冲突。
    if (!options.resources && node.allocated) {
      const rawNode = options.tree.nodes[node.skill]
      const raw = (rawNode ? overlayWarbandNode(options.tree, rawNode, options.variantPicks).name : '') || options.passiveIdBySkill[node.skill] || ''
      ctx.fillStyle = '#f2f3f5'
      ctx.font = '12px sans-serif'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(translate(raw, options.locales?.['zh-Hans'] ?? null), point.x + frameSize / 2 + 2, point.y + 4)
    }
  }

  // 标签贴：和屏幕上那颗药丸同一套尺寸与配色（序号角标 + 备注文本 + 虚线指引）。
  // 屏幕上的删除按钮是交互控件，不进图。
  const nodeBySkill = new Map(scene.nodes.map((node) => [node.skill, node]))
  const badgeFont = `700 ${STICKER_BADGE_FONT_SIZE}px "Segoe UI", system-ui, sans-serif`
  const textFont = `600 ${STICKER_FONT_SIZE}px "Segoe UI", system-ui, sans-serif`
  for (const sticker of options.stickers ?? []) {
    const skill = options.skillByPassiveId[sticker.passiveId]
    const node = skill === undefined ? undefined : nodeBySkill.get(skill)
    if (!node) {
      continue
    }
    const base = worldPoint(node)
    const anchor = project(base.x, base.y)
    const centre = project(base.x + sticker.dx, base.y + sticker.dy)

    ctx.save()
    ctx.font = textFont
    const label = sticker.label ?? ''
    const textWidth = label ? ctx.measureText(label).width : 0
    const pillWidth = Math.max(
      STICKER_MIN_WIDTH,
      STICKER_BORDER * 2 + STICKER_PAD_LEFT + STICKER_BADGE + (label ? STICKER_GAP + textWidth : 0) + STICKER_PAD_RIGHT,
    )
    const pillHeight = STICKER_BORDER * 2 + STICKER_PAD_Y * 2 + STICKER_LINE_HEIGHT

    // 指引线：先在胶囊外缘、节点圆盘外缘之间画一层 4px 半透明光晕，再画 1.5px 虚线，
    // 与屏幕上的 .sticker-line-glow / .sticker-line 一致。两端都要落在真实边界上：
    // 胶囊是圆角矩形（按方向求交），节点端留出圆盘半径 + 4px。
    const nodeRadiusPx = Math.max(1.5, (node.radius || node.iconSize / 2) * scale)
    const dx = anchor.x - centre.x
    const dy = anchor.y - centre.y
    const length = Math.hypot(dx, dy)
    const ux = length > 0 ? dx / length : 0
    const uy = length > 0 ? dy / length : 0
    const fromT = pillBoundary(pillWidth / 2, pillHeight / 2, STICKER_RADIUS, ux, uy) + 2
    const toT = length - (nodeRadiusPx + 4)
    if (toT > fromT + 2) {
      const fromX = centre.x + ux * fromT
      const fromY = centre.y + uy * fromT
      const toX = centre.x + ux * toT
      const toY = centre.y + uy * toT
      ctx.setLineDash([6, 6])
      ctx.lineCap = 'round'
      ctx.strokeStyle = 'rgba(250,166,26,0.35)'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(fromX, fromY)
      ctx.lineTo(toX, toY)
      ctx.stroke()
      ctx.strokeStyle = STICKER_COLOR
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(fromX, fromY)
      ctx.lineTo(toX, toY)
      ctx.stroke()
      ctx.setLineDash([])
      // 圆点落在节点圆心（和屏幕一致），线本身停在圆盘外缘，不压住图标。
      ctx.beginPath()
      ctx.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2)
      ctx.fillStyle = STICKER_COLOR
      ctx.fill()
    }

    // 药丸本体
    const left = centre.x - pillWidth / 2
    const top = centre.y - pillHeight / 2
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.5)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 2
    ctx.beginPath()
    ctx.roundRect(left, top, pillWidth, pillHeight, STICKER_RADIUS)
    ctx.fillStyle = STICKER_BG
    ctx.fill()
    ctx.restore()
    ctx.beginPath()
    ctx.roundRect(left + 0.5, top + 0.5, pillWidth - 1, pillHeight - 1, STICKER_RADIUS - 0.5)
    ctx.strokeStyle = STICKER_COLOR
    ctx.lineWidth = 1
    ctx.stroke()

    // 序号角标
    const badgeCx = left + STICKER_BORDER + STICKER_PAD_LEFT + STICKER_BADGE / 2
    const badgeCy = centre.y
    ctx.beginPath()
    ctx.arc(badgeCx, badgeCy, STICKER_BADGE / 2, 0, Math.PI * 2)
    ctx.fillStyle = STICKER_COLOR
    ctx.fill()
    ctx.font = badgeFont
    ctx.fillStyle = STICKER_INK
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(sticker.index), badgeCx, badgeCy + 0.5)

    // 备注文本
    if (label) {
      ctx.font = textFont
      ctx.fillStyle = STICKER_COLOR
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, badgeCx + STICKER_BADGE / 2 + STICKER_GAP, centre.y + 0.5)
    }
    ctx.restore()
  }

  return {
    canvas,
    width,
    height,
    scope: options.scope ?? 'allocated',
    nodeCount: drawn,
  }
}