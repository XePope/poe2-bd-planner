import { fileNameFromTitle, serializeBuild, serializeStageBuilds, type BuildDocument } from './document'

/**
 * 文件读写策略：网页与桌面对「打开 / 保存」有本质差异——
 * 浏览器拿不到完整路径、只能下载；桌面能拿完整路径，才能「打开哪、保存回哪」。
 * 用策略模式把两条路径解耦，工厂按运行环境选实现。
 */
export type SaveResult = 'saved' | 'cancelled' | 'downloaded'

export interface OpenedBuild {
  text: string
  /** 仅文件名，用于标题与去重。 */
  name: string
  /** 桌面为完整路径；网页为 null。 */
  path: string | null
}

export interface StageExportOutcome {
  result: SaveResult
  count: number
  /** 桌面端为所选目录；网页端为 null。 */
  dir: string | null
}

export interface FileIo {
  /** 打开一个 .build，返回文本与路径；取消返回 null。 */
  openBuild(): Promise<OpenedBuild | null>
  /** 保存：桌面写回 path（没有则弹框）；网页下载。 */
  saveBuild(doc: BuildDocument, path: string | null): Promise<{ result: SaveResult; path: string | null }>
  /** 按阶段拆成 N 个 .build：桌面选目录后写入，网页逐个下载。 */
  exportStageBuilds(doc: BuildDocument): Promise<StageExportOutcome>
}

function readViaFileInput(): Promise<{ text: string; name: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.build,application/json,.json'
    let settled = false
    const done = (value: { text: string; name: string } | null) => {
      if (settled) return
      settled = true
      window.removeEventListener('focus', onWindowFocus)
      resolve(value)
    }
    // 老内核没有 cancel 事件：窗口重新聚焦且未选择时，视为取消。
    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled && input.files && input.files.length === 0) done(null)
      }, 400)
    }
    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      if (!file) {
        done(null)
        return
      }
      done({ text: await file.text(), name: file.name })
    })
    input.addEventListener('cancel', () => done(null))
    window.addEventListener('focus', onWindowFocus)
    input.click()
  })
}

const webFileIo: FileIo = {
  async openBuild() {
    const picked = await readViaFileInput()
    if (!picked) return null
    return { text: picked.text, name: picked.name, path: null }
  },
  async saveBuild(doc) {
    const file = serializeBuild(doc)
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileNameFromTitle(doc.name)
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return { result: 'downloaded', path: null }
  },
  async exportStageBuilds(doc) {
    const builds = serializeStageBuilds(doc)
    for (const item of builds) {
      const blob = new Blob([JSON.stringify(item.file, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = item.fileName
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
    return { result: 'downloaded', count: builds.length, dir: null }
  },
}

const desktopFileIo: FileIo = {
  async openBuild() {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const { invoke } = await import('@tauri-apps/api/core')
    const path = await open({ multiple: false, directory: false, filters: [{ name: 'Build', extensions: ['build'] }] })
    if (typeof path !== 'string' || !path) return null
    const text = await invoke<string>('mcp_read_file', { path })
    const name = path.split(/[\\/]/).pop() ?? path
    return { text, name, path }
  },
  async saveBuild(doc, path) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { invoke } = await import('@tauri-apps/api/core')
    const content = JSON.stringify(serializeBuild(doc), null, 2)
    let target = path
    if (!target) {
      target = await save({ defaultPath: fileNameFromTitle(doc.name), filters: [{ name: 'Build', extensions: ['build'] }] })
      if (typeof target !== 'string' || !target) return { result: 'cancelled', path: null }
    }
    await invoke('mcp_write_file', { path: target, content })
    return { result: 'saved', path: target }
  },
  async exportStageBuilds(doc) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const { invoke } = await import('@tauri-apps/api/core')
    const dir = await open({ multiple: false, directory: true, title: '选择按阶段导出的文件夹' })
    if (typeof dir !== 'string' || !dir) return { result: 'cancelled', count: 0, dir: null }
    const builds = serializeStageBuilds(doc)
    const sep = dir.includes('\\') ? '\\' : '/'
    const base = dir.endsWith('\\') || dir.endsWith('/') ? dir : `${dir}${sep}`
    for (const item of builds) {
      await invoke('mcp_write_file', {
        path: `${base}${item.fileName}`,
        content: JSON.stringify(item.file, null, 2),
      })
    }
    return { result: 'saved', count: builds.length, dir }
  },
}

export function createFileIo(): FileIo {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window ? desktopFileIo : webFileIo
}
