import { readGameCache } from '../data/loadGameData'
import {
  DRAFT_KEY,
  DocumentError,
  createDefaultDocument,
  fileNameFromTitle,
  lookupFromGame,
  normalizeDocument,
  serializeBuild,
  serializeStageBuilds,
  type BuildDocument,
  type BuildLookup,
} from './document'

export { lookupFromGame }
export type { BuildLookup }

export function readBuildFile(text: string, lookup: BuildLookup = lookupFromGame(
  readGameCache().tree,
  readGameCache().passiveIds,
)): BuildDocument {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new DocumentError('文件不是 JSON')
  }
  return normalizeDocument(parsed, lookup)
}

export function readDraft(): BuildDocument {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) {
      return createDefaultDocument()
    }
    const data = readGameCache()
    return normalizeDocument(JSON.parse(raw) as unknown, lookupFromGame(data.tree, data.passiveIds))
  } catch {
    return createDefaultDocument()
  }
}

export function downloadOfficialBuild(doc: BuildDocument): void {
  const file = serializeBuild(doc)
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = fileNameFromTitle(doc.name)
  link.click()
  URL.revokeObjectURL(link.href)
}

export function downloadStageBuilds(doc: BuildDocument): void {
  for (const item of serializeStageBuilds(doc)) {
    const blob = new Blob([JSON.stringify(item.file, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = item.fileName
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}
