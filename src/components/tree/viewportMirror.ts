/**
 * TreeView 的视口镜像。
 *
 * @poe2-toolkit/tree-react（1.2.1）把 viewport 收在组件内部的 ref 里，平移/缩放直接改 ref，
 * 对外没有订阅口，纯函数也没从包出口导出。贴纸覆盖层需要实时把世界坐标换算成屏幕坐标，
 * 于是在宿主元素上监听同一批 DOM 事件（wheel / pointer / resize），用同一套数学复算视口。
 *
 * 下面的公式逐行对应 tree-react dist/viewport.js 与 dist/interaction.js；
 * TreeView 没有传 zoom prop，所以用库的默认限制（maxScale 4 / minFit 0.85 / overscroll 0.5）。
 * 库升级时这里的数学要对一遍。
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { PlacedNode, Scene, Viewport, WorldRect } from '@poe2-toolkit/tree-core'

const FIT_PADDING = 0.92
const MIN_SCALE = 0.02
const MAX_SCALE = 4
const MIN_FIT_FACTOR = 0.85
const OVERSCROLL = 0.5
const ZOOM_SENSITIVITY = 0.0015

const LIMITS = { maxScale: MAX_SCALE, minFitFactor: MIN_FIT_FACTOR, overscroll: OVERSCROLL }

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function worldToScreen(viewport: Viewport, x: number, y: number): { x: number; y: number } {
  return { x: x * viewport.scale + viewport.tx, y: y * viewport.scale + viewport.ty }
}

export function screenToWorld(viewport: Viewport, x: number, y: number): { x: number; y: number } {
  return { x: (x - viewport.tx) / viewport.scale, y: (y - viewport.ty) / viewport.scale }
}

function fitScale(scene: Scene, width: number, height: number): number {
  const { minX, minY, maxX, maxY } = scene.mainBounds
  const worldWidth = Math.max(1, maxX - minX)
  const worldHeight = Math.max(1, maxY - minY)
  return Math.min(width / worldWidth, height / worldHeight) * FIT_PADDING
}

function centreViewport(scene: Scene, width: number, height: number): Viewport {
  const { centre, ring } = scene.centre
  const windowRadius = Math.max(ring.artRadius * 1.6, 2000)
  const scale = Math.min(width, height) / (windowRadius * 2)
  return { tx: width / 2 - centre.x * scale, ty: height / 2 - centre.y * scale, scale }
}

export function viewportForRect(rect: WorldRect, width: number, height: number): Viewport {
  const worldWidth = Math.max(1, rect.maxX - rect.minX)
  const worldHeight = Math.max(1, rect.maxY - rect.minY)
  const scale = Math.min(width / worldWidth, height / worldHeight) * FIT_PADDING
  const cx = (rect.minX + rect.maxX) / 2
  const cy = (rect.minY + rect.maxY) / 2
  return { tx: width / 2 - cx * scale, ty: height / 2 - cy * scale, scale }
}

function clampViewport(viewport: Viewport, scene: Scene, width: number, height: number): void {
  if (width <= 0 || height <= 0) {
    return
  }
  viewport.scale = clamp(viewport.scale, fitScale(scene, width, height) * LIMITS.minFitFactor, LIMITS.maxScale)
  const { minX, minY, maxX, maxY } = scene.mainBounds
  const { scale } = viewport
  const marginX = Math.min(width, (maxX - minX) * scale) * LIMITS.overscroll
  const marginY = Math.min(height, (maxY - minY) * scale) * LIMITS.overscroll
  viewport.tx = clamp(viewport.tx, width - marginX - maxX * scale, marginX - minX * scale)
  viewport.ty = clamp(viewport.ty, height - marginY - maxY * scale, marginY - minY * scale)
}

function zoomedViewport(viewport: Viewport, px: number, py: number, factor: number): Viewport {
  const scale = clamp(viewport.scale * factor, MIN_SCALE, LIMITS.maxScale)
  const ratio = scale / viewport.scale
  return {
    scale,
    tx: px - (px - viewport.tx) * ratio,
    ty: py - (py - viewport.ty) * ratio,
  }
}

/** 激活升华盘的世界位移：盘内节点在绘制时被平移进中枢，贴纸锚点要带上同样的位移。 */
export function ascendancyOffset(scene: Scene, activeAscendancy: string | undefined): { x: number; y: number } | null {
  if (!activeAscendancy) {
    return null
  }
  const disc = scene.centre.ascendancies.find((item) => item.id === activeAscendancy)
  if (!disc) {
    return null
  }
  return { x: scene.centre.centre.x - disc.worldAnchor.x, y: scene.centre.centre.y - disc.worldAnchor.y }
}

function ascendancyDiscOwner(scene: Scene, activeAscendancy: string | undefined): string | undefined {
  if (!activeAscendancy) {
    return undefined
  }
  return scene.centre.ascendancies.find((item) => item.id === activeAscendancy)?.replaces ?? activeAscendancy
}

/** 节点实际被绘制的世界坐标（含激活升华盘位移）。 */
export function nodeWorldPoint(scene: Scene, node: PlacedNode, activeAscendancy: string | undefined): { x: number; y: number } {
  const offset = node.ascendancy && node.ascendancy === ascendancyDiscOwner(scene, activeAscendancy)
    ? ascendancyOffset(scene, activeAscendancy)
    : null
  return { x: node.x + (offset?.x ?? 0), y: node.y + (offset?.y ?? 0) }
}

export interface ViewportMirror {
  /** 当前镜像视口；TreeView 首帧出来前为 null。 */
  viewport: Viewport | null
  /** 与 TreeView 的 focus prop 同步调用：取景到指定世界矩形。 */
  applyFocus: (rect: WorldRect) => void
}

/**
 * 监听宿主元素上与 TreeView 相同的事件，复算并保持一份与 TreeView 内部一致的视口。
 * hostRef 必须包住 TreeView（事件从 TreeView 容器冒泡上来），且二者重合（同一块矩形区域）。
 */
export function useViewportMirror(hostRef: RefObject<HTMLElement | null>, scene: Scene | null): ViewportMirror {
  const mirrorRef = useRef<Viewport | null>(null)
  const [viewport, setViewport] = useState<Viewport | null>(null)

  const applyFocus = useCallback((rect: WorldRect) => {
    const host = hostRef.current
    if (!host || host.clientWidth <= 0 || host.clientHeight <= 0) {
      return
    }
    const next = viewportForRect(rect, host.clientWidth, host.clientHeight)
    clampViewport(next, scene as Scene, host.clientWidth, host.clientHeight)
    mirrorRef.current = next
    setViewport({ ...next })
  }, [hostRef, scene])

  useEffect(() => {
    const host = hostRef.current
    if (!host || !scene) {
      return
    }
    const publish = () => {
      if (mirrorRef.current) {
        setViewport({ ...mirrorRef.current })
      }
    }
    const ensureInit = (): Viewport | null => {
      if (!mirrorRef.current && host.clientWidth > 0 && host.clientHeight > 0) {
        mirrorRef.current = centreViewport(scene, host.clientWidth, host.clientHeight)
        publish()
      }
      return mirrorRef.current
    }
    const zoomAt = (px: number, py: number, factor: number) => {
      const viewport = ensureInit()
      if (!viewport) {
        return
      }
      const next = zoomedViewport(viewport, px, py, factor)
      viewport.scale = next.scale
      viewport.tx = next.tx
      viewport.ty = next.ty
      clampViewport(viewport, scene, host.clientWidth, host.clientHeight)
      publish()
    }

    // 覆盖层（贴纸）自己处理拖动和双击，事件不会传到 TreeView 的容器。
    // 镜像若照单全收，就会在 TreeView 没动的情况下平移/缩放眼见的视口，所有贴纸一起漂。
    const fromOverlay = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest('.sticker-layer') !== null

    const onWheel = (event: WheelEvent) => {
      if (fromOverlay(event.target)) {
        return
      }
      const rect = host.getBoundingClientRect()
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, Math.exp(-event.deltaY * ZOOM_SENSITIVITY))
    }

    // 与 TreeView 相同的指针追踪：单指/单键平移，双指捏合缩放。
    const pointers = new Map<number, { x: number; y: number }>()
    let drag: { x: number; y: number } | null = null
    let pinch: number | null = null
    const spread = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

    const onPointerDown = (event: PointerEvent) => {
      if (fromOverlay(event.target)) {
        return
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        pinch = a && b ? spread(a, b) : null
        drag = null
      } else {
        drag = { x: event.clientX, y: event.clientY }
      }
    }
    const onPointerMove = (event: PointerEvent) => {
      if (pointers.has(event.pointerId)) {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
      if (pointers.size === 2 && pinch !== null) {
        const [a, b] = [...pointers.values()]
        if (a && b) {
          const dist = spread(a, b)
          if (pinch > 0 && dist > 0) {
            const rect = host.getBoundingClientRect()
            zoomAt((a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, dist / pinch)
          }
          pinch = dist
        }
        return
      }
      if (drag && (event.buttons & 1) === 0) {
        drag = null
        return
      }
      if (drag) {
        const viewport = ensureInit()
        if (!viewport) {
          return
        }
        viewport.tx += event.clientX - drag.x
        viewport.ty += event.clientY - drag.y
        drag = { x: event.clientX, y: event.clientY }
        clampViewport(viewport, scene, host.clientWidth, host.clientHeight)
        publish()
      }
    }
    const onPointerUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId)
      if (pinch !== null) {
        pinch = null
        const remaining = [...pointers.values()][0]
        drag = remaining ? { x: remaining.x, y: remaining.y } : null
        return
      }
      drag = null
    }
    const onLostCapture = (event: PointerEvent) => {
      pointers.delete(event.pointerId)
      drag = null
      if (pointers.size < 2) {
        pinch = null
      }
    }

    const observer = new ResizeObserver(() => {
      if (host.clientWidth <= 0 || host.clientHeight <= 0) {
        return
      }
      if (!mirrorRef.current) {
        mirrorRef.current = centreViewport(scene, host.clientWidth, host.clientHeight)
      } else {
        clampViewport(mirrorRef.current, scene, host.clientWidth, host.clientHeight)
      }
      publish()
    })

    host.addEventListener('wheel', onWheel, { passive: true })
    host.addEventListener('pointerdown', onPointerDown)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerup', onPointerUp)
    host.addEventListener('pointercancel', onPointerUp)
    host.addEventListener('lostpointercapture', onLostCapture)
    observer.observe(host)
    return () => {
      host.removeEventListener('wheel', onWheel)
      host.removeEventListener('pointerdown', onPointerDown)
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerup', onPointerUp)
      host.removeEventListener('pointercancel', onPointerUp)
      host.removeEventListener('lostpointercapture', onLostCapture)
      observer.disconnect()
    }
  }, [hostRef, scene])

  return { viewport, applyFocus }
}
