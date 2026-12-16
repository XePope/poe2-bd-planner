/**
 * 数据源登记：国际服与国服客户端的位置，以及国服开关。
 *
 * 游戏更新通常先国际服、后国服。国服未同步时把 `CN_ENABLED` 置为 false：
 * 简体抽取会整体跳过，繁体/英文照常；前端简体入口自动退化到繁体，不需要改其他脚本。
 * 换机器或重装客户端时，只改这里的路径。
 *
 * 文档一律用「国际服客户端」「国服客户端」代称，不写本机路径。
 */
import { readdirSync } from 'node:fs'
import path from 'node:path'

/** 国际服独立客户端 Content.ggpk。 */
export const GGPK_PATH = 'D:/Applications/poe2/Content.ggpk'

/** 国服 WeGame 库根目录，以及客户端目录名里的固定标记。 */
export const CN_CLIENT_ROOT = 'D:/WeGameApps/rail_apps'
export const CN_CLIENT_MARKER = '2002052'

/** 国服开关：false 时简体抽取跳过，繁体/英文照常。 */
export const CN_ENABLED = true

/** 在 WeGame 库里定位国服客户端目录。 */
export function chineseClientDir() {
  const name = readdirSync(CN_CLIENT_ROOT).find((entry) => entry.includes(CN_CLIENT_MARKER))
  if (!name) {
    throw new Error(`没有找到国服目录 ${CN_CLIENT_ROOT}/*${CN_CLIENT_MARKER}*`)
  }
  return path.join(CN_CLIENT_ROOT, name)
}
