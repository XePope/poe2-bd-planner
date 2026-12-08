import {
  allocatedBoundsWithCentre,
  buildScene,
  classBounds,
  type Scene,
  type TreeData,
  type WorldRect,
} from '@poe2-toolkit/tree-core'
import type { TreeLocale } from '../data/locale'

export type TreeImageScope = 'allocated' | 'full'

export interface TreeImageOptions {
  tree: TreeData
  /** 当前阶段的 passive id 列表，含主树与升华。 */
  passiveIds: string[]
  /** 数字 skill id → passive id 的映射。 */
  passiveIdBySkill: Record<number, string>
  skillByPassiveId: Record<string, number>
  classId?: number | null
  locales?: Record<string, TreeLocale>
  scope?: TreeImageScope
  width?: number
  height?: number
}

export interface TreeImageResult {
  dataUrl: string
  width: number
  height: number
  scope: TreeImageScope
  nodeCount: number
}

function translate(name: string, locale: TreeLocale | null): string {
  return locale?.names[name] ?? name
}

export function frameScene(scene: Scene, options: Pick<TreeImageOptions, 'scope' | 'classId'>): WorldRect {
  if (options.scope === 'full') {
    return scene.mainBounds
  }
  const classFrame = options.classId ? classBounds(scene, options.classId) : null
  const allocated = allocatedBoundsWithCentre(scene)
  if (!allocated) {
    return classFrame ?? scene.mainBounds
  }
  if (!classFrame) {
    return allocated
  }
  return {
    minX: Math.min(allocated.minX, classFrame.minX),
    minY: Math.min(allocated.minY, classFrame.minY),
    maxX: Math.max(allocated.maxX, classFrame.maxX),
    maxY: Math.max(allocated.maxY, classFrame.maxY),
  }
}

/**
 * 用 2D canvas 画天赋路径图。与 TreeView 的 WebGL 渲染解耦，
 * 因此可以脱离屏幕尺寸、在后台为 agent 生成图片，也能被 UI 导出按钮复用。
 */
export function renderTreeImage(options: TreeImageOptions): TreeImageResult | null {
  const width = options.width ?? 1600
  const height = options.height ?? 1000
  const allocated = new Set(options.passiveIds)
  const allocatedSkills = new Set<number>()
  for (const id of allocated) {
    const skill = options.skillByPassiveId[id]
    if (skill !== undefined) allocatedSkills.add(skill)
  }
  const scene = buildScene(options.tree, {
    allocation: {
      ...(options.classId ? { classId: options.classId } : {}),
      allocated: [...allocatedSkills],
    },
  })
  const frame = frameScene(scene, options)
  const spanX = frame.maxX - frame.minX || 1
  const spanY = frame.maxY - frame.minY || 1
  const scale = Math.min(width / spanX, height / spanY)
  const offsetX = (width - spanX * scale) / 2
  const offsetY = (height - spanY * scale) / 2
  const project = (x: number, y: number) => ({
    x: offsetX + (x - frame.minX) * scale,
    y: height - (offsetY + (y - frame.minY) * scale),
  })

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#111216'
  ctx.fillRect(0, 0, width, height)

  ctx.lineWidth = Math.max(1, scale * 22)
  ctx.strokeStyle = '#3a3d46'
  for (const edge of scene.connections) {
    const a = project(edge.a.x, edge.a.y)
    const b = project(edge.b.x, edge.b.y)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }

  const hans = options.locales?.['zh-Hans'] ?? null
  let drawn = 0
  for (const node of scene.nodes) {
    const passiveId = options.passiveIdBySkill[node.skill]
    const isOn = allocated.has(passiveId) || allocatedSkills.has(node.skill)
    const point = project(node.x, node.y)
    const radius = Math.max(3, Math.min(14, node.iconSize * scale * 0.45))
    ctx.beginPath()
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = isOn ? '#5865f2' : '#24262c'
    ctx.fill()
    ctx.strokeStyle = isOn ? '#aab3ff' : '#454852'
    ctx.lineWidth = 1.5
    ctx.stroke()
    if (isOn) {
      drawn += 1
      const raw = options.tree.nodes[node.skill]?.name ?? passiveId ?? ''
      const label = translate(raw, hans)
      ctx.fillStyle = '#f2f3f5'
      ctx.font = '12px sans-serif'
      ctx.fillText(label, point.x + radius + 4, point.y + 4)
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width,
    height,
    scope: options.scope ?? 'allocated',
    nodeCount: drawn,
  }
}
