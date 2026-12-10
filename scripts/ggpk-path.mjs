/**
 * 本机客户端路径：换机器或重装客户端时，只改这个文件中的初始值。
 * 文档一律用「国际服客户端」和「国服客户端」代称，不写具体路径。
 */
import { readdirSync } from 'node:fs'
import path from 'node:path'

/** 国际服独立客户端 Content.ggpk。 */
export const GGPK_PATH = 'D:/Applications/poe2/Content.ggpk'

/** 国服 WeGame 库根目录，以及客户端目录名里的固定标记。 */
export const CN_CLIENT_ROOT = 'D:/WeGameApps/rail_apps'
export const CN_CLIENT_MARKER = '2002052'

/** 在 WeGame 库里定位国服客户端目录。 */
export function chineseClientDir() {
  const name = readdirSync(CN_CLIENT_ROOT).find((entry) => entry.includes(CN_CLIENT_MARKER))
  if (!name) {
    throw new Error(`没有找到国服目录 ${CN_CLIENT_ROOT}/*${CN_CLIENT_MARKER}*`)
  }
  return path.join(CN_CLIENT_ROOT, name)
}
