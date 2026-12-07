import { useState, type DragEvent } from 'react'
import { gemTitle, isAscendancyGem, type Catalog, type CatalogLanguage } from '../../data/catalog'
import { defaultGemCategory, gemTierLabel, type GemCutKind } from '../../data/gemCutting'
import { useGameData } from '../../data/GameDataContext'
import { stageEntries } from '../../model/document'
import { MAX_SUPPORTS } from '../../model/slots'
import { useActiveStage, useBuildStore } from '../../store/buildStore'
import { GemIcon } from '../shared/GemIcon'
import { Modal } from '../shared/Modal'
import { InfoBanner } from '../shared/Ui'
import { GemCutting } from './GemCutting'

function gemName(catalog: Catalog, id: string, language: CatalogLanguage): string {
  const gem = catalog.gems.find((item) => item.id === id)
  return gem ? gemTitle(gem, language) : (id ? '未收录的宝石' : '未选择技能')
}

function gemTier(catalog: Catalog, id: string): string | undefined {
  const tier = catalog.gems.find((item) => item.id === id)?.tier
  return tier && tier > 0 ? gemTierLabel(tier) : undefined
}

export function SkillTab({ catalog }: { catalog: Catalog }) {
  const language = useGameData().language
  const doc = useBuildStore((state) => state.doc)
  const stage = useActiveStage()
  const skillId = useBuildStore((state) => state.skillId)
  const selectSkill = useBuildStore((state) => state.selectSkill)
  const addSkill = useBuildStore((state) => state.addSkill)
  const patchSkill = useBuildStore((state) => state.patchSkill)
  const deleteSkill = useBuildStore((state) => state.deleteSkill)
  const moveSkill = useBuildStore((state) => state.moveSkill)
  const moveSupport = useBuildStore((state) => state.moveSupport)
  const addSupport = useBuildStore((state) => state.addSupport)
  const patchSupport = useBuildStore((state) => state.patchSupport)
  const deleteSupport = useBuildStore((state) => state.deleteSupport)
  const showToast = useBuildStore((state) => state.showToast)
  const [picking, setPicking] = useState<null | 'add' | 'replace' | 'support'>(null)
  const [supportSlot, setSupportSlot] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  const [draggingSupport, setDraggingSupport] = useState<number | null>(null)
  const [dropSupport, setDropSupport] = useState<number | null>(null)

  const skills = stage ? stageEntries(doc, stage.id)?.skills ?? [] : []
  const selected = skills.find((item) => String(item.index) === skillId) ?? null
  const skill = selected?.skill
  const supports = skill?.support_skills ?? []
  const mainGem = catalog.gems.find((gem) => gem.id === skill?.id)
  const supportGems = supports.map((support) => catalog.gems.find((gem) => gem.id === support.id))
  /** 升华主技能能命令其他技能，后继槽位因此既能放辅助石也能放主技能石。 */
  const supportKind: GemCutKind = mainGem && isAscendancyGem(mainGem.id) ? 'any' : 'support'

  const openPick = (next: 'add' | 'replace' | 'support', slot: number | null = null) => {
    setQuery('')
    setCategory(defaultGemCategory(doc.planner.class, catalog.gemCategories))
    setSupportSlot(next === 'support' ? slot : null)
    setPicking(next)
  }

  if (!stage) {
    return null
  }

  const closePick = () => {
    setPicking(null)
    setSupportSlot(null)
    setQuery('')
  }

  const onPick = (id: string) => {
    if (picking === 'add') {
      addSkill(stage.id, id)
    } else if (picking === 'replace' && selected) {
      patchSkill(stage.id, String(selected.index), { id })
    } else if (picking === 'support' && selected) {
      if (supportSlot !== null) {
        patchSupport(stage.id, String(selected.index), supportSlot, { id })
      } else if (supports.length >= MAX_SUPPORTS) {
        showToast(`辅助宝石最多 ${MAX_SUPPORTS} 颗`, true)
      } else {
        addSupport(stage.id, String(selected.index), id)
      }
    }
    closePick()
  }

  const onDropSkill = (event: DragEvent<HTMLDivElement>, targetId: string) => {
    event.preventDefault()
    const sourceId = event.dataTransfer.getData('text/plain') || draggingId
    setDraggingId(null)
    setDropTargetId(null)
    if (!sourceId || !skills.some((item) => String(item.index) === sourceId) || sourceId === targetId) {
      return
    }
    moveSkill(stage.id, sourceId, targetId)
  }

  const onDropSupport = (event: DragEvent<HTMLDivElement>, target: number) => {
    event.preventDefault()
    const raw = event.dataTransfer.getData('text/plain') || (draggingSupport === null ? '' : String(draggingSupport))
    const from = Number(raw)
    setDraggingSupport(null)
    setDropSupport(null)
    if (!Number.isInteger(from) || from < 0 || from >= supports.length || from === target || !selected) {
      return
    }
    moveSupport(stage.id, String(selected.index), from, target)
  }

  return (
    <div className="tab-pane">
      <InfoBanner>
        <b>技能</b>
        ：先选主动技能或精神技能，再加辅助宝石。升华主技能的后继槽位也能放主技能石，用来命令其他技能。
      </InfoBanner>
      <main className="dual">
        <div className="panel">
          <div className="panel-title">技能组</div>
          {skills.map((item) => {
            const id = String(item.index)
            return (
            <div
              key={item.index}
              draggable
              className={`aura-item${id === skillId ? ' active' : ''}${draggingId === id ? ' dragging' : ''}${dropTargetId === id && draggingId !== id ? ' drop-target' : ''}`}
              title="拖动调整技能组顺序"
              onClick={() => selectSkill(id)}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', id)
                event.dataTransfer.effectAllowed = 'move'
                setDraggingId(id)
              }}
              onDragOver={(event) => {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropTargetId(id)
              }}
              onDragLeave={() => setDropTargetId((current) => (current === id ? null : current))}
              onDrop={(event) => onDropSkill(event, id)}
              onDragEnd={() => {
                setDraggingId(null)
                setDropTargetId(null)
              }}
            >
              <span className="drag-handle" title="拖动排序" aria-hidden="true">⠿</span>
              <span className="name">
                {gemName(catalog, item.skill.id, language)}
                <span className="meta"> {gemTier(catalog, item.skill.id) ?? '—'} · 辅助 {item.skill.support_skills?.length ?? 0}</span>
              </span>
              <span
                className="del"
                title="删除技能"
                onClick={(event) => {
                  event.stopPropagation()
                  deleteSkill(stage.id, String(item.index))
                }}
              >
                ✕
              </span>
            </div>
            )
          })}
          <button
            type="button"
            className="add-btn"
            onClick={() => openPick('add')}
          >
            + 添加技能
          </button>
        </div>
        <div className="panel">
          <div className="panel-title">编辑技能</div>
          <div className="form-pad">
            {!skill ? <p className="empty-note">还没有技能。添加时按武器类型和等阶挑选。</p> : (
              <>
                <div className="gem-slot-row" aria-label="技能槽位">
                  <GemIcon
                    gem={mainGem}
                    color={mainGem?.color}
                    tier={gemTier(catalog, skill.id)}
                    label={gemName(catalog, skill.id, language)}
                    onClick={() => openPick('replace')}
                  />
                  {Array.from({ length: MAX_SUPPORTS }, (_, index) => {
                    const support = supports[index]
                    const gem = supportGems[index]
                    return (
                      <GemIcon
                        key={index}
                        gem={gem}
                        color={gem?.color}
                        tier={support ? gemTier(catalog, support.id) : undefined}
                        label={support ? gemName(catalog, support.id, language) : `${supportKind === 'any' ? '链接' : '辅助'} ${index + 1}`}
                        onClick={() => openPick('support', support ? index : null)}
                        onRemove={support ? () => selected && deleteSupport(stage.id, String(selected.index), index) : undefined}
                        draggable={Boolean(support)}
                        onDragStart={support ? (event) => {
                          event.dataTransfer.setData('text/plain', String(index))
                          event.dataTransfer.effectAllowed = 'move'
                          setDraggingSupport(index)
                        } : undefined}
                        onDragOver={support && draggingSupport !== null ? (event) => {
                          event.preventDefault()
                          event.dataTransfer.dropEffect = 'move'
                          setDropSupport(index)
                        } : undefined}
                        onDragLeave={support ? () => setDropSupport((current) => (current === index ? null : current)) : undefined}
                        onDrop={support ? (event) => onDropSupport(event, index) : undefined}
                        onDragEnd={() => {
                          setDraggingSupport(null)
                          setDropSupport(null)
                        }}
                        dragging={draggingSupport === index}
                        dropTarget={dropSupport === index && draggingSupport !== index}
                      />
                    )
                  })}
                </div>
                <p className="hint">
                  {supportKind === 'any'
                    ? '升华技能的后继槽位可放主技能石或辅助宝石，右上角 ✕ 移除，槽位之间可左右拖动换序。'
                    : '点击槽位更换宝石，右上角 ✕ 移除辅助宝石；辅助宝石之间可左右拖动换序。'}
                </p>
              </>
            )}
          </div>
        </div>
      </main>
      <Modal
        open={picking != null}
        wide
        className="picker"
        title={picking === 'support' ? (supportKind === 'any' ? '技能或辅助宝石' : '辅助宝石') : '技能宝石'}
        onClose={closePick}
      >
        <GemCutting
          catalog={catalog}
          language={language}
          kind={picking === 'support' ? supportKind : 'main'}
          category={category}
          equipped={equippedGemIds(skills, picking, supportKind === 'any')}
          query={query}
          onCategory={setCategory}
          onQuery={setQuery}
          onPick={onPick}
        />
      </Modal>
    </div>
  )
}

function equippedGemIds(
  skills: { skill: { id: string; support_skills?: { id: string }[] } }[],
  picking: null | 'add' | 'replace' | 'support',
  linkMain: boolean,
): Set<string> {
  const ids = new Set<string>()
  for (const item of skills) {
    if (picking === 'support') {
      for (const support of item.skill.support_skills ?? []) {
        ids.add(support.id)
      }
      if (linkMain) {
        ids.add(item.skill.id)
      }
    } else {
      ids.add(item.skill.id)
    }
  }
  return ids
}
