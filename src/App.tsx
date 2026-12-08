import { useEffect } from 'react'
import { GameDataProvider } from './data/GameDataContext'
import { Shell } from './components/layout/Shell'
import { useBuildStore } from './store/buildStore'
import { startBridge } from './mcp/bridge'

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

function McpBridge() {
  useEffect(() => {
    if (!isTauri) return
    let dispose: (() => void) | undefined
    void startBridge().then((stop) => { dispose = stop })
    return () => { dispose?.() }
  }, [])
  return null
}

function DraftSaver() {
  const doc = useBuildStore((state) => state.doc)
  const commitDoc = useBuildStore((state) => state.commitDoc)
  const markDraft = useBuildStore((state) => state.markDraft)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      commitDoc()
      markDraft(Date.now())
    }, 400)
    return () => window.clearTimeout(timer)
  }, [doc, commitDoc, markDraft])

  return null
}

export default function App() {
  return (
    <GameDataProvider>
      <DraftSaver />
      <McpBridge />
      <Shell />
    </GameDataProvider>
  )
}
