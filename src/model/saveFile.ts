/**
 * 把 Blob 交给浏览器落盘。
 *
 * 优先用 File System Access API（Chrome / Edge / WebView2 都支持）：
 * 直接 `showSaveFilePicker` 选位置 + `createWritable` 流式写入，中间不经过
 * data URL 和 `<a download>` 那一套，大图（2600×1700 的 PNG 有几 MB）更稳。
 * 拿不到 API 或被拒绝时退回 `<a download>`，行为与以前一致。
 */
export type SaveOutcome = 'saved' | 'cancelled' | 'downloaded'

type PickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName?: string
    types?: { description?: string; accept: Record<string, string[]> }[]
  }) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>
}

export async function saveBlob(blob: Blob, fileName: string, accept: Record<string, string[]>): Promise<SaveOutcome> {
  const picker = (window as PickerWindow).showSaveFilePicker
  if (typeof picker === 'function') {
    try {
      const handle = await picker({ suggestedName: fileName, types: [{ accept }] })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      return 'saved'
    } catch (error) {
      if ((error as DOMException | undefined)?.name === 'AbortError') {
        return 'cancelled'
      }
      // 权限被拒、非安全上下文、Tauri 里协议不认等情况都退回下载。
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}