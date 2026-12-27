import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { allocatedBoundsWithCentre, buildScene, classBounds, type TreeNode, type WorldRect } from '@poe2-toolkit/tree-core'
import { TreeView } from '@poe2-toolkit/tree-react'
import { useGameData } from '../../data/GameDataContext'
import { ascendancyLabel, classLabel } from '../../data/labels'
import {
  applyWarbandScene,
  chooseWarband,
  presentChoice,
  presentTreeNode,
  sceneAllocatedIds,
  warbandChoiceIndex,
  warbandHaystack,
  withWarbandChoices,
} from '../../model/warband'
import { centreSpritesFor } from '../../data/centreArt'
import { useTreeIcons } from '../../data/treeIcons'
import { lookupFromGame, stageEntries } from '../../model/document'
import { allocationFromPassives, countPoints, previewNode, toggleNode } from '../../model/treeEdit'
import { collectActiveStats } from '../../model/statSummary'
import { renderTreeImageBlob } from '../../model/treeImage'
import { saveBlob } from '../../model/saveFile'
import { useActiveStage, useBuildStore } from '../../store/buildStore'
import { canUseThirdWeaponSet } from '../../model/slots'
import { ClassSwitch } from '../shared/ClassSwitch'
import { Hint, InfoBanner, LoadingMark } from '../shared/Ui'
import { Modal } from '../shared/Modal'
import { StickerLayer } from './StickerLayer'
import { MasteryBackdrop } from './MasteryBackdrop'
import { useViewportMirror } from './viewportMirror'

function around(x: number, y: number): WorldRect {
  const pad = 900
  return { minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad }
}

/** 固定引用，避免 TreeView 每次渲染都重建颜色对象、连带重建整棵树。 */
const RAIL_COLORS = { hideRails: true } as const

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 非安全上下文或权限被拒时退回旧接口。
  }
  try {
    const box = document.createElement('textarea')
    box.value = text
    box.style.position = 'fixed'
    box.style.opacity = '0'
    document.body.appendChild(box)
    box.select()
    const ok = document.execCommand('copy')
    box.remove()
    return ok
  } catch {
    return false
  }
}

export function PassiveTreeTab({ active }: { active: boolean }) {
  const stage = useActiveStage()
  const doc = useBuildStore((state) => state.doc)
  const paintMode = useBuildStore((state) => state.paintMode)
  const setPaintMode = useBuildStore((state) => state.setPaintMode)
  const setPassive = useBuildStore((state) => state.setPassive)
  const patchPassiveNote = useBuildStore((state) => state.patchPassiveNote)
  const clearPassive = useBuildStore((state) => state.clearPassive)
  const copyTalentToStages = useBuildStore((state) => state.copyTalentToStages)
  const addSticker = useBuildStore((state) => state.addSticker)
  const removeSticker = useBuildStore((state) => state.removeSticker)
  const reorderStickers = useBuildStore((state) => state.reorderStickers)
  const showToast = useBuildStore((state) => state.showToast)
  const { status, tree, treeError, locale, locales, passiveIds, language } = useGameData()
  const resources = useTreeIcons(tree)
  const [hover, setHover] = useState<{ skill: number; x: number; y: number } | null>(null)
  const [focus, setFocus] = useState<WorldRect | null>(null)
  const [query, setQuery] = useState('')
  const [copyOpen, setCopyOpen] = useState(false)
  const [copyTargets, setCopyTargets] = useState<string[]>([])
  const [detailSkill, setDetailSkill] = useState<number | null>(null)
  const [sideCard, setSideCard] = useState<'effects' | 'notables'>('effects')
  const [draggingSticker, setDraggingSticker] = useState<string | null>(null)
  const [dropSticker, setDropSticker] = useState<string | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  // Ctrl+Shift 点击靠 press 时的修饰键判断，TreeView 的点击回调不带键盘信息。
  const modifiers = useRef({ shift: false, ctrl: false })

  useEffect(() => {
    const remember = (event: PointerEvent) => {
      modifiers.current = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey }
    }
    window.addEventListener('pointerdown', remember, true)
    return () => window.removeEventListener('pointerdown', remember, true)
  }, [])

  // 第三武器组只在决斗者的武器大师升华下开放。
  const canThird = canUseThirdWeaponSet(doc)
  // 升华切走后若停留在武器3涂色，退回共用，避免继续往 weapon_set=3 写点。
  useEffect(() => {
    if (!canThird && paintMode === 3) {
      setPaintMode(0)
    }
  }, [canThird, paintMode, setPaintMode])

  // 点选方式快捷键：Q 共用 / W 武器1 / E 武器2 / R 武器3（仅武器大师）。只在天赋页激活、焦点不在输入框时生效。
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const key = event.key.toLowerCase()
      if (key === 'q') setPaintMode(0)
      else if (key === 'w') setPaintMode(1)
      else if (key === 'e') setPaintMode(2)
      else if (key === 'r' && canThird) setPaintMode(3)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, canThird, setPaintMode])

  const classDef = tree?.classes.find((item) => item.name === doc.planner.class)
  const lookup = useMemo(() => lookupFromGame(tree, passiveIds), [tree, passiveIds])
  const ascendancy = doc.ascendancy ? lookup.nameByInternalId[doc.ascendancy] ?? '' : ''
  const allocation = useMemo(
    () => allocationFromPassives(stage ? stageEntries(doc, stage.id)?.passives ?? [] : [], lookup, tree ?? undefined),
    [doc, stage, lookup, tree],
  )
  const centreSprites = useMemo(
    () => centreSpritesFor(classDef?.name, ascendancy || undefined),
    [classDef?.name, ascendancy],
  )
  const frameKey = `${stage?.id ?? ''}|${classDef?.id ?? ''}|${ascendancy}`
  const frame = useMemo(() => {
    if (!tree || !stage) {
      return null
    }
    const lit = buildScene(tree, {
      allocation: {
        ...(classDef ? { classId: classDef.id } : {}),
        ...(ascendancy ? { ascendId: ascendancy } : {}),
        allocated: sceneAllocatedIds(allocation),
        weaponSets: allocation.weaponSets,
      },
    })
    const taken = allocatedBoundsWithCentre(lit)
    if (taken) {
      return taken
    }
    const sector = classDef ? (classBounds(lit, classDef.id) ?? lit.mainBounds) : lit.mainBounds
    const { centre, ring } = lit.centre
    const reach = ring.frameRadius || 2000
    return {
      minX: Math.min(sector.minX, centre.x - reach),
      minY: Math.min(sector.minY, centre.y - reach),
      maxX: Math.max(sector.maxX, centre.x + reach),
      maxY: Math.max(sector.maxY, centre.y + reach),
    }
    // 只在换阶段、职业或升华时重取景。点节点不要把画面拽走。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, frameKey])

  const scene = useMemo(() => {
    if (!tree || !stage) {
      return null
    }
    const built = applyWarbandScene(buildScene(tree, {
      allocation: {
        ...(classDef ? { classId: classDef.id } : {}),
        ...(ascendancy ? { ascendId: ascendancy } : {}),
        allocated: sceneAllocatedIds(allocation),
        weaponSets: allocation.weaponSets,
      },
    }), tree, allocation.variantPicks)
    return withWarbandChoices(built, tree, allocation.variantPicks)
  }, [tree, allocation, classDef, ascendancy])
  const warbandChoices = useMemo(() => (tree ? warbandChoiceIndex(tree) : null), [tree])

  // 贴纸层的视口镜像：跟随 TreeView 的平移/缩放/取景。
  const { viewport: mirrorViewport, applyFocus: mirrorFocus } = useViewportMirror(hostRef, scene)
  const focusRect = useCallback((rect: WorldRect) => {
    setFocus(rect)
    mirrorFocus(rect)
  }, [mirrorFocus])

  // 隐藏期间若切换了阶段/职业/升华，回到可见时只重取景一次；单纯切回保留手动平移的位置。
  const appliedFrame = useRef<WorldRect | null>(null)
  useEffect(() => {
    if (!frame || !active || appliedFrame.current === frame) {
      return
    }
    appliedFrame.current = frame
    setFocus(frame)
    mirrorFocus(frame)
  }, [frame, active, mirrorFocus])

  const hits = useMemo(() => {
    if (!tree) {
      return []
    }
    const q = query.trim().toLowerCase()
    const min = /[\u4e00-\u9fff]/.test(q) ? 1 : 2
    if (q.length < min) {
      return []
    }
    const matched = []
    for (const node of Object.values(tree.nodes)) {
      if (!node.name || node.isMastery) {
        continue
      }
      const shown = presentTreeNode(tree, classDef?.id, ascendancy, node, locale, allocation.variantPicks)
      const blob = warbandHaystack(tree, classDef?.id, ascendancy, node, locale, allocation.variantPicks).toLowerCase()
      if (blob.includes(q)) {
        matched.push(shown)
        if (matched.length >= 40) {
          break
        }
      }
    }
    return matched
  }, [tree, query, classDef, ascendancy, locale, allocation.variantPicks])

  const highlight = useMemo(() => {
    if (!hits.length) {
      return null
    }
    return new Set(hits.map((node) => node.skill))
  }, [hits])

  if (!stage) {
    return null
  }

  const points = tree ? countPoints(tree, allocation) : null
  const levelPoints = Math.max(0, stage.level_interval[1] - 1)
  const hoverNode = hover && tree ? tree.nodes[hover.skill] : undefined
  const hoverChoice = hover ? warbandChoices?.get(hover.skill) : undefined
  const hoverShown = hoverChoice
    ? {
        ...hoverChoice.parent,
        ...presentChoice(hoverChoice.choice, locale),
        skill: hoverChoice.choice.id,
      }
    : hoverNode && tree
      ? presentTreeNode(tree, classDef?.id, ascendancy, hoverNode, locale, allocation.variantPicks)
      : undefined
  const startNode = tree && classDef ? tree.nodes[classDef.startNode] : undefined
  const startShown = startNode && tree
    ? presentTreeNode(tree, classDef?.id, ascendancy, startNode, locale, allocation.variantPicks)
    : undefined
  const preview = hover && tree && classDef
    ? previewNode(tree, classDef, ascendancy, allocation, hover.skill, paintMode)
    : null
  const queryReady = /[\u4e00-\u9fff]/.test(query.trim()) ? query.trim().length >= 1 : query.trim().length >= 2

  /** 列表拖拽的落点：把源贴纸挪到目标贴纸的位置，序号随之重排。 */
  const dropStickerOn = (event: DragEvent<HTMLDivElement>, targetId: string) => {
    event.preventDefault()
    const sourceId = event.dataTransfer.getData('text/plain') || draggingSticker
    setDraggingSticker(null)
    setDropSticker(null)
    const list = stage.stickers ?? []
    const from = list.findIndex((sticker) => sticker.id === sourceId)
    const to = list.findIndex((sticker) => sticker.id === targetId)
    if (from < 0 || to < 0 || from === to) {
      return
    }
    reorderStickers(stage.id, from, to)
  }

  const exportImage = useCallback(async (scope: 'allocated' | 'full') => {
    if (!tree || !stage) return
    const entries = stageEntries(doc, stage.id)?.passives ?? []
    const result = await renderTreeImageBlob({
      tree,
      passiveIds: entries.map((entry) => entry.id),
      passiveIdBySkill: passiveIds.bySkill,
      skillByPassiveId: passiveIds.byPassiveId,
      weaponSets: allocation.weaponSets,
      variantPicks: allocation.variantPicks,
      classId: classDef?.id,
      locales,
      scope,
      resources,
      ascendancy: ascendancy || null,
      stickers: (stage.stickers ?? []).map((sticker, index) => ({
        passiveId: sticker.passive_id,
        dx: sticker.dx,
        dy: sticker.dy,
        index: index + 1,
        label: sticker.text,
      })),
    })
    if (!result) {
      showToast('图片导出失败', true)
      return
    }
    const outcome = await saveBlob(result.blob, `${doc.name}-天赋-${scope === 'full' ? '全图' : '已分配'}.png`, {
      'image/png': ['.png'],
    })
    if (outcome === 'cancelled') {
      return
    }
    showToast(`已导出天赋图（${result.nodeCount} 个节点）`)
  }, [tree, stage, doc, passiveIds, allocation, classDef, locales, resources, ascendancy, showToast])

  const notables = tree
    ? allocation.allocatedNodes
        .map((id) => tree.nodes[id])
        .filter((node): node is TreeNode => Boolean(node && (node.isNotable || node.isKeystone)))
        .map((node) => presentTreeNode(tree, classDef?.id, ascendancy, node, locale, allocation.variantPicks))
    : []
  const mergedStats = useMemo(
    () => tree ? collectActiveStats(tree, classDef?.id, ascendancy, allocation, locale) : [],
    [tree, classDef, ascendancy, allocation, locale],
  )

  const detailNode = detailSkill != null && tree ? tree.nodes[detailSkill] : undefined
  const detailShown = detailNode && tree
    ? presentTreeNode(tree, classDef?.id, ascendancy, detailNode, locale, allocation.variantPicks)
    : undefined
  const detailPassiveId = detailSkill != null ? lookup.passiveIdBySkill[detailSkill] : undefined
  const detailEntry = detailPassiveId
    ? stageEntries(doc, stage.id)?.passives.find((row) => row.id === detailPassiveId)
    : undefined

  return (
    <div className="tab-pane">
      <InfoBanner>
        <div className="tree-banner">
          <div className="tree-banner-main">
            <span className="tree-banner-side">
              <b>{stage.name}</b>
              {classDef ? ` · ${classLabel(classDef.name, language)}` : ' · 尚未选择角色'}
              {ascendancy ? ` · ${ascendancyLabel(ascendancy, language)}` : ''}
              {startShown?.name ? ` · 起点 ${startShown.name}` : ''}
            </span>
            {points ? (
              <span
                className="tree-banner-points"
                title={canThird
                  ? 'g=已点共用点（所有武器组生效），分母为剩余可用点数 124-max(wp)；wp1/2/3=各武器组独占点，上限 24。'
                  : 'g=已点共用点（所有武器组生效），分母为剩余可用点数 124-max(wp)；wp1/2=各武器组独占点，上限 24。'}
              >
                <span className="weapon-shared">{points.shared}/{Math.max(0, 124 - Math.max(points.weaponSet1, points.weaponSet2, canThird ? points.weaponSet3 : 0))}</span>
                <span className="weapon-one">{points.weaponSet1}/24</span>
                <span className="weapon-two">{points.weaponSet2}/24</span>
                {canThird && <span className="weapon-three">{points.weaponSet3}/24</span>}
                <span className="points-sep">|</span>
                <span className="points-asc">升华 {points.ascendancy}/8</span>
              </span>
            ) : (
              <span className="tree-banner-points" aria-hidden="true" />
            )}
            <span className="tree-banner-side">{`等级 ${stage.level_interval[1]} 大约提供 ${levelPoints} 点（不含任务点）`}</span>
          </div>
          <span className="tree-export">
            <button
              type="button"
              className="btn-mini"
              disabled={doc.planner.stages.length < 2}
              onClick={() => {
                setCopyTargets([])
                setCopyOpen(true)
              }}
            >
              复制至阶段
            </button>
            <button type="button" className="btn-mini" onClick={() => exportImage('allocated')}>导出已分配图</button>
            <button type="button" className="btn-mini" onClick={() => exportImage('full')}>导出整树图</button>
          </span>
        </div>
      </InfoBanner>

      {!tree ? (
        status === 'loading' ? <LoadingMark /> : (
          <div className="form-pad">
            <p className="empty-note">{treeError}</p>
          </div>
        )
      ) : scene ? (
        <div className="tree-layout">
          <div className="tree-host" ref={hostRef}>
            <MasteryBackdrop scene={scene} viewport={mirrorViewport} />
            <TreeView
              scene={scene}
              resources={resources}
              centreSprites={centreSprites}
              // 连线由 MasteryBackdrop 绘制（见 model/railArt），
              // 这里靠 patch 过的 hideRails 关掉 TreeView 自带的轨道，否则会叠成双线。
              colors={RAIL_COLORS}
              activeClassId={classDef?.id}
              activeAscendancy={ascendancy || undefined}
              wheelZoom
              focus={focus}
              highlight={highlight}
              preview={preview}
              onInteractStart={() => setHover(null)}
              onNodeHover={(skill, screen) => {
                if (skill == null || !screen) {
                  setHover(null)
                  return
                }
                setHover({ skill, x: screen.x, y: screen.y })
              }}
              onNodeClick={(skill) => {
                const mods = modifiers.current
                const warband = warbandChoices?.get(skill)
                if (warband) {
                  if (!mods.shift && !mods.ctrl) {
                    setPassive(stage.id, chooseWarband(tree, allocation, warband.parent.skill, skill))
                  }
                  return
                }
                const passiveId = lookup.passiveIdBySkill[skill]
                // Ctrl+Shift：贴标签贴，不改点亮状态。
                if (mods.ctrl && mods.shift) {
                  if (!passiveId) {
                    showToast('这个节点没有可用的天赋编号，贴不了标签。', true)
                    return
                  }
                  addSticker(stage.id, passiveId)
                  return
                }
                if (mods.shift) {
                  const node = tree.nodes[skill]
                  if (!node) {
                    return
                  }
                  const shown = presentTreeNode(tree, classDef?.id, ascendancy, node, locale, allocation.variantPicks)
                  const name = shown.name || node.name || `节点 ${skill}`
                  const lines = [node.name && node.name !== name ? `${name} (${node.name})` : name]
                  lines.push(`id: ${passiveId ?? '(无)'}`)
                  lines.push(`skill: ${skill}`)
                  if (shown.ascendancyName) {
                    lines.push(`升华: ${ascendancyLabel(shown.ascendancyName, language)}`)
                  }
                  void copyText(lines.join('\n')).then((ok) => {
                    showToast(
                      ok ? `已复制 ${name} 的编号：${passiveId ?? skill}` : '复制失败，请检查浏览器剪贴板权限',
                      !ok,
                    )
                  })
                  return
                }
                if (!classDef) {
                  showToast('先选择角色。不同角色的起点不一样。', true)
                  return
                }
                setPassive(
                  stage.id,
                  toggleNode(tree, classDef, ascendancy, allocation, skill, paintMode),
                )
              }}
              onNodeDoubleClick={(skill) => {
                if (!warbandChoices?.has(skill)) {
                  setDetailSkill(skill)
                }
              }}
              style={{ width: '100%', height: '100%', background: 'transparent' }}
            />
            {mirrorViewport && stage.stickers?.length ? (
              <StickerLayer
                scene={scene}
                viewport={mirrorViewport}
                activeAscendancy={ascendancy || undefined}
                stageId={stage.id}
                stickers={stage.stickers}
                lookup={lookup}
              />
            ) : null}
            {hoverShown && hover ? (
              <div className="tree-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
                <b>{hoverShown.name || `节点 ${hoverShown.skill}`}</b>
                {hoverShown.stats.map((line, index) => <div key={`${hoverShown.skill}:${index}`} className="stat-line">{line}</div>)}
                {hoverShown.ascendancyName ? <p>{ascendancyLabel(hoverShown.ascendancyName, language)}</p> : null}
                {allocation.weaponSets[hoverShown.skill] ? (
                  <p>武器组 {(['', 'I', 'II', 'III'][allocation.weaponSets[hoverShown.skill]] ?? '')}</p>
                ) : null}
              </div>
            ) : null}
            <div className="tree-mode-bar">
              <span>点选方式</span>
              <div className="paint-mode-group" role="group" aria-label="点选方式">
                {([
                  [0, '共用', 'Q'],
                  [1, '武器1', 'W'],
                  [2, '武器2', 'E'],
                  ...(canThird ? [[3, '武器3', 'R']] as const : []),
                ] as const).map(([mode, label, key]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`mode-${mode}${paintMode === mode ? ' active' : ''}`}
                    aria-pressed={paintMode === mode}
                    title={`${label}（${key}）`}
                    onClick={() => setPaintMode(mode)}
                  >
                    {label}
                    <kbd>{key}</kbd>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="tree-side">
            <div className="side-pad">
              <ClassSwitch variant="stack" />
              <Hint>
                升华节点不受武器组影响。普通节点用当前方式点亮（Q 共用 / W 武器1 / E 武器2{canThird ? ' / R 武器3' : ''}）。
                {canThird ? '武器3 是决斗者·武器大师的第三武器组。' : ''}
              </Hint>
              <Hint>按住 Shift 点击节点：复制名称和编号到剪贴板，不改变点亮状态。</Hint>
              <div style={{ height: 10 }} />
              <input
                type="search"
                value={query}
                placeholder="搜索节点名，例如火焰化身"
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="picker" style={{ marginTop: 8 }}>
                {queryReady && hits.length === 0 ? <div className="empty-note" style={{ padding: 8 }}>没有匹配节点</div> : null}
                {hits.map((node) => (
                  <button
                    key={node.skill}
                    type="button"
                    onClick={() => focusRect(around(node.x, node.y))}
                  >
                    <span>
                      {node.name}
                      <div className="sub">
                        {node.isKeystone ? '核心' : node.isNotable ? '要点' : '小点'}
                        {node.ascendancyName ? ` · ${ascendancyLabel(node.ascendancyName, language)}` : ''}
                      </div>
                    </span>
                  </button>
                ))}
              </div>
              <div className="panel-title" style={{ margin: '12px -12px 8px' }}>天赋标签贴</div>
              <Hint>按住 Ctrl+Shift 点击天赋点：添加标签贴。拖动贴纸移动位置，虚线始终指向节点；双击贴纸可加备注。</Hint>
              {(stage.stickers ?? []).length === 0 ? <p className="empty-note">还没有贴纸。</p> : null}
              {(stage.stickers ?? []).map((sticker, index) => {
                const skill = lookup.skillByPassiveId[sticker.passive_id]
                const node = skill != null ? tree.nodes[skill] : undefined
                const shown = node ? presentTreeNode(tree, classDef?.id, ascendancy, node, locale, allocation.variantPicks) : undefined
                return (
                  <div
                    key={sticker.id}
                    draggable
                    className={`array-row sticker-row${draggingSticker === sticker.id ? ' dragging' : ''}${dropSticker === sticker.id && draggingSticker !== sticker.id ? ' drop-target' : ''}`}
                    title="拖动调整贴纸顺序"
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', sticker.id)
                      event.dataTransfer.effectAllowed = 'move'
                      setDraggingSticker(sticker.id)
                    }}
                    onDragOver={(event) => {
                      if (!draggingSticker || draggingSticker === sticker.id) {
                        return
                      }
                      event.preventDefault()
                      event.dataTransfer.dropEffect = 'move'
                      setDropSticker(sticker.id)
                    }}
                    onDragLeave={() => setDropSticker((current) => (current === sticker.id ? null : current))}
                    onDrop={(event) => dropStickerOn(event, sticker.id)}
                    onDragEnd={() => {
                      setDraggingSticker(null)
                      setDropSticker(null)
                    }}
                  >
                    <span className="sticker-order">{index + 1}</span>
                    <span style={{ flex: 1 }}>
                      {shown?.name || sticker.passive_id}
                      {sticker.text ? <span className="sticker-note">{sticker.text}</span> : null}
                    </span>
                    {node ? (
                      <button type="button" className="btn-mini" onClick={() => focusRect(around(node.x, node.y))}>定位</button>
                    ) : null}
                    <button type="button" className="del-btn" onClick={() => removeSticker(stage.id, sticker.id)}>删除</button>
                  </div>
                )
              })}
              <div className="side-card-tabs" role="tablist" aria-label="天赋信息">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sideCard === 'effects'}
                  className={sideCard === 'effects' ? 'active' : ''}
                  onClick={() => setSideCard('effects')}
                >
                  天赋效果
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sideCard === 'notables'}
                  className={sideCard === 'notables' ? 'active' : ''}
                  onClick={() => setSideCard('notables')}
                >
                  要点 / 核心
                </button>
              </div>
              {sideCard === 'effects' ? (
                <div className="side-card-body stat-summary" role="tabpanel">
                  {mergedStats.length === 0 ? <p className="empty-note">还没有已激活的天赋效果。</p> : null}
                  {mergedStats.map((stat) => (
                    <div
                      key={stat.key}
                      className="merged-stat"
                      title={`来源：${[...new Set(stat.sources.map((source) => source.name))].join('、') || '未知'}`}
                    >
                      <span className="merged-stat-text">{stat.text}</span>
                      {stat.count > 1 ? <span className="merged-stat-count">{stat.count} 处</span> : null}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="side-card-body" role="tabpanel">
                  {notables.length === 0 ? <p className="empty-note">还没有要点或核心。</p> : null}
                  {notables.map((node) => (
                    <div key={node.skill} className="array-row">
                      <span style={{ flex: 1 }}>{node.name}</span>
                      <button
                        type="button"
                        className="btn-mini"
                        onClick={() => focusRect(around(node.x, node.y))}
                      >
                        定位
                      </button>
                      <button
                        type="button"
                        className="del-btn"
                        onClick={() => {
                          if (!classDef) {
                            return
                          }
                          setPassive(
                            stage.id,
                            toggleNode(tree, classDef, ascendancy, allocation, node.skill, 0),
                          )
                        }}
                      >
                        取消
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" className="btn" onClick={() => clearPassive(stage.id)}>清空本阶段天赋</button>
              <Hint>只清空当前阶段，其他阶段的天赋不动。</Hint>
            </div>
          </div>
        </div>
      ) : null}
      <Modal
        open={copyOpen}
        title="复制至阶段"
        onClose={() => setCopyOpen(false)}
        footer={(
          <>
            <button type="button" className="btn" onClick={() => setCopyOpen(false)}>取消</button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={copyTargets.length === 0}
              onClick={() => {
                if (copyTalentToStages(stage.id, copyTargets)) {
                  setCopyOpen(false)
                  showToast(`已复制到 ${copyTargets.length} 个阶段`)
                }
              }}
            >
              覆盖
            </button>
          </>
        )}
      >
        <p>{`将「${stage.name}」的天赋覆盖到以下阶段：`}</p>
        <div className="copy-targets">
          {doc.planner.stages.filter((item) => item.id !== stage.id).map((item) => (
            <label key={item.id}>
              <input
                type="checkbox"
                checked={copyTargets.includes(item.id)}
                onChange={(event) => {
                  const id = item.id
                  setCopyTargets((current) => event.target.checked
                    ? [...current, id]
                    : current.filter((value) => value !== id))
                }}
              />
              <span>{item.name}</span>
              <span className="meta">Lv{item.level_interval[0]}-{item.level_interval[1]}</span>
            </label>
          ))}
        </div>
        <Hint>会替换目标阶段的天赋分配与顺序标签；技能、装备、阶段名称和等级区间不变。</Hint>
      </Modal>
      <Modal
        open={detailSkill != null}
        title="节点详情"
        onClose={() => setDetailSkill(null)}
        footer={(
          <button type="button" className="btn" onClick={() => setDetailSkill(null)}>关闭</button>
        )}
      >
        {detailShown ? (
          <div className="node-detail">
            <div className="node-detail-name">{detailShown.name || `节点 ${detailSkill}`}</div>
            {detailShown.stats.length ? (
              <div className="node-detail-stats">
                {detailShown.stats.map((line, index) => (
                  <div key={`${detailSkill}:${index}`} className="stat-line">{line}</div>
                ))}
              </div>
            ) : <p className="meta">这个节点没有效果词缀。</p>}
            <dl className="node-detail-meta">
              <dt>编号</dt><dd>{detailPassiveId ?? '（无）'}</dd>
              <dt>skill</dt><dd>{detailSkill}</dd>
              {detailShown.ascendancyName ? (
                <><dt>升华</dt><dd>{ascendancyLabel(detailShown.ascendancyName, language)}</dd></>
              ) : null}
              {detailEntry?.weapon_set ? (
                <><dt>武器组</dt><dd>{['', 'I', 'II', 'III'][detailEntry.weapon_set]}</dd></>
              ) : null}
            </dl>
            <label className="node-detail-note">
              <span>我的选择 / 备注</span>
              <textarea
                rows={3}
                value={detailEntry?.additional_text ?? ''}
                placeholder={'例如：剧情奖励选了冰冷抗性；仅本工具记录，不写入游戏 Build'}
                disabled={!detailEntry}
                onChange={(event) => {
                  if (detailPassiveId) {
                    patchPassiveNote(detailPassiveId, event.target.value)
                  }
                }}
              />
            </label>
            {!detailEntry ? <Hint>先单击点亮这个节点，才能为它记录选择。</Hint> : null}
            <Hint>双击节点打开本面板；单击仍是点亮或取消。</Hint>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
