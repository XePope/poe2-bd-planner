import { useState, type DragEvent } from 'react'
import { useGameData } from '../../data/GameDataContext'
import { useActiveStage, useBuildStore } from '../../store/buildStore'
import { ClassSwitch } from '../shared/ClassSwitch'
import { Fieldset, Hint, InfoBanner, Row } from '../shared/Ui'
import { Modal } from '../shared/Modal'

interface Pending {
  title: string
  message: string
  run: () => void
}

export function OverviewTab() {
  const doc = useBuildStore((state) => state.doc)
  const activeStageId = useBuildStore((state) => state.activeStageId)
  const setStage = useBuildStore((state) => state.setStage)
  const patchMeta = useBuildStore((state) => state.patchMeta)
  const patchStage = useBuildStore((state) => state.patchStage)
  const addStage = useBuildStore((state) => state.addStage)
  const duplicateStage = useBuildStore((state) => state.duplicateStage)
  const deleteStage = useBuildStore((state) => state.deleteStage)
  const moveStage = useBuildStore((state) => state.moveStage)
  const showToast = useBuildStore((state) => state.showToast)
  const stage = useActiveStage()
  const { treeError, catalog } = useGameData()
  const [pending, setPending] = useState<Pending | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)

  const onDropStage = (event: DragEvent<HTMLDivElement>, targetId: string) => {
    event.preventDefault()
    const sourceId = event.dataTransfer.getData('text/plain') || draggingId
    setDraggingId(null)
    setDropTargetId(null)
    if (!sourceId || sourceId === targetId || !doc.planner.stages.some((item) => item.id === sourceId)) {
      return
    }
    moveStage(sourceId, targetId)
  }

  return (
    <div className="tab-pane">
      <InfoBanner>
        <b>多阶段 BD</b>
        ：同一份文档记录开荒、过渡和成型。顶栏切换阶段，四个分页都编辑当前阶段。导出的 .build 可再打开。
      </InfoBanner>
      {treeError ? <InfoBanner warn>{treeError}</InfoBanner> : null}
      {catalog.seedSections.includes('gems') ? (
        <InfoBanner warn>部分宝石还没有正式名称，和游戏里的技能可能对不上。</InfoBanner>
      ) : null}
      <main className="dual">
        <div className="panel">
          <div className="panel-title">阶段</div>
          {doc.planner.stages.map((item, index) => (
            <div
              key={item.id}
              draggable
              className={`aura-item${item.id === activeStageId ? ' active' : ''}${draggingId === item.id ? ' dragging' : ''}${dropTargetId === item.id && draggingId !== item.id ? ' drop-target' : ''}`}
              title="拖动调整阶段顺序"
              onClick={() => setStage(item.id)}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', item.id)
                event.dataTransfer.effectAllowed = 'move'
                setDraggingId(item.id)
              }}
              onDragOver={(event) => {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropTargetId(item.id)
              }}
              onDragLeave={() => setDropTargetId((current) => (current === item.id ? null : current))}
              onDrop={(event) => onDropStage(event, item.id)}
              onDragEnd={() => {
                setDraggingId(null)
                setDropTargetId(null)
              }}
            >
              <span className="dot drag-handle" title="拖动排序">⠿</span>
              <span className="name">
                {item.name}
                <span className="meta"> Lv{item.level_interval[0]}-{item.level_interval[1]}</span>
              </span>
              <span
                className="copy"
                title="复制阶段"
                onClick={(event) => {
                  event.stopPropagation()
                  duplicateStage(item.id)
                }}
              >
                ⧉
              </span>
              <span
                className="del"
                title="删除阶段"
                onClick={(event) => {
                  event.stopPropagation()
                  if (doc.planner.stages.length <= 1) {
                    showToast('至少保留一个阶段', true)
                    return
                  }
                  setPending({
                    title: '删除阶段',
                    message: `删除阶段「${item.name}」？该阶段的天赋、技能和装备会一并去掉。`,
                    run: () => deleteStage(item.id),
                  })
                }}
              >
                ✕
              </span>
              <span className="meta">{index + 1}</span>
            </div>
          ))}
          <button type="button" className="add-btn" onClick={addStage}>+ 添加阶段</button>
        </div>
        <div className="panel">
          <div className="panel-title">文档与当前阶段</div>
          <div className="form-pad">
            <Fieldset legend="1 文档">
              <Row label="标题">
                <input
                  type="text"
                  value={doc.name}
                  onChange={(event) => patchMeta({ name: event.target.value })}
                />
              </Row>
              <Row label="作者">
                <input
                  type="text"
                  value={doc.author ?? ''}
                  onChange={(event) => patchMeta({ author: event.target.value })}
                />
              </Row>
              <ClassSwitch variant="fields" />
              {treeError ? <Hint warn>{treeError}</Hint> : null}
              <Row label="链接">
                <input
                  type="text"
                  value={doc.link ?? ''}
                  placeholder="https://"
                  onChange={(event) => patchMeta({ link: event.target.value })}
                />
              </Row>
              <Row label="简介">
                <textarea
                  value={doc.description ?? ''}
                  onChange={(event) => patchMeta({ description: event.target.value })}
                />
              </Row>
            </Fieldset>
            {stage ? (
              <Fieldset legend="2 当前阶段">
                <Row label="名称">
                  <input
                    type="text"
                    value={stage.name}
                    onChange={(event) => patchStage(stage.id, { name: event.target.value })}
                  />
                </Row>
                <Row label="等级区间">
                  <div className="pair">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      aria-label="等级下限"
                      value={stage.level_interval[0]}
                      onChange={(event) => patchStage(stage.id, {
                        level_interval: [Number(event.target.value), stage.level_interval[1]],
                      })}
                    />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      aria-label="等级上限"
                      value={stage.level_interval[1]}
                      onChange={(event) => patchStage(stage.id, {
                        level_interval: [stage.level_interval[0], Number(event.target.value)],
                      })}
                    />
                  </div>
                </Row>
                <Row label="说明">
                  <textarea
                    value={stage.notes}
                    placeholder="这一阶段的打法、关键装备和天赋取舍"
                    onChange={(event) => patchStage(stage.id, { notes: event.target.value })}
                  />
                </Row>
                <Row label="顺序">
                  <Hint>左侧列表可拖动排序；阶段按这份顺序阅读，不随等级自动切换。</Hint>
                </Row>
              </Fieldset>
            ) : null}
            <details className="advanced">
              <summary>关于这份规划器</summary>
              <Hint>
                非官方粉丝工具，与 Grinding Gear Games 无关。导出的 .build 放到游戏文档目录的 Path of Exile 2/BuildPlanner 里，重启客户端后可以在游戏里打开。
              </Hint>
            </details>
          </div>
        </div>
      </main>
      <Modal
        open={pending != null}
        title={pending?.title ?? ''}
        onClose={() => setPending(null)}
        footer={(
          <>
            <button type="button" className="btn" onClick={() => setPending(null)}>取消</button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                pending?.run()
                setPending(null)
              }}
            >
              继续
            </button>
          </>
        )}
      >
        {pending?.message}
      </Modal>
    </div>
  )
}
