/** 官方美术路径映射到本地图标缓存。图标由 `npm run icons` 从客户端 GGPK 提取成 PNG。 */

/** 页面使用的同源地址：浏览器不直接读客户端文件，也不跨域请求图片。 */
export function localIconUrl(input: string | null | undefined): string | null {
  const art = officialArtPath(input)
  if (!art) {
    return null
  }
  const base = import.meta.env.BASE_URL || './'
  return `${base}icons/${asPng(art)}`
}

function officialArtPath(input: string | null | undefined): string {
  if (!input) {
    return ''
  }
  let path = input.trim().replace(/\\/g, '/')
  const hash = path.indexOf('#')
  if (hash >= 0) {
    path = path.slice(0, hash)
  }
  const query = path.indexOf('?')
  if (query >= 0) {
    path = path.slice(0, query)
  }
  path = path.replace(/^\/+/, '')
  if (!path.startsWith('Art/') || path.includes('..')) {
    return ''
  }
  return path
}

function asPng(path: string): string {
  return /\.(png|dds|jpe?g|webp)$/i.test(path) ? path.replace(/\.(png|dds|jpe?g|webp)$/i, '.png') : `${path}.png`
}
