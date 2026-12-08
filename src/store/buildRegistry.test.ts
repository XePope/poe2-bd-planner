import { describe, expect, it } from 'vitest'
import { createRegistry, findEntry, parseRegistry, readRegistry, writeRegistry } from '../model/buildRegistry'
import { createDefaultDocument } from '../model/document'

describe('buildRegistry', () => {
  it('createRegistry 生成唯一 id 与默认 revision', () => {
    const a = createRegistry()
    const b = createRegistry()
    expect(a.activeId).not.toBe(b.activeId)
    expect(a.builds[0].revision).toBe(0)
  })

  it('parseRegistry 拒绝坏结构并补齐 revision', () => {
    expect(parseRegistry({ builds: [] })).toBeNull()
    expect(parseRegistry({ builds: [{ id: 'x' }] })).toBeNull()
    const parsed = parseRegistry({
      activeId: 'x',
      builds: [{ id: 'x', doc: createDefaultDocument(), sourcePath: null, dirty: false }],
    })
    expect(parsed?.builds[0].revision).toBe(0)
  })

  it('parseRegistry 保留合法 activeId，否则退回首个', () => {
    const doc = createDefaultDocument()
    const parsed = parseRegistry({
      activeId: 'missing',
      builds: [{ id: 'a', doc, sourcePath: null, dirty: false, revision: 2 }],
    })
    expect(parsed?.activeId).toBe('a')
    expect(parsed?.builds[0].revision).toBe(2)
  })

  it('findEntry 支持省略 id 时返回激活项', () => {
    const registry = createRegistry()
    expect(findEntry(registry)?.id).toBe(registry.activeId)
    expect(findEntry(registry, 'nope')).toBeUndefined()
  })

  it('读写 roundtrip（localStorage mock）', () => {
    const store = new Map<string, string>()
    const original = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value) },
        removeItem: (key: string) => { store.delete(key) },
      },
    })
    try {
      const registry = createRegistry()
      registry.builds[0].doc.name = '测试 BD'
      writeRegistry(registry)
      const result = readRegistry()
      expect(result.builds[0].doc.name).toBe('测试 BD')
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original })
    }
  })
})
