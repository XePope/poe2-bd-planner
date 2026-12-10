import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultDocument } from '../model/document'
import { useBuildStore } from './buildStore'

describe('多文档 store', () => {
  beforeEach(() => {
    const store = useBuildStore.getState()
    while (store.listBuilds().length > 1) {
      store.closeBuild(store.listBuilds()[store.listBuilds().length - 1].id)
    }
    useBuildStore.getState().replaceDocument(createDefaultDocument())
  })

  it('新增 build 不覆盖已有 build，切换后各自独立', () => {
    const first = useBuildStore.getState().registry.activeId
    useBuildStore.getState().patchMeta({ name: '第一份' })
    const second = useBuildStore.getState().newBuild()
    expect(second).not.toBe(first)
    expect(useBuildStore.getState().listBuilds()).toHaveLength(2)

    useBuildStore.getState().patchMeta({ name: '第二份' })
    expect(useBuildStore.getState().doc.name).toBe('第二份')
    expect(useBuildStore.getState().selectBuild(first)).toBe(true)
    expect(useBuildStore.getState().doc.name).toBe('第一份')
  })

  it('同路径打开复用已有标签而不重复新建', () => {
    const doc = createDefaultDocument()
    doc.name = '来自文件'
    const id = useBuildStore.getState().openBuild(doc, 'D:/builds/a.build')
    const again = useBuildStore.getState().openBuild(doc, 'D:/builds/a.build')
    expect(again).toBe(id)
    expect(useBuildStore.getState().listBuilds()).toHaveLength(2)
  })

  it('编辑递增当前 build 的 revision，切换不影响其他 build', () => {
    const first = useBuildStore.getState().registry.activeId
    const before = useBuildStore.getState().buildRevision(first)
    useBuildStore.getState().patchMeta({ name: '改名' })
    expect(useBuildStore.getState().buildRevision(first)).toBe(before + 1)

    const second = useBuildStore.getState().newBuild()
    expect(useBuildStore.getState().buildRevision(second)).toBe(0)
    expect(useBuildStore.getState().buildRevision(first)).toBe(before + 1)
  })

  it('applyToBuild 可改非激活 build', () => {
    const first = useBuildStore.getState().registry.activeId
    useBuildStore.getState().newBuild()
    expect(useBuildStore.getState().applyToBuild(first, (doc) => { doc.name = '后台改名' })).toBe(true)
    expect(useBuildStore.getState().doc.name).not.toBe('后台改名')
    expect(useBuildStore.getState().selectBuild(first)).toBe(true)
    expect(useBuildStore.getState().doc.name).toBe('后台改名')
  })

  it('UI 编辑走 guard：校验失败不递增 revision，也不标脏', () => {
    const first = useBuildStore.getState().registry.activeId
    const before = useBuildStore.getState().buildRevision(first)
    useBuildStore.getState().markSaved(first, 'D:/builds/a.build')

    // 不存在的阶段：requireStage 拒绝。
    useBuildStore.getState().patchStage('missing', { name: 'x' })
    expect(useBuildStore.getState().buildRevision(first)).toBe(before)
    expect(useBuildStore.getState().listBuilds().find((b) => b.id === first)?.dirty).toBe(false)

    // 删到只剩一个阶段后，再删被 requireLastStage 拒绝，revision 不变。
    let stages = useBuildStore.getState().doc.planner.stages
    while (stages.length > 1) {
      useBuildStore.getState().deleteStage(stages[0].id)
      stages = useBuildStore.getState().doc.planner.stages
    }
    const atOne = useBuildStore.getState().buildRevision(first)
    useBuildStore.getState().deleteStage(stages[0].id)
    expect(useBuildStore.getState().doc.planner.stages).toHaveLength(1)
    expect(useBuildStore.getState().buildRevision(first)).toBe(atOne)
  })

  it('关闭最后一个 build 被拒绝', () => {
    const only = useBuildStore.getState().registry.activeId
    expect(useBuildStore.getState().closeBuild(only)).toBe(false)
    expect(useBuildStore.getState().listBuilds()).toHaveLength(1)
  })
})
