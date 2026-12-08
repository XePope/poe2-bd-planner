import { useCallback, useEffect, useState, type ChangeEvent } from 'react'
import { useGameData } from '../../data/GameDataContext'
import { DocumentError, slotHasContent, stageEntries } from '../../model/document'
import { downloadOfficialBuild, lookupFromGame, readBuildFile } from '../../model/officialBuild'
import { useActiveStage, useBuildStore, type PlannerTab } from '../../store/buildStore'
import { EquipmentTab } from '../equipment/EquipmentTab'
import { OverviewTab } from '../overview/OverviewTab'
import { SkillTab } from '../skills/SkillTab'
import { ClassSwitch } from '../shared/ClassSwitch'
import { Modal } from '../shared/Modal'
import { PassiveTreeTab } from '../tree/PassiveTreeTab'

export function Shell() {
  const [treeMounted, setTreeMounted] = useState(false)
  const doc = useBuildStore((state) => state.doc)
  const tab = useBuildStore((state) => state.tab)
  const setTab = useBuildStore((state) => state.setTab)
  const setStage = useBuildStore((state) => state.setStage)
  const activeStageId = useBuildStore((state) => state.activeStageId)
  const draftAt = useBuildStore((state) => state.draftAt)
  const toast = useBuildStore((state) => state.toast)
  const showToast = useBuildStore((state) => state.showToast)
  const clearToast = useBuildStore((state) => state.clearToast)
  const registry = useBuildStore((state) => state.registry)
  const newBuild = useBuildStore((state) => state.newBuild)
  const openBuild = useBuildStore((state) => state.openBuild)
  const selectBuild = useBuildStore((state) => state.selectBuild)
  const closeBuild = useBuildStore((state) => state.closeBuild)
  const stage = useActiveStage()
  const entries = stage ? stageEntries(doc, stage.id) : undefined
  const { catalog, tree, passiveIds, language, setLanguage, locales } = useGameData()
  const [aboutOpen, setAboutOpen] = useState(true)
  const [mcpPort, setMcpPort] = useState<number | null>(null)

  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return
    let alive = true
    void import('@tauri-apps/api/core').then(({ invoke }) => {
      invoke<number | null>('mcp_port').then((port) => { if (alive) setMcpPort(port) }).catch(() => {})
    })
    return () => { alive = false }
  }, [])

  const requestExport = useCallback(() => {
    downloadOfficialBuild(useBuildStore.getState().doc)
    showToast('已导出 .build')
  }, [showToast])

  useEffect(() => {
    if (!toast) {
      return
    }
    const timer = window.setTimeout(clearToast, 2800)
    return () => window.clearTimeout(timer)
  }, [toast, clearToast])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') {
        return
      }
      event.preventDefault()
      requestExport()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [requestExport])

  const onOpen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }
    try {
      const text = await file.text()
      const loaded = readBuildFile(text, lookupFromGame(tree, passiveIds))
      openBuild(loaded, file.name)
      showToast(`已打开 ${loaded.name}`)
    } catch (error) {
      const message = error instanceof DocumentError ? error.message : '无法读取这个 .build 文件'
      showToast(message, true)
    }
  }

  const tabs: { id: PlannerTab; label: string; count: number }[] = [
    { id: 'overview', label: '概览', count: doc.planner.stages.length },
    {
      id: 'tree',
      label: '天赋',
      count: entries?.passives.length ?? 0,
    },
    { id: 'skills', label: '技能', count: entries?.skills.length ?? 0 },
    {
      id: 'equipment',
      label: '装备',
      count: entries?.slots.filter(slotHasContent).length ?? 0,
    },
  ]

  return (
    <>
      <header className="chrome">
        <div className="chrome-left">
          <h1 className="chrome-title">BD 规划器</h1>
          <button
            type="button"
            className="btn btn-primary"
            onClick={requestExport}
          >
            导出
          </button>
          <label className="btn">
            打开
            <input type="file" accept=".build,application/json,.json" hidden onChange={(event) => { void onOpen(event) }} />
          </label>
          <button type="button" className="btn" onClick={() => { newBuild(); showToast('已新建空白 BD') }}>新建</button>
        </div>
        <div className="chrome-stage">
          <span className="chrome-kicker">角色</span>
          <ClassSwitch variant="chrome" />
          <span className="chrome-kicker">阶段</span>
          <select
            aria-label="当前阶段"
            value={activeStageId}
            onChange={(event) => setStage(event.target.value)}
          >
            {doc.planner.stages.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · Lv{item.level_interval[0]}-{item.level_interval[1]}
              </option>
            ))}
          </select>
        </div>
        <div className="chrome-right">
          <span className={`chrome-save${draftAt ? '' : ' dirty'}`}>
            {draftAt ? '草稿已保存' : '正在保存草稿'}
          </span>
          <select
            aria-label="语言"
            value={locales[language] ? language : 'zh-Hans'}
            onChange={(event) => setLanguage(event.target.value === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans')}
          >
            <option value="zh-Hans">简体</option>
            <option value="zh-Hant">繁体</option>
          </select>
        </div>
      </header>
      <div className="build-bar">
        {registry.builds.map((entry) => (
          <div
            key={entry.id}
            className={`build-chip${entry.id === registry.activeId ? ' active' : ''}`}
          >
            <button
              type="button"
              className="build-chip-name"
              onClick={() => { if (selectBuild(entry.id)) showToast(`已切换到 ${entry.doc.name}`) }}
              title={entry.sourcePath ?? '未保存'}
            >
              {entry.dirty ? '● ' : ''}{entry.doc.name}
            </button>
            {registry.builds.length > 1 ? (
              <button
                type="button"
                className="build-chip-close"
                aria-label={`关闭 ${entry.doc.name}`}
                onClick={() => {
                  if (entry.dirty && !window.confirm(`${entry.doc.name} 尚未导出，关闭后只能从草稿恢复。继续？`)) return
                  closeBuild(entry.id)
                }}
              >
                ×
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <nav className="tabs">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tab-btn${tab === item.id ? ' active' : ''}`}
            onClick={() => {
              setTab(item.id)
              if (item.id === 'tree') {
                setTreeMounted(true)
              }
            }}
          >
            {item.label}
            <span className="count">{item.count}</span>
          </button>
        ))}
      </nav>
      <div className="app-body">
        {tab === 'overview' ? <OverviewTab /> : null}
        {treeMounted ? (
          <div className="tab-slot" style={{ display: tab === 'tree' ? 'flex' : 'none' }}>
            <PassiveTreeTab active={tab === 'tree'} />
          </div>
        ) : null}
        {tab === 'skills' ? <SkillTab catalog={catalog} /> : null}
        {tab === 'equipment' ? <EquipmentTab /> : null}
      </div>
      {toast ? <div className={`toast${toast.error ? ' error' : ''}`}>{toast.message}</div> : null}
      <Modal
        open={aboutOpen}
        title="关于"
        dismissOnOverlay={false}
        onClose={() => setAboutOpen(false)}
        footer={<button type="button" className="btn btn-primary" onClick={() => setAboutOpen(false)}>关闭</button>}
      >
        <p className="about-line">作者：XePope</p>
        <p className="about-line">QQ群：1031411700</p>
        <p className="about-line">版本：0.1</p>
        <p className="about-line">MCP 地址：{mcpPort ? `http://127.0.0.1:${mcpPort}/mcp` : '仅桌面版提供'}</p>
      </Modal>
    </>
  )
}
