import { DRAFT_KEY, createDefaultDocument, type BuildDocument } from './document'

export const REGISTRY_KEY = 'poe2-bd-planner:registry'

/** 多文档容器只存在于内存与 localStorage，不影响导出的 .build 官方格式。 */
export interface BuildEntry {
  id: string
  doc: BuildDocument
  sourcePath: string | null
  dirty: boolean
  /** 乐观锁版本号，每次编辑动作递增；agent 带上 expected_revision 防止写错对象。 */
  revision: number
}

export interface BuildRegistry {
  activeId: string
  builds: BuildEntry[]
}

let counter = 0

export function newBuildId(): string {
  counter += 1
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10)
  return `b${Date.now().toString(36)}${counter.toString(36)}${random}`
}

export function createRegistry(): BuildRegistry {
  const id = newBuildId()
  return {
    activeId: id,
    builds: [{ id, doc: createDefaultDocument(), sourcePath: null, dirty: false, revision: 0 }],
  }
}

function isEntry(value: unknown): value is BuildEntry {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return typeof row.id === 'string' && !!row.doc && typeof row.doc === 'object'
}

/** 解析落盘容器；结构不合法时退回空容器而不是抛错。 */
export function parseRegistry(value: unknown): BuildRegistry | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (!Array.isArray(row.builds) || !row.builds.every(isEntry)) return null
  const builds = row.builds.map((entry) => ({
    id: entry.id,
    doc: entry.doc,
    sourcePath: typeof entry.sourcePath === 'string' ? entry.sourcePath : null,
    dirty: entry.dirty === true,
    revision: typeof entry.revision === 'number' && Number.isFinite(entry.revision) ? entry.revision : 0,
  }))
  if (!builds.length) return null
  const activeId = typeof row.activeId === 'string' && builds.some((b) => b.id === row.activeId)
    ? row.activeId
    : builds[0].id
  return { activeId, builds }
}

/**
 * 读容器。旧版单草稿键迁移为首个标签；迁移后写回新键但保留旧键，
 * 避免用户在新逻辑被回退时丢失草稿。
 */
export function readRegistry(): BuildRegistry {
  try {
    const raw = localStorage.getItem(REGISTRY_KEY)
    if (raw) {
      const parsed = parseRegistry(JSON.parse(raw) as unknown)
      if (parsed) return parsed
    }
    const legacy = localStorage.getItem(DRAFT_KEY)
    if (legacy) {
      const doc = JSON.parse(legacy) as BuildDocument
      if (doc && typeof doc === 'object' && doc.planner) {
        const registry = createRegistry()
        registry.builds[0].doc = doc
        registry.builds[0].dirty = true
        writeRegistry(registry)
        return registry
      }
    }
  } catch {
    // 落到空容器。
  }
  return createRegistry()
}

export function writeRegistry(registry: BuildRegistry): void {
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry))
  } catch {
    // 存储不可用时不阻断编辑。
  }
}

export function findEntry(registry: BuildRegistry, id?: string | null): BuildEntry | undefined {
  if (!id) return registry.builds.find((entry) => entry.id === registry.activeId)
  return registry.builds.find((entry) => entry.id === id)
}

export function activeEntry(registry: BuildRegistry): BuildEntry {
  return registry.builds.find((entry) => entry.id === registry.activeId) ?? registry.builds[0]
}
