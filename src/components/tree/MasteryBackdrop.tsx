import { useEffect, useRef, useState } from 'react'
import type { Scene, Viewport } from '@poe2-toolkit/tree-core'
import { useGameData } from '../../data/GameDataContext'
import { drawMasteryBackdrop, loadMasteryArt } from '../../model/masteryArt'
import { drawRails, railLayers } from '../../model/railArt'
import { worldToScreen } from './viewportMirror'

interface MasteryBackdropProps {
  scene: Scene
  viewport: Viewport | null
}

/**
 * 底板层：垫在 TreeView 的 WebGL 画布下面（Pixi 用 backgroundAlpha: 0，下面能透出来），
 * 先画专精图案、再画主树连线 —— 节点仍由 TreeView 画在上面。
 * 升华盘连线由 TreeView 自绘，因为它要压在中心立绘之上。
 * 平移缩放时跟着视口一起重画，导出图用的是同一套绘制函数。
 */
export function MasteryBackdrop({ scene, viewport }: MasteryBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [artReady, setArtReady] = useState(false)
  const { tree } = useGameData()

  useEffect(() => {
    if (!tree) {
      return
    }
    let cancelled = false
    void loadMasteryArt(tree).then(() => {
      if (!cancelled) {
        setArtReady(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [tree])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const host = canvas.parentElement
    const width = host?.clientWidth ?? 0
    const height = host?.clientHeight ?? 0
    const ratio = window.devicePixelRatio || 1
    if (width <= 0 || height <= 0) {
      return
    }
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (!viewport) {
      return
    }
    drawMasteryBackdrop(ctx, scene, {
      project: (x, y) => worldToScreen(viewport, x, y),
      scale: viewport.scale,
      width,
      height,
    })
    // 主树连线：与导出调用同一个函数，直线和弧线同一套画法。
    // 升华盘连线不在这里画：它搬到中枢后要压在 TreeView 的中心立绘之上、
    // 节点之下，只能由 TreeView 自己的 ascLayer 绘制（见 scripts/patch-tree-react.mjs）。
    {
      const view = {
        project: (x: number, y: number) => worldToScreen(viewport, x, y),
        scale: viewport.scale,
        width,
        height,
      }
      drawRails(ctx, railLayers(scene, null).main, view, null)
    }
  }, [scene, viewport, artReady])

  return <canvas ref={canvasRef} className="mastery-layer" aria-hidden="true" />
}