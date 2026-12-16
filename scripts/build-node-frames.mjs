/**
 * 从本机国际服客户端的 GGPK 解出 24 张官方天赋节点边框。
 *
 *   npm run frames
 *   npm run frames -- --force
 *
 * dat 表登记的节点外框 art key 与 Bundles2 内的实际路径差一段目录：
 * dat 是 `Art/2DArt/UIImages/InGame/...`，实际文件在
 * `Art/Textures/Interface/2D/2DArt/UIImages/InGame/...`。
 * 每张边框是独立 DDS，直接解码成 PNG 写到 data/icons/official/frame，
 * 文件名与 tree-react 的 frameKeyFor 返回值一致。
 */
import { mkdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { decodeDds, encodePng } from '@poe2-toolkit/ggpk'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH } from './ggpk-path.mjs'

const root = process.cwd()
const outDir = path.join(root, 'data', 'icons', 'official', 'frame')
const prefix = 'Art/Textures/Interface/2D/2DArt/UIImages/InGame/'

const frames = {
  PSSkillFrame: 'passiveskillscreenpassiveframenormal',
  PSSkillFrameActive: 'passiveskillscreenpassiveframeactive',
  PSSkillFrameHighlighted: 'passiveskillscreenpassiveframecanallocatealt',
  NotableFrameUnallocated: 'passiveskillscreennotableframenormal',
  NotableFrameCanAllocate: 'passiveskillscreennotableframecanallocate',
  NotableFrameAllocated: 'passiveskillscreennotableframeactive',
  KeystoneFrameUnallocated: 'passiveskillscreenkeystoneframenormal',
  KeystoneFrameCanAllocate: 'passiveskillscreenkeystoneframecanallocate',
  KeystoneFrameAllocated: 'passiveskillscreenkeystoneframeactive',
  JewelFrameUnallocated: 'passiveskillscreenjewelsocketnormal',
  JewelFrameCanAllocate: 'passiveskillscreenjewelsocketcanallocate',
  JewelFrameAllocated: 'passiveskillscreenjewelsocketactive',
  AscendancyFrameNormalUnallocated: 'passiveskillscreenascendancyframesmallnormal',
  AscendancyFrameNormalCanAllocate: 'passiveskillscreenascendancyframesmallcanallocate',
  AscendancyFrameNormalAllocated: 'passiveskillscreenascendancyframesmallallocated',
  AscendancyFrameNormalBacking: 'passiveskillscreenascendancyframesmallbacking',
  AscendancyFrameNotableUnallocated: 'passiveskillscreenascendancyframelargenormal',
  AscendancyFrameNotableCanAllocate: 'passiveskillscreenascendancyframelargecanallocate',
  AscendancyFrameNotableAllocated: 'passiveskillscreenascendancyframelargeallocated',
  AscendancyFrameNotableBacking: 'passiveskillscreenascendancyframelargebacking',
  AscendancyStartNode: 'passiveskillscreenstartnodebackgroundinactive',
  JewelSocketAltNormal: 'passiveskillscreenjewelsocketnormalalt',
  JewelSocketAltCanAllocate: 'passiveskillscreenjewelsocketcanallocatealt',
  JewelSocketAltActive: 'passiveskillscreenjewelsocketactivealt',
}

const force = process.argv.includes('--force')

async function fileReady(file) {
  try {
    const info = await stat(file)
    return info.isFile() && info.size >= 100
  } catch {
    return false
  }
}

/**
 * 把图片里非透明内容的中心对齐到画布几何中心。
 *
 * 客户端 DDS 里的边框普遍带一圈不对称的透明留白（左侧/上方偏多），
 * 直接按几何中心贴到节点上，可见边框会比 hover 判定圆偏左上约 5~6px。
 * 这里在提取阶段平移内容，保证之后所有用到边框的地方都和圆心对齐。
 */
function centreContent(image) {
  const { width, height, rgba } = image
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = rgba[(y * width + x) * 4 + 3]
      if (alpha <= 8) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX) return image
  const contentCx = (minX + maxX) / 2
  const contentCy = (minY + maxY) / 2
  const dx = Math.round(width / 2 - contentCx)
  const dy = Math.round(height / 2 - contentCy)
  if (dx === 0 && dy === 0) return image

  const out = new Uint8Array(rgba.length)
  for (let y = 0; y < height; y += 1) {
    const srcY = y - dy
    for (let x = 0; x < width; x += 1) {
      const srcX = x - dx
      const dst = (y * width + x) * 4
      if (srcX < 0 || srcX >= width || srcY < 0 || srcY >= height) {
        out[dst + 3] = 0
        continue
      }
      const src = (srcY * width + srcX) * 4
      out[dst] = rgba[src]
      out[dst + 1] = rgba[src + 1]
      out[dst + 2] = rgba[src + 2]
      out[dst + 3] = rgba[src + 3]
    }
  }
  return { ...image, rgba: out }
}

async function writeImage(target, image) {
  await mkdir(path.dirname(target), { recursive: true })
  const centred = centreContent(image)
  const temp = `${target}.tmp`
  await writeFile(temp, encodePng(centred.width, centred.height, centred.rgba))
  await rename(temp, target)
}

console.log(`客户端：${GGPK_PATH}`)
const opened = await openGgpkLoader(GGPK_PATH)
let done = 0
let skipped = 0
let failed = 0
try {
  await mkdir(outDir, { recursive: true })
  for (const [key, name] of Object.entries(frames)) {
    const target = path.join(outDir, `${key}.png`)
    if (!force && await fileReady(target)) {
      skipped += 1
      continue
    }
    try {
      const bytes = await opened.loader.getFileContents(prefix + name + '.dds')
      const image = decodeDds(bytes)
      await writeImage(target, image)
      done += 1
    } catch (error) {
      failed += 1
      console.error(`  ${key}: ${error.message}`)
    }
  }
  console.log(`节点边框 ${Object.keys(frames).length} 张：写入 ${done}，跳过 ${skipped}，失败 ${failed}`)
  if (failed) process.exitCode = 1
} finally {
  opened.close()
}
