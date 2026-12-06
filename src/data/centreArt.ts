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
