import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { allocatedBoundsWithCentre, buildScene, classBounds, type TreeNode, type WorldRect } from '@poe2-toolkit/tree-core'
import { TreeView } from '@poe2-toolkit/tree-react'
import { useGameData } from '../../data/GameDataContext'
import { ascendancyLabel, classLabel } from '../../data/labels'
import { nodeHaystack, presentNode } from '../../data/locale'
import { centreSpritesFor } from '../../data/centreArt'
import { useTreeIcons } from '../../data/treeIcons'
import { lookupFromGame, stageEntries } from '../../model/document'
import { allocationFromPassives, countPoints, previewNode, toggleNode, type PaintMode } from '../../model/treeEdit'
import { renderTreeImage } from '../../model/treeImage'
import { useActiveStage, useBuildStore } from '../../store/buildStore'
import { ClassSwitch } from '../shared/ClassSwitch'
import { Hint, InfoBanner, LoadingMark } from '../shared/Ui'

function around(x: number, y: number): WorldRect {
  const pad = 900
  return { minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad }
}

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
  const clearPassive = useBuildStore((state) => state.clearPassive)
  const showToast = useBuildStore((state) => state.showToast)
  const { status, tree, treeError, locale, locales, passiveIds } = useGameData()
  const resources = useTreeIcons(tree)
  const [hover, setHover] = useState<{ skill: number; x: number; y: number } | null>(null)
  const [focus, setFocus] = useState<WorldRect | null>(null)
  const [query, setQuery] = useState('')
  const shiftHeld = useRef(false)

  useEffect(() => {
    const remember = (event: PointerEvent) => {
      shiftHeld.current = event.shiftKey
    }
    window.addEventListener('pointerdown', remember, true)
    return () => window.removeEventListener('pointerdown', remember, true)
  }, [])

  const classDef = tree?.classes.find((item) => item.name === doc.planner.class)
  const lookup = useMemo(() => lookupFromGame(tree, passiveIds), [tree, passiveIds])
  const ascendancy = doc.ascendancy ? lookup.nameByInternalId[doc.ascendancy] ?? '' : ''
  const allocation = useMemo(
    () => allocationFromPassives(stage ? stageEntries(doc, stage.id)?.passives ?? [] : [], lookup),
    [doc, stage, lookup],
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
        allocated: [...allocation.allocatedNodes, ...allocation.ascendancyNodes],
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

  // 隐藏期间若切换了阶段/职业/升华，回到可见时只重取景一次；单纯切回保留手动平移的位置。
  const appliedFrame = useRef<WorldRect | null>(null)
  useEffect(() => {
    if (!frame || !active || appliedFrame.current === frame) {
      return
    }
    appliedFrame.current = frame
    setFocus(frame)
  }, [frame, active])

  const scene = useMemo(() => {
    if (!tree || !stage) {
      return null
    }
    return buildScene(tree, {
      allocation: {
        ...(classDef ? { classId: classDef.id } : {}),
        ...(ascendancy ? { ascendId: ascendancy } : {}),
        allocated: [...allocation.allocatedNodes, ...allocation.ascendancyNodes],
        weaponSets: allocation.weaponSets,
      },
    })
  }, [tree, allocation, classDef, ascendancy])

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
      const shown = presentNode(tree, classDef?.id, ascendancy, node, locale)
      const blob = nodeHaystack(tree, classDef?.id, ascendancy, node, locale).toLowerCase()
      if (blob.includes(q)) {
        matched.push(shown)
        if (matched.length >= 40) {
          break
        }
      }
    }
    return matched
  }, [tree, query, classDef, ascendancy, locale])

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
  const hoverShown = hoverNode && tree
    ? presentNode(tree, classDef?.id, ascendancy, hoverNode, locale)
    : undefined
  const startNode = tree && classDef ? tree.nodes[classDef.startNode] : undefined
  const startShown = startNode && tree
    ? presentNode(tree, classDef?.id, ascendancy, startNode, locale)
    : undefined
  const preview = hover && tree && classDef
    ? previewNode(tree, classDef, ascendancy, allocation, hover.skill, paintMode)
    : null
  const queryReady = /[\u4e00-\u9fff]/.test(query.trim()) ? query.trim().length >= 1 : query.trim().length >= 2

  const exportImage = useCallback((scope: 'allocated' | 'full') => {
    if (!tree || !stage) return
    const entries = stageEntries(doc, stage.id)?.passives ?? []
    const result = renderTreeImage({
      tree,
      passiveIds: entries.map((entry) => entry.id),
      passiveIdBySkill: passiveIds.bySkill,
      skillByPassiveId: passiveIds.byPassiveId,
      classId: classDef?.id,
      locales,
      scope,
    })
    if (!result) {
      showToast('图片导出失败', true)
      return
    }
    const link = document.createElement('a')
    link.href = result.dataUrl
    link.download = `${doc.name}-天赋-${scope === 'full' ? '全图' : '已分配'}.png`
    link.click()
    showToast(`已导出天赋图（${result.nodeCount} 个节点）`)
  }, [tree, stage, doc, passiveIds, classDef, locales, showToast])

  const notables = tree
    ? allocation.allocatedNodes
        .map((id) => tree.nodes[id])
        .filter((node): node is TreeNode => Boolean(node && (node.isNotable || node.isKeystone)))
        .map((node) => presentNode(tree, classDef?.id, ascendancy, node, locale))
    : []

  return (
    <div className="tab-pane">
      <InfoBanner>
        <b>{stage.name}</b>
        {classDef ? ` · ${classLabel(classDef.name)}` : ' · 尚未选择角色'}
        {ascendancy ? ` · ${ascendancyLabel(ascendancy)}` : ''}
        {startShown?.name ? ` · 起点 ${startShown.name}` : ''}
        {points ? ` · 天赋 ${points.passive} / 升华 ${points.ascendancy}` : ''}
        {` · 等级 ${stage.level_interval[1]} 大约提供 ${levelPoints} 点（不含任务点）`}
        <span className="tree-export">
          <button type="button" className="btn-mini" onClick={() => exportImage('allocated')}>导出已分配图</button>
          <button type="button" className="btn-mini" onClick={() => exportImage('full')}>导出整树图</button>
        </span>
      </InfoBanner>
      {!tree ? (
        status === 'loading' ? <LoadingMark /> : (
          <div className="form-pad">
            <p className="empty-note">{treeError}</p>
          </div>
        )
      ) : scene ? (
        <div className="tree-layout">
          <div className="tree-host">
            <TreeView
              scene={scene}
              resources={resources}
              centreSprites={centreSprites}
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
                if (shiftHeld.current) {
                  const node = tree.nodes[skill]
                  if (!node) {
                    return
                  }
                  const shown = presentNode(tree, classDef?.id, ascendancy, node, locale)
                  const name = shown.name || node.name || `节点 ${skill}`
                  const passiveId = lookup.passiveIdBySkill[skill]
                  const lines = [node.name && node.name !== name ? `${name} (${node.name})` : name]
                  lines.push(`id: ${passiveId ?? '(无)'}`)
                  lines.push(`skill: ${skill}`)
                  if (shown.ascendancyName) {
                    lines.push(`升华: ${ascendancyLabel(shown.ascendancyName)}`)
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
              style={{ width: '100%', height: '100%' }}
            />
            {hoverShown && hover ? (
              <div className="tree-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
                <b>{hoverShown.name || `节点 ${hoverShown.skill}`}</b>
                {hoverShown.stats.map((line, index) => <div key={`${hoverShown.skill}:${index}`} className="stat-line">{line}</div>)}
                {hoverShown.ascendancyName ? <p>{ascendancyLabel(hoverShown.ascendancyName)}</p> : null}
                {allocation.weaponSets[hoverShown.skill] ? (
                  <p>武器组 {allocation.weaponSets[hoverShown.skill] === 1 ? 'I' : 'II'}</p>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="tree-side">
            <div className="side-pad">
              <ClassSwitch variant="stack" />
              <div className="radio-group" role="radiogroup" aria-label="点选方式">
                {([
                  [0, '共用'],
                  [1, '武器组 I'],
                  [2, '武器组 II'],
                ] as const).map(([mode, label]) => (
                  <label key={mode}>
                    <input
                      type="radio"
                      name="paint-mode"
                      checked={paintMode === mode}
                      onChange={() => setPaintMode(mode as PaintMode)}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <Hint>升华节点不受武器组影响。普通节点用当前方式点亮。</Hint>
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
                    onClick={() => setFocus(around(node.x, node.y))}
                  >
                    <span>
                      {node.name}
                      <div className="sub">
                        {node.isKeystone ? '核心' : node.isNotable ? '要点' : '小点'}
                        {node.ascendancyName ? ` · ${ascendancyLabel(node.ascendancyName)}` : ''}
                      </div>
                    </span>
                  </button>
                ))}
              </div>
              <div className="panel-title" style={{ margin: '12px -12px 8px' }}>已点要点 / 核心</div>
              {notables.length === 0 ? <p className="empty-note">还没有要点或核心。</p> : null}
              {notables.map((node) => (
                <div key={node.skill} className="array-row">
                  <span style={{ flex: 1 }}>{node.name}</span>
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
              <button type="button" className="btn" onClick={() => clearPassive(stage.id)}>清空本阶段天赋</button>
              <Hint>只清空当前阶段，其他阶段的天赋不动。</Hint>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
