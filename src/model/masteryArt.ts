import type { PlacedEffect, Scene, TreeData } from '@poe2-toolkit/tree-core'
import { localIconUrl } from '../data/iconUrl'

/**
 * 专精底板图案。图案本体是客户端的点亮态光晕，从 GGPK 提取到图标缓存
 * （npm run mastery:art）。点亮状态由 tree-core 的 buildScene 写进 scene.masteryEffects。
 * 屏幕与导出共用这里的贴图与绘制函数。
 */

/** 点亮/未点亮透明度，与 tree-react 的 effectLayer 一致。 */
const ALPHA_ACTIVE = 1
const ALPHA_INACTIVE = 0.15

const images = new Map<string, HTMLImageElement>()
let loading: Promise<void> | null = null

/** 预载天赋树用到的全部专精图案。 */
export function loadMasteryArt(tree: TreeData): Promise<void> {
  if (loading) {
    return loading
  }
  const paths = new Set<string>()
  for (const node of Object.values(tree.nodes)) {
    if (node.activeEffectImage) paths.add(node.activeEffectImage)
  }
  loading = Promise.all([...paths].map((pattern) => new Promise<void>((resolve) => {
    const url = localIconUrl(pattern)
    if (!url || images.has(pattern)) {
      resolve()
      return
    }
    const image = new Image()
    image.onload = () => {
      images.set(pattern, image)
      resolve()
    }
    image.onerror = () => resolve()
    image.src = url
  }))).then(() => undefined)
  return loading
}

export interface BackdropView {
  /** 世界坐标 → 画布像素。 */
  project: (x: number, y: number) => { x: number; y: number }
  /** 世界单位 → 像素的比例。 */
  scale: number
  width: number
  height: number
}

/** 把专精底板铺到画布上（调用方负责清屏）。 */
export function drawMasteryBackdrop(ctx: CanvasRenderingContext2D, scene: Scene, view: BackdropView): void {
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  for (const effect of scene.masteryEffects as PlacedEffect[]) {
    const image = images.get(effect.patternKey)
    if (!image) {
      continue
    }
    const size = effect.size * view.scale
    const radius = size / 2
    if (radius < 2) {
      continue
    }
    const point = view.project(effect.x, effect.y)
    if (
      point.x + radius < 0
      || point.y + radius < 0
      || point.x - radius > view.width
      || point.y - radius > view.height
    ) {
      continue
    }
    ctx.globalAlpha = effect.active ? ALPHA_ACTIVE : ALPHA_INACTIVE
    ctx.drawImage(image, point.x - radius, point.y - radius, size, size)
  }
  ctx.restore()
}
