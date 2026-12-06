import { useEffect, useState } from 'react'
import type { TreeData } from '@poe2-toolkit/tree-core'
import type { RenderResources } from '@poe2-toolkit/tree-react'
import { localIconUrl } from './iconUrl'

const VARIANTS = ['normalActive', 'notableActive', 'keystoneActive']
const FRAME_SIZE = 160

interface RingSpec {
  key: string
  /** 内孔直径占外框的比例，和该节点 icon / frame 的世界尺寸一致。 */
  hole: number
  allocated: boolean
  ticks: number
  socket?: boolean
}

/** 和 tree-react 的 frameKeyFor 使用同一套名字。 */
const RINGS: RingSpec[] = [
  { key: 'PSSkillFrame', hole: 37 / 54, allocated: false, ticks: 32 },
  { key: 'PSSkillFrameActive', hole: 37 / 54, allocated: true, ticks: 32 },
  { key: 'NotableFrameUnallocated', hole: 54 / 80, allocated: false, ticks: 40 },
  { key: 'NotableFrameAllocated', hole: 54 / 80, allocated: true, ticks: 40 },
  { key: 'KeystoneFrameUnallocated', hole: 82 / 120, allocated: false, ticks: 48 },
  { key: 'KeystoneFrameAllocated', hole: 82 / 120, allocated: true, ticks: 48 },
  { key: 'JewelFrameUnallocated', hole: 0.72, allocated: false, ticks: 4, socket: true },
  { key: 'JewelFrameAllocated', hole: 0.72, allocated: true, ticks: 4, socket: true },
  { key: 'AscendancyFrameNormalUnallocated', hole: 37 / 80, allocated: false, ticks: 36 },
  { key: 'AscendancyFrameNormalAllocated', hole: 37 / 80, allocated: true, ticks: 36 },
  { key: 'AscendancyFrameNotableUnallocated', hole: 54 / 100, allocated: false, ticks: 42 },
  { key: 'AscendancyFrameNotableAllocated', hole: 54 / 100, allocated: true, ticks: 42 },
  { key: 'AscendancyStartNode', hole: 0.55, allocated: true, ticks: 24 },
]

function collectIcons(tree: TreeData): string[] {
  const paths = new Set<string>()
  for (const node of Object.values(tree.nodes)) {
    if (node.icon) {
      paths.add(node.icon)
    }
    for (const option of node.options ?? []) {
      if (option.icon) {
        paths.add(option.icon)
      }
    }
  }
  return [...paths]
}

function imageFromCanvas(canvas: HTMLCanvasElement): Promise<HTMLImageElement> {
  const image = new Image()
  const url = canvas.toDataURL('image/png')
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('圆形图标生成失败'))
    image.src = url
  })
}

function circleIcon(source: CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }): HTMLCanvasElement {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return canvas
  }
  const width = source.naturalWidth || source.width || size
  const height = source.naturalHeight || source.height || size
  const radius = size / 2 - 0.5
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2)
  ctx.clip()
  const scale = Math.max(size / width, size / height)
  const drawnW = width * scale
  const drawnH = height * scale
  ctx.drawImage(source, (size - drawnW) / 2, (size - drawnH) / 2, drawnW, drawnH)
  const shade = ctx.createRadialGradient(size / 2, size / 2, radius * 0.55, size / 2, size / 2, radius)
  shade.addColorStop(0, 'rgba(0,0,0,0)')
  shade.addColorStop(1, 'rgba(0,0,0,0.4)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, size, size)
  return canvas
}

function strokeRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color: string, width: number) {
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

function drawRing(spec: RingSpec): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = FRAME_SIZE
  canvas.height = FRAME_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return canvas
  }
  const cx = FRAME_SIZE / 2
  const cy = FRAME_SIZE / 2
  const outer = FRAME_SIZE / 2 - 6
  const inner = outer * spec.hole
  const gold = spec.allocated ? '#f3d48a' : '#b08958'
  const bright = spec.allocated ? '#fff1c4' : '#e6c98a'
  const mid = (outer + inner) / 2

  ctx.lineCap = 'round'
  if (spec.socket) {
    const inset = 8
    const corner = 18
    ctx.beginPath()
    ctx.roundRect(inset, inset, FRAME_SIZE - inset * 2, FRAME_SIZE - inset * 2, corner)
    ctx.strokeStyle = gold
    ctx.lineWidth = spec.allocated ? 5 : 4
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(inset + 7, inset + 7, FRAME_SIZE - (inset + 7) * 2, FRAME_SIZE - (inset + 7) * 2, corner - 4)
    ctx.strokeStyle = bright
    ctx.lineWidth = 1.5
    ctx.stroke()
  }

  strokeRing(ctx, cx, cy, outer, gold, spec.allocated ? 3.5 : 2.5)
  strokeRing(ctx, cx, cy, inner, bright, spec.allocated ? 2.2 : 1.6)
  ctx.globalAlpha = spec.allocated ? 0.55 : 0.35
  strokeRing(ctx, cx, cy, mid, gold, Math.max(1.5, (outer - inner) * 0.28))
  ctx.globalAlpha = 1

  ctx.strokeStyle = gold
  ctx.lineWidth = spec.allocated ? 2 : 1.4
  for (let index = 0; index < spec.ticks; index += 1) {
    const angle = (index / spec.ticks) * Math.PI * 2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    ctx.beginPath()
    ctx.moveTo(cx + cos * (outer - 1), cy + sin * (outer - 1))
    ctx.lineTo(cx + cos * (outer + 4), cy + sin * (outer + 4))
    ctx.stroke()
  }
  return canvas
}

/** 把每个官方图标裁成圆形，并套上节点外框，交给 TreeView 按帧去画。 */
export function useTreeIcons(tree: TreeData | null): RenderResources | undefined {
  const [resources, setResources] = useState<RenderResources>()

  useEffect(() => {
    if (!tree) {
      return
    }
    let cancelled = false
    const frames: RenderResources['manifest']['frames'] = {}
    const atlases: RenderResources['atlases'] = {}
    let timer = 0
    const publish = () => {
      if (cancelled) {
        return
      }
      setResources({
        manifest: { frames: { ...frames } },
        atlases: { ...atlases },
      })
    }
    const schedule = () => {
      if (timer) {
        return
      }
      timer = window.setTimeout(() => {
        timer = 0
        publish()
      }, 80)
    }

    const remember = (atlas: string, image: HTMLImageElement) => {
      frames[atlas] = { atlas, x: 0, y: 0, w: image.naturalWidth || image.width, h: image.naturalHeight || image.height }
      atlases[atlas] = image
    }

    void Promise.all(RINGS.map(async (spec) => {
      const image = await imageFromCanvas(drawRing(spec))
      if (cancelled) {
        return
      }
      remember(spec.key, image)
    })).then(() => schedule())

    for (const path of collectIcons(tree)) {
      const url = localIconUrl(path)
      if (!url) {
        continue
      }
      const image = new Image()
      image.onload = () => {
        void imageFromCanvas(circleIcon(image)).then((circular) => {
          if (cancelled) {
            return
          }
          const atlas = `${url}#circle`
          remember(atlas, circular)
          const frame = frames[atlas]
          for (const variant of VARIANTS) {
            frames[`${variant}:${path}`] = frame
          }
          schedule()
        })
      }
      image.src = url
    }

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [tree])

  return resources
}
