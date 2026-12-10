import rawManifest from '../generated/centre-art.json?raw'
import type { CentreSprite } from '@poe2-toolkit/tree-react'

interface Crop {
  sx: number
  sy: number
  sw: number
  sh: number
}

interface CentreManifest {
  ring: {
    file: string
    static: Crop
    active: Crop
  }
  classes: Record<string, {
    file: string
    base: Crop
    ascendancies: Record<string, Crop>
  }>
}

const manifest = JSON.parse(rawManifest) as CentreManifest

function centreFile(file: string): string {
  const base = import.meta.env.BASE_URL || './'
  return `${base}icons/centre/${file}`
}

function sprite(file: string, crop: Crop): CentreSprite {
  return { url: centreFile(file), ...crop }
}

/** 中心立绘和金环。没选职业时只给环，立绘等选了职业再换。 */
export function centreSpritesFor(className?: string, ascendancy?: string) {
  const art = className ? manifest.classes[className] : undefined
  const portrait = art ? sprite(art.file, (ascendancy && art.ascendancies[ascendancy]) || art.base) : undefined
  return {
    portrait,
    ringStatic: sprite(manifest.ring.file, manifest.ring.static),
    ringActive: sprite(manifest.ring.file, manifest.ring.active),
  }
}

/** 导出画布要自己贴图，这里保存一份已解码的 image，按 crop 直接 drawImage。 */
export interface CentreImage {
  image: HTMLImageElement
  crop: Crop
}

const images = new Map<string, HTMLImageElement>()
let loading: Promise<void> | null = null

function remember(file: string): Promise<void> {
  const url = centreFile(file)
  if (images.has(url)) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => {
      images.set(url, image)
      resolve()
    }
    image.onerror = () => resolve()
    image.src = url
  })
}

/** 预载中心立绘与金环（一个环 + 各职业各一张立绘）。 */
export function loadCentreArt(): Promise<void> {
  if (loading) {
    return loading
  }
  const files = [manifest.ring.file, ...Object.values(manifest.classes).map((item) => item.file)]
  loading = Promise.all([...new Set(files)].map(remember)).then(() => undefined)
  return loading
}

function lookup(file: string, crop: Crop): CentreImage | undefined {
  const image = images.get(centreFile(file))
  return image ? { image, crop } : undefined
}

/** 导出用的中心贴图：立绘（选了职业才有）、激活金环、静态外环。 */
export function centreImagesFor(className?: string, ascendancy?: string) {
  const art = className ? manifest.classes[className] : undefined
  return {
    portrait: art ? lookup(art.file, (ascendancy && art.ascendancies[ascendancy]) || art.base) : undefined,
    ringStatic: lookup(manifest.ring.file, manifest.ring.static),
    ringActive: lookup(manifest.ring.file, manifest.ring.active),
  }
}