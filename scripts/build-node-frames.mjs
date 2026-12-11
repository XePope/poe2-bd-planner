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

async function writeImage(target, image) {
  await mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.tmp`
  await writeFile(temp, encodePng(image.width, image.height, image.rgba))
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
