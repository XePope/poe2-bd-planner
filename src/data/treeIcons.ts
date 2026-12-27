import { useEffect, useState } from 'react'
import type { TreeData } from '@poe2-toolkit/tree-core'
import type { RenderResources } from '@poe2-toolkit/tree-react'
import { localIconUrl } from './iconUrl'

const VARIANTS = ['normalActive', 'notableActive', 'keystoneActive']

/**
 * 官方节点外框。名字和 tree-react 的 `frameKeyFor` 完全一致，
 * 图由 `npm run frames` 从本机客户端 GGPK 解出，落在 data/icons/official/frame。
 */
const FRAME_KEYS = [
  'PSSkillFrame',
  'PSSkillFrameActive',
  'NotableFrameUnallocated',
  'NotableFrameAllocated',
  'KeystoneFrameUnallocated',
  'KeystoneFrameAllocated',
  'JewelFrameUnallocated',
  'JewelFrameAllocated',
  'AscendancyFrameNormalUnallocated',
  'AscendancyFrameNormalAllocated',
  'AscendancyFrameNotableUnallocated',
  'AscendancyFrameNotableAllocated',
  'AscendancyStartNode',
]

function frameUrl(key: string): string {
  const base = import.meta.env.BASE_URL || './'
  return `${base}icons/official/frame/${key}.png`
}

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
    const choices = (node as { variantChoices?: Array<{ icon?: string }> }).variantChoices ?? []
    for (const choice of choices) {
      if (choice.icon) {
        paths.add(choice.icon)
      }
    }
  }
  return [...paths]
}

function imageFromCanvas(canvas: HTMLCanvasElement): Promise<HTMLImageElement> {
  // tree-react 的 atlasTexture 只认 HTMLImageElement，所以 canvas 要转回图片。
  // 用 toBlob + objectURL 而不是 toDataURL：编码在浏览器侧异步做，不用拼 base64 字符串。
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('圆形图标生成失败'))
        return
      }
      const url = URL.createObjectURL(blob)
      const image = new Image()
      image.onload = () => {
        URL.revokeObjectURL(url)
        resolve(image)
      }
      image.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error('圆形图标生成失败'))
      }
      image.src = url
    }, 'image/png')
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

function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`图片加载失败：${url}`))
    image.src = url
  })
}

/** 把每个官方图标裁成圆形，并套上节点外框，交给 TreeView 按帧去画。 */
const frameImages = new Map<string, HTMLImageElement>()
// 圆形图标存成 HTMLImageElement：tree-react 的 atlasTexture 只认这个类型。
const iconImages = new Map<string, HTMLImageElement>()
let warm: { tree: TreeData; promise: Promise<void>; done: boolean } | null = null

async function loadFrame(key: string): Promise<void> {
  if (frameImages.has(key)) {
    return
  }
  try {
    frameImages.set(key, await loadImage(frameUrl(key)))
  } catch {
    // 缺图时不留帧，TreeView 会退回矢量圆点，不至于整棵树空白。
  }
}

async function loadIcon(path: string): Promise<void> {
  if (iconImages.has(path)) {
    return
  }
  const url = localIconUrl(path)
  if (!url) {
    return
  }
  try {
    const image = await loadImage(url)
    iconImages.set(path, await imageFromCanvas(circleIcon(image)))
  } catch {
    // 单张图标失败不影响整棵树。
  }
}

/**
 * 提前把天赋图的美术全部灌进内存：外框、圆形图标、专精图案、连线图集、中枢立绘。
 *
 * 这样切到「天赋」页时是一次性渲染完，而不是进去之后看着图标一批批长出来。
 * 同一个 tree 只会跑一次；`useTreeIcons` 复用它，所以切换 tab 不会重新加载。
 */
export function preloadTreeArt(tree: TreeData): Promise<void> {
  if (warm?.tree === tree) {
    return warm.promise
  }
  const entry = { tree, promise: null as unknown as Promise<void>, done: false }
  entry.promise = Promise.all([
    ...FRAME_KEYS.map(loadFrame),
    ...[...collectIcons(tree)].map(loadIcon),
  ]).then(() => {
    entry.done = true
    if (warm !== entry) {
      return
    }
    // 预热完成前可能已经按半成品拼过资源表，这里作废，等下一次渲染重建。
    built = null
  })
  warm = entry
  return entry.promise
}

/** 从已加载的缓存拼出 TreeView 需要的资源表。 */
function buildResources(): RenderResources {
  const frames: RenderResources['manifest']['frames'] = {}
  const atlases: RenderResources['atlases'] = {}
  for (const [key, image] of frameImages) {
    const w = image.naturalWidth || image.width
    const h = image.naturalHeight || image.height
    frames[key] = { atlas: key, x: 0, y: 0, w, h }
    atlases[key] = image
  }
  for (const [path, image] of iconImages) {
    const url = localIconUrl(path)
    if (!url) {
      continue
    }
    const atlas = `${url}#circle`
    const w = image.naturalWidth || image.width
    const h = image.naturalHeight || image.height
    const frame = { atlas, x: 0, y: 0, w, h }
    atlases[atlas] = image
    for (const variant of VARIANTS) {
      frames[`${variant}:${path}`] = frame
    }
  }
  return { manifest: { frames }, atlases }
}

/** 资源表只依赖缓存内容，缓存灌满后拼一次就够，切 tab 不必重建。 */
let built: { tree: TreeData; resources: RenderResources } | null = null

function resourcesFor(tree: TreeData): RenderResources {
  if (built?.tree !== tree) {
    built = { tree, resources: buildResources() }
  }
  return built.resources
}

export function useTreeIcons(tree: TreeData | null): RenderResources | undefined {
  const [, bump] = useState(0)

  useEffect(() => {
    if (!tree) {
      return
    }
    let cancelled = false
    void preloadTreeArt(tree).then(() => {
      if (!cancelled) {
        bump((value) => value + 1)
      }
    })
    return () => {
      cancelled = true
    }
  }, [tree])

  if (!tree) {
    return undefined
  }
  if (built?.tree === tree) {
    return built.resources
  }
  // 启动时已经预热完的话，这里同步给出资源，切到天赋页的第一帧就带图标和外框。
  if (warm?.tree === tree && warm.done) {
    return resourcesFor(tree)
  }
  return undefined
}
