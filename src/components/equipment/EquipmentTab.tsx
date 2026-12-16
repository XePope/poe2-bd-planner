import { slotHasContent, stageEntries } from '../../model/document'
import { EQUIPMENT_SLOTS, slotShown } from '../../model/slots'
import { useActiveStage, useBuildStore } from '../../store/buildStore'
import { Fieldset, Hint, InfoBanner, Row } from '../shared/Ui'

function slotText(uniqueName: string | undefined, note: string | undefined): string {
  const name = uniqueName?.trim() ?? ''
  const extra = note?.trim() ?? ''
  return name || extra
}

export function EquipmentTab() {
  const doc = useBuildStore((state) => state.doc)
  const stage = useActiveStage()
  const slotId = useBuildStore((state) => state.slotId)
  const selectSlot = useBuildStore((state) => state.selectSlot)
  const patchEquipment = useBuildStore((state) => state.patchEquipment)

  const slots = EQUIPMENT_SLOTS.filter((item) => slotShown(item, doc))
  const selectable = slots.filter((item) => !item.placeholder)
  const slot = selectable.find((item) => item.id === slotId) ?? selectable[0]
  const saved = stage && slot?.inventoryId
    ? stageEntries(doc, stage.id)?.slots.find((item) => item.inventory_id === slot.inventoryId)
    : undefined

  if (!stage || !slot) {
    return null
  }

  const write = (patch: { unique_name?: string; additional_text?: string }) => {
    if (!slot.inventoryId) {
      return
    }
    patchEquipment(stage.id, slot.inventoryId, patch)
  }

  return (
    <div className="tab-pane">
      <InfoBanner>
        <b>装备</b>
        ：内侧大槽是当前武器组，外侧小槽是另一组。点格子填写传奇名称和补充文字，没填过的格子不会保存。
        决斗者的武器大师在武器 II、副手 II 下方多出紫色的武器 III 与副手 III；右侧药剂与三枚饰品只作占位，不可选中。
      </InfoBanner>
      <main className="equip-layout">
        <div className="paper-doll" role="group" aria-label="装备栏">
          {slots.map((item) => {
            const entry = item.inventoryId
              ? stageEntries(doc, stage.id)?.slots.find((row) => row.inventory_id === item.inventoryId)
              : undefined
            const text = slotText(entry?.unique_name, entry?.additional_text)
            const filled = Boolean(entry && slotHasContent(entry))
            const setClass = item.place.endsWith('-live') ? ' set-live' : (item.place.endsWith('-idle') || item.place.endsWith('-third')) ? ' set-idle' : ''
            const className = `doll-slot ${item.place}${item.id === slot.id ? ' active' : ''}${filled ? ' filled' : ''}${setClass}`
            // 占位槽只在角色栏上对照用，不可选中、不可激活。
            if (item.placeholder) {
              return (
                <div key={item.id} className={`${className} placeholder`} aria-disabled="true">
                  <span className="doll-label">{item.label}</span>
                </div>
              )
            }
            return (
              <button
                key={item.id}
                type="button"
                className={className}
                onClick={() => selectSlot(item.id)}
              >
                <span className="doll-label">{item.label}</span>
                {text ? <span className="doll-text">{text}</span> : null}
              </button>
            )
          })}
        </div>
        <div className="panel">
          <div className="panel-title">{slot.label}</div>
          <div className="form-pad">
            {!slot.inventoryId ? <Hint warn>游戏的装备规划里没有这个格子，这里只对照角色栏，填写的文字不会保存。</Hint> : null}
            <Fieldset legend="文本">
              <Row label="传奇名称">
                <input
                  type="text"
                  aria-label="传奇名称"
                  value={saved?.unique_name ?? ''}
                  placeholder="不是传奇就留空"
                  disabled={!slot.inventoryId}
                  onChange={(event) => write({ unique_name: event.target.value })}
                />
              </Row>
              <Row label="补充文字">
                <textarea
                  aria-label="补充文字"
                  rows={5}
                  value={saved?.additional_text ?? ''}
                  placeholder="想用的装备、词缀方向"
                  disabled={!slot.inventoryId}
                  onChange={(event) => write({ additional_text: event.target.value })}
                />
              </Row>
              {slot.inventoryId ? <Hint>传奇名称和补充文字都会记在这份规划里。两段都清空后，这个格子不再保存。</Hint> : null}
            </Fieldset>
          </div>
        </div>
      </main>
    </div>
  )
}
