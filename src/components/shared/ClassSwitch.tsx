import { useState } from 'react'
import { useGameData } from '../../data/GameDataContext'
import { ascendancyLabel, classLabel } from '../../data/labels'
import { useBuildStore } from '../../store/buildStore'
import { Modal } from './Modal'
import { Row } from './Ui'

interface Pending {
  title: string
  message: string
  run: () => void
}

export function ClassSwitch({ variant }: { variant: 'fields' | 'chrome' | 'stack' }) {
  const doc = useBuildStore((state) => state.doc)
  const applyClass = useBuildStore((state) => state.applyClass)
  const applyAscendancy = useBuildStore((state) => state.applyAscendancy)
  const showToast = useBuildStore((state) => state.showToast)
  const { status, tree, language } = useGameData()
  const [pending, setPending] = useState<Pending | null>(null)

  const classes = tree?.classes.filter((item) => item.ascendancies.length > 0) ?? []
  const current = classes.find((item) => item.name === doc.planner.class)
  const treeDirty = doc.passives.length > 0
  const ascDirty = doc.passives.some((passive) => passive.id.startsWith('Ascendancy'))

  const onClass = (next: string) => {
    if (next === doc.planner.class) {
      return
    }
    const run = () => {
      applyClass(next)
      showToast(next ? `已切换到${classLabel(next, language)}，画面会移到该角色起点` : '已清除角色')
    }
    if (treeDirty) {
      setPending({
        title: '更换角色',
        message: '不同角色的起点和职业节点不一样。更换角色会清空各阶段已经点过的天赋和升华，技能与装备保留。',
        run,
      })
      return
    }
    run()
  }

  const onAscendancy = (next: string) => {
    if (next === (doc.ascendancy ?? '')) {
      return
    }
    const run = () => {
      applyAscendancy(next)
      const picked = current?.ascendancies.find((item) => item.internalId === next)
      showToast(next ? `升华已换成${ascendancyLabel(picked?.name ?? next, language)}` : '已清除升华')
    }
    if (ascDirty) {
      setPending({
        title: '更换升华',
        message: '更换升华会清空各阶段的升华天赋，普通天赋保留。',
        run,
      })
      return
    }
    run()
  }

  const classSelect = (
    <select
      aria-label="角色"
      value={classes.some((item) => item.name === doc.planner.class) ? doc.planner.class : ''}
      disabled={status !== 'ready' || !tree}
      onChange={(event) => onClass(event.target.value)}
    >
      <option value="">选择角色</option>
      {classes.map((item) => (
        <option key={item.name} value={item.name}>{classLabel(item.name, language)}</option>
      ))}
    </select>
  )

  const ascendancySelect = (
    <select
      aria-label="升华"
      value={current?.ascendancies.some((item) => item.internalId === doc.ascendancy) ? doc.ascendancy ?? '' : ''}
      disabled={!current}
      onChange={(event) => onAscendancy(event.target.value)}
    >
      <option value="">未选择升华</option>
      {current?.ascendancies.map((item) => (
        <option key={item.internalId} value={item.internalId}>{ascendancyLabel(item.name, language)}</option>
      ))}
    </select>
  )

  return (
    <>
      {variant === 'fields' ? (
        <>
          <Row label="角色">{classSelect}</Row>
          <Row label="升华">{ascendancySelect}</Row>
        </>
      ) : null}
      {variant === 'chrome' ? (
        <>
          {classSelect}
          {ascendancySelect}
        </>
      ) : null}
      {variant === 'stack' ? (
        <>
          <label className="stack-field">
            <span>角色</span>
            {classSelect}
          </label>
          <label className="stack-field">
            <span>升华</span>
            {ascendancySelect}
          </label>
        </>
      ) : null}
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
    </>
  )
}
