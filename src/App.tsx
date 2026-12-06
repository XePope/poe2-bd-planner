import { useEffect } from 'react'
import { GameDataProvider } from './data/GameDataContext'
import { Shell } from './components/layout/Shell'
import { DRAFT_KEY } from './model/document'
import { useBuildStore } from './store/buildStore'

function DraftSaver() {
  const doc = useBuildStore((state) => state.doc)
  const markDraft = useBuildStore((state) => state.markDraft)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(doc))
      markDraft(Date.now())
    }, 400)
    return () => window.clearTimeout(timer)
  }, [doc, markDraft])

  return null
}

export default function App() {
  return (
    <GameDataProvider>
      <DraftSaver />
      <Shell />
    </GameDataProvider>
  )
}
