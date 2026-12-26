import { useCallback, useEffect, useState } from 'react'
import { useGameData } from '../../data/GameDataContext'
import { DocumentError, slotHasContent, stageEntries } from '../../model/document'
import { createFileIo } from '../../model/fileIo'
import { lookupFromGame, readBuildFile } from '../../model/officialBuild'
import { useActiveStage, useBuildStore, type PlannerTab } from '../../store/buildStore'
import { EquipmentTab } from '../equipment/EquipmentTab'
import { OverviewTab } from '../overview/OverviewTab'
import { SkillTab } from '../skills/SkillTab'
import { ClassSwitch } from '../shared/ClassSwitch'
import { Modal } from '../shared/Modal'
import { PassiveTreeTab } from '../tree/PassiveTreeTab'

function buildLaunchPrompt(mcpPort: number | null): string {
  const endpoint = mcpPort
    ? `http://127.0.0.1:${mcpPort}/mcp`
    : 'http://127.0.0.1:<端口>/mcp（在桌面版「关于」窗口查看实际端口，取 17832–17842 段内第一个可用）'
  return `【任务】我本机运行着「PoE2 BD 规划器」桌面工具，它把 BD 编辑能力以本地服务形式暴露。请把它当作一个可调用的能力，完成下面的任务。

【本地服务能力】
- 地址：${endpoint}
- 协议：JSON-RPC 2.0 over HTTP。它遵循 MCP 协议，但你不必按 MCP 方式配置连接——直接用 HTTP POST 发送 JSON-RPC 请求即可。
- 限制：只监听 127.0.0.1，必须由本机的你调用。先发 initialize，再发 tools/list 获取工具清单；若端口不通，在 17832–17842 内逐个尝试。
- 能力范围：7 个域工具——build（新建/打开/保存/导出/校验 BD）、info（名称/职业/升华）、stage（阶段）、passive（天赋）、skill（技能与辅助宝石）、equipment（装备槽位）、catalog（游戏数据查询；所有宝石与天赋 id 必须从这里查，禁止凭记忆写）。每个工具用 action 参数选具体操作。
- 内置提示词：用 prompts/get 取 build-format-guide（.build 字段格式）、tool-usage-guide（参数与错误码）、web-to-build-workflow（网页转 BD 的流程与原则），动手前先读完。

【执行要求】
1. 尽量用你的内置浏览器打开下面的攻略地址读取完整正文。网页可能懒加载、分页、SSR 只出首屏；天赋加点和装备词条常在图片里，图片里无法反查为 id 的必须在结果里标注「需人工补」，不要编造或用猜测的 id 填充。
2. 过程中若遇到登录、授权、验证码等需要真人操作的步骤，停下来告诉我，由我完成后你再继续，不要自行绕过。
3. 严格按 web-to-build-workflow 提示词执行：简繁两张技能表逐行互证；技能组自上而下、辅助自左而右按投入优先级登记；按剧情章节与等级节点拆分阶段；装备按等级节点写进对应槽位。
4. 所有技能、辅助、天赋 id 一律用 catalog 查询获得，原样使用，不要手工规范化或凭记忆生成。
5. 导出前先 build.validate 自检，落盘后重新打开该文件回读校验，确认阶段、技能顺序、辅助顺序、装备槽位完整，再把文件路径与阶段/技能数量汇报给我。
【要完成的事】把这份网页攻略转换成官方 .build 文件并保存到本机：
攻略地址：请更改此处地址，或随后附上地址。`
}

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
  const isDesktop = '__TAURI_INTERNALS__' in window

  useEffect(() => {
    if (!isDesktop) return
    let alive = true
    void import('@tauri-apps/api/core').then(({ invoke }) => {
      invoke<number | null>('mcp_port').then((port) => { if (alive) setMcpPort(port) }).catch(() => {})
    })
    return () => { alive = false }
  }, [isDesktop])

  const requestExport = useCallback(async () => {
    const state = useBuildStore.getState()
    const activeId = state.registry.activeId
    const entry = state.registry.builds.find((item) => item.id === activeId)
    const { result, path } = await createFileIo().saveBuild(state.doc, entry?.sourcePath ?? null)
    if (result === 'saved' && path) {
      state.markSaved(activeId, path)
      showToast('已保存')
    } else if (result === 'downloaded') {
      showToast('已导出 .build')
    }
  }, [showToast])

  const requestStageExport = useCallback(async () => {
    const outcome = await createFileIo().exportStageBuilds(useBuildStore.getState().doc)
    if (outcome.result === 'cancelled') return
    if (outcome.result === 'saved') {
      showToast(`已按阶段导出 ${outcome.count} 个文件到 ${outcome.dir}`)
    } else {
      showToast(`已按阶段导出 ${outcome.count} 个文件`)
    }
  }, [showToast])

  const copyLaunchPrompt = useCallback(async () => {
    const text = buildLaunchPrompt(mcpPort)
    try {
      await navigator.clipboard.writeText(text)
      showToast('启动指令已复制，粘贴给 Agent 即可')
    } catch {
      showToast('复制失败，请检查剪贴板权限', true)
    }
  }, [mcpPort, showToast])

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

  const onOpen = async () => {
    const opened = await createFileIo().openBuild()
    if (!opened) {
      return
    }
    try {
      const loaded = readBuildFile(opened.text, lookupFromGame(tree, passiveIds))
      openBuild(loaded, opened.path ?? opened.name)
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
            onClick={() => { void requestExport() }}
          >
            保存
          </button>
          <button
            type="button"
            className="btn"
            title="每个阶段单独导出一个 .build，文件名带等级范围"
            onClick={() => { void requestStageExport() }}
          >
            按阶段导出
          </button>
          <button type="button" className="btn" onClick={() => { void onOpen() }}>打开</button>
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
        footer={
          <>
            {isDesktop && <button type="button" className="btn" onClick={copyLaunchPrompt}>复制启动指令</button>}
            <button type="button" className="btn btn-primary" onClick={() => setAboutOpen(false)}>关闭</button>
          </>
        }
      >
        <p className="about-line">作者：XePope</p>
        <p className="about-line">QQ群：1031411700</p>
        <p className="about-line">版本：0.1</p>
        <p className="about-line">MCP 地址：{mcpPort ? `http://127.0.0.1:${mcpPort}/mcp` : '仅桌面版提供'}</p>
        {isDesktop && <p className="about-line">把启动指令粘贴给本机 Agent，即可让它调用本工具把网页攻略转成 .build。</p>}
      </Modal>
    </>
  )
}
