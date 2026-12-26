import { describe, expect, it } from 'vitest'
import { readGameCache } from '../data/loadGameData'
import { addSkill, createDefaultDocument, serializeBuild, type BuildDocument } from '../model/document'
import { createRegistry } from '../model/buildRegistry'
import { executeTool, type Envelope, type ToolDeps, type ToolRequest } from './toolRegistry'

function makeDeps() {
  const registry = createRegistry()
  const files = new Map<string, string>()
  const deps: ToolDeps = {
    game: readGameCache(),
    listBuilds: () => registry.builds.map((b) => ({ id: b.id, name: b.doc.name, sourcePath: b.sourcePath, dirty: b.dirty })),
    activeId: () => registry.activeId,
    getDoc: (id) => registry.builds.find((b) => b.id === (id || registry.activeId))?.doc,
    revision: (id) => registry.builds.find((b) => b.id === (id || registry.activeId))?.revision ?? 0,
    getSourcePath: (id) => registry.builds.find((b) => b.id === (id || registry.activeId))?.sourcePath ?? null,
    isDirty: (id) => registry.builds.find((b) => b.id === (id || registry.activeId))?.dirty ?? false,
    mutate: (id, fn) => {
      const entry = registry.builds.find((b) => b.id === id)
      if (!entry) return false
      if (fn(entry.doc) === false) return false
      entry.dirty = true
      entry.revision += 1
      return true
    },
    create: () => {
      const id = `new-${registry.builds.length}`
      registry.builds.push({ id, doc: createDefaultDocument(), sourcePath: null, dirty: false, revision: 0 })
      registry.activeId = id
      return id
    },
    open: (doc, sourcePath) => {
      const id = `open-${registry.builds.length}`
      registry.builds.push({ id, doc, sourcePath, dirty: true, revision: 0 })
      registry.activeId = id
      return id
    },
    select: (id) => {
      if (!registry.builds.some((b) => b.id === id)) return false
      registry.activeId = id
      return true
    },
    close: (id) => {
      if (registry.builds.length <= 1) return false
      registry.builds = registry.builds.filter((b) => b.id !== id)
      if (registry.activeId === id) registry.activeId = registry.builds[0].id
      return true
    },
    markSaved: (id, path) => {
      const entry = registry.builds.find((b) => b.id === id)
      if (entry) { entry.sourcePath = path; entry.dirty = false }
    },
    readFile: async (path) => {
      const text = files.get(path)
      if (text === undefined) throw new Error('FILE_NOT_FOUND')
      return text
    },
    writeFile: async (path, content) => { files.set(path, content) },
    download: () => {},
  }
  return { deps, registry, files }
}

function req(action: string, args: Record<string, unknown> = {}, extra: Partial<ToolRequest> = {}): ToolRequest {
  return { action, args, ...extra }
}

function data<T>(env: Envelope): T {
  expect(env.ok).toBe(true)
  return env.data as T
}

describe('MCP 工具注册表', () => {
  it('未知域与未知 action 返回结构化错误', async () => {
    const { deps } = makeDeps()
    const unknown = await executeTool('nope', req('x'), deps)
    expect(unknown.error?.code).toBe('INVALID_ARG')
    const bad = await executeTool('build', req('nope'), deps)
    expect(bad.error?.code).toBe('INVALID_ARG')
  })

  it('build.describe / build.list 返回结构信息', async () => {
    const { deps } = makeDeps()
    const described = data<{ name: string; stages: unknown[] }>(await executeTool('build', req('describe'), deps))
    expect(described.stages).toHaveLength(3)
    expect(data<{ builds: unknown[] }>(await executeTool('build', req('list'), deps)).builds).toHaveLength(1)
  })

  it('build.new 需要 confirm，save 只接受 .build', async () => {
    const { deps, registry } = makeDeps()
    expect((await executeTool('build', req('new'), deps)).error?.code).toBe('CONFIRM_REQUIRED')
    const created = await executeTool('build', req('new', {}, { confirm: true }), deps)
    expect(created.ok).toBe(true)
    expect(registry.builds).toHaveLength(2)
    const badSave = await executeTool('build', req('save', { path: 'a.txt' }), deps)
    expect(badSave.error?.code).toBe('INVALID_ARG')
  })

  it('build.save 走 serializeBuild 并可被 build.open 读回', async () => {
    const { deps, files } = makeDeps()
    await executeTool('info', req('set', { name: '回归 BD' }), deps)
    const buildId = deps.activeId()
    const saved = await executeTool('build', req('save', { path: 'D:/a.build' }), deps)
    expect(saved.ok).toBe(true)
    expect(JSON.parse(files.get('D:/a.build') ?? '{}')).toHaveProperty('name', '回归 BD')
    files.set('D:/b.build', files.get('D:/a.build') ?? '')
    const opened = await executeTool('build', req('open', { path: 'D:/b.build' }, { confirm: true }), deps)
    expect(opened.ok).toBe(true)
    expect(data<{ name: string }>(opened).name).toBe('回归 BD')
    expect(deps.activeId()).not.toBe(buildId)
  })

  it('build.export 的 stage 模式按阶段写出 N 个文件，dry_run 不落盘', async () => {
    const { deps, files } = makeDeps()
    const doc = deps.getDoc(null)!
    addSkill(doc, doc.planner.stages[0].id, 'Metadata/Items/Gems/SkillGemFireball')

    const dry = await executeTool('build', req('export', { mode: 'stage', dir: 'D:/out' }, { dry_run: true }), deps)
    expect(dry.ok).toBe(true)
    expect(files.size).toBe(0)

    const exported = await executeTool('build', req('export', { mode: 'stage', dir: 'D:/out' }), deps)
    expect(exported.ok).toBe(true)
    const payload = data<{ files: Array<{ file: string; stage_id: string }>; written: boolean }>(exported)
    expect(payload.files).toHaveLength(3)
    expect(payload.written).toBe(true)
    expect(files.size).toBe(3)
    const firstPath = 'D:/out/未命名 BD - 开荒 Lv1-20.build'
    expect(files.has(firstPath)).toBe(true)
    const parsed = JSON.parse(files.get(firstPath) ?? '{}') as {
      skills: Array<{ id: string; level_interval?: [number, number] }>
    }
    expect(parsed.skills).toHaveLength(1)
    expect(parsed.skills[0]).toMatchObject({ id: 'Metadata/Items/Gems/SkillGemFireball' })
    expect(parsed.skills[0]).not.toHaveProperty('level_interval')
  })

  it('info 写入与校验：set_class 需 confirm', async () => {
    const { deps } = makeDeps()
    expect((await executeTool('info', req('set_class', { class: 'Witch' }), deps)).error?.code).toBe('CONFIRM_REQUIRED')
    const result = await executeTool('info', req('set_class', { class: 'Witch' }, { confirm: true }), deps)
    expect(result.ok).toBe(true)
    expect((data<{ class: string }>(await executeTool('info', req('get'), deps))).class).toBe('Witch')
  })

  it('stage 增删改与最后一个阶段保护', async () => {
    const { deps } = makeDeps()
    const stages = data<{ stages: Array<{ id: string }> }>(await executeTool('stage', req('list'), deps)).stages
    expect((await executeTool('stage', req('delete', { stage_id: stages[0].id }, { confirm: true }), deps)).ok).toBe(true)
    const remaining = data<{ stages: Array<{ id: string }> }>(await executeTool('stage', req('list'), deps)).stages
    expect(remaining).toHaveLength(2)
    const added = await executeTool('stage', req('add'), deps)
    expect(added.ok).toBe(true)
    expect((await executeTool('stage', req('patch', { stage_id: 'nope', name: 'x' }), deps)).error?.code).toBe('STAGE_NOT_FOUND')
    expect((await executeTool('stage', req('patch', { stage_id: remaining[0].id, level_interval: [0, 200] }), deps)).error?.code).toBe('INVALID_ARG')
  })

  it('skill 的 gem id 必须来自 catalog 查询', async () => {
    const { deps } = makeDeps()
    const fake = await executeTool('skill', req('add', { gem_id: 'NotARealGem' }), deps)
    expect(fake.error?.code).toBe('GEM_NOT_FOUND')
    const gems = data<{ items: Array<{ id: string; kind: string }> }>(
      await executeTool('catalog', req('gems', { query: '火', limit: 5 }), deps),
    )
    expect(gems.items).toBeTruthy()
    const support = gems.items.find((g) => g.kind === 'support')
    if (support) {
      const wrong = await executeTool('skill', req('add', { gem_id: support.id }), deps)
      expect(wrong.error?.code).toBe('GEM_KIND_MISMATCH')
    }
  })

  it('catalog 双语输出标记繁体回退', async () => {
    const { deps } = makeDeps()
    const page = data<{ items: Array<{ name: string; nameHant: string | null; hantFallback: boolean }> }>(
      await executeTool('catalog', req('gems', { limit: 3 }), deps),
    )
    expect(page.items).toHaveLength(3)
    for (const item of page.items) {
      expect(typeof item.hantFallback).toBe('boolean')
      if (item.hantFallback) expect(item.nameHant).toBeNull()
    }
  })

  it('expected_revision 不匹配返回 STALE_REVISION', async () => {
    const { deps } = makeDeps()
    const stale = await executeTool('info', req('set', { name: 'x' }, { expected_revision: 999 }), deps)
    expect(stale.error?.code).toBe('STALE_REVISION')
    const env = await executeTool('info', req('set', { name: 'x' }, { dry_run: true }), deps)
    expect(env.ok).toBe(true)
    expect((data<{ name: string }>(await executeTool('info', req('get'), deps))).name).not.toBe('x')
  })

  it('passive.search 用 passive id 返回双语节点', async () => {
    const { deps } = makeDeps()
    const page = data<{ items: Array<{ passive_id: string; name: string; nameHant: string | null }> }>(
      await executeTool('passive', req('search', { query: '感电', limit: 5 }), deps),
    )
    expect(page.items.length).toBeGreaterThan(0)
    expect(page.items[0].passive_id).toBeTruthy()
  })

  it('equipment.set 校验槽位，catalog.slots 列出可写标记', async () => {
    const { deps } = makeDeps()
    const bad = await executeTool('equipment', req('set', { inventory_id: 'nope', unique_name: 'x' }), deps)
    expect(bad.error?.code).toBe('INVALID_ARG')
    const unwritable = await executeTool('equipment', req('set', { inventory_id: 'flask2', unique_name: 'x' }), deps)
    expect(unwritable.error?.code).toBe('INVALID_ARG')
    const slots = data<{ slots: Array<{ id: string; writable: boolean }> }>(
      await executeTool('catalog', req('slots'), deps),
    )
    expect(slots.slots.some((slot) => slot.id === 'weapon1' && slot.writable)).toBe(true)
  })

  it('build.validate 报告未收录宝石 id', async () => {
    const { deps, registry } = makeDeps()
    registry.builds[0].doc.skills.push({ id: 'FakeGem' })
    const result = data<{ issues: Array<{ path: string; issues: string[] }> }>(
      await executeTool('build', req('validate'), deps),
    )
    expect(result.issues.some((issue) => issue.issues.includes('GEM_NOT_FOUND'))).toBe(true)
  })

  it('guard 失败不提交：revision 与 dirty 保持不变', async () => {
    const { deps } = makeDeps()
    const before = deps.revision(null)
    expect(before).toBe(0)

    // 未知宝石被 requireGem 拒绝：mutate 收到 false，不应产生一次提交。
    const bad = await executeTool('skill', req('add', { gem_id: 'NotARealGem' }), deps)
    expect(bad.error?.code).toBe('GEM_NOT_FOUND')
    expect(deps.revision(null)).toBe(before)
    expect(deps.isDirty(null)).toBe(false)

    // 成功写入则恰好递增一次。
    const gems = data<{ items: Array<{ id: string; kind: string }> }>(
      await executeTool('catalog', req('gems', { limit: 0 }), deps),
    )
    const main = gems.items.find((g) => g.kind === 'active')
    expect(main).toBeTruthy()
    const ok = await executeTool('skill', req('add', { gem_id: main!.id }), deps)
    expect(ok.ok).toBe(true)
    expect(deps.revision(null)).toBe(before + 1)
    expect(deps.isDirty(null)).toBe(true)
  })

  it('serializeBuild 产物仍是标准 .build 字段', () => {
    const doc: BuildDocument = createDefaultDocument()
    doc.passives.push({ id: 'dexterity46', planner_stage_id: doc.planner.stages[0].id })
    doc.skills.push({ id: 'Metadata/Items/Gems/SkillGemFireball', planner_stage_id: doc.planner.stages[0].id })
    const file = serializeBuild(doc)
    expect(file).toHaveProperty('name')
    expect(file).toHaveProperty('passives')
    expect(file).toHaveProperty('skills')
  })
})
