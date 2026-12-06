import { createContext, useContext, useState, type ReactNode } from 'react'
import { SEED_CATALOG, type Catalog } from './catalog'
import { EMPTY_PASSIVE_IDS } from './passiveIds'
import { readGameCache, type GameData } from './loadGameData'
import type { TreeLocale } from './locale'

const LANGUAGE_KEY = 'poe2-bd-planner:language'

export type GameLanguage = 'zh-Hans' | 'zh-Hant'

function storedLanguage(): GameLanguage {
  const saved = localStorage.getItem(LANGUAGE_KEY)
  return saved === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans'
}

const GameDataContext = createContext<GameData & {
  status: 'loading' | 'ready'
  language: GameLanguage
  setLanguage: (language: GameLanguage) => void
  locale: TreeLocale | null
}>({
  status: 'loading',
  tree: null,
  treeError: null,
  locales: {},
  passiveIds: EMPTY_PASSIVE_IDS,
  catalog: SEED_CATALOG,
  manifest: null,
  language: 'zh-Hans',
  setLanguage: () => {},
  locale: null,
})

const cachedGameData: GameData & { status: 'ready' } = { status: 'ready', ...readGameCache() }

export function GameDataProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<GameLanguage>(storedLanguage)

  const setLanguage = (next: GameLanguage) => {
    setLanguageState(next)
    localStorage.setItem(LANGUAGE_KEY, next)
  }
  const locale = cachedGameData.locales[language] ?? cachedGameData.locales['zh-Hans'] ?? cachedGameData.locales['zh-Hant'] ?? null

  return (
    <GameDataContext.Provider value={{ ...cachedGameData, language, setLanguage, locale }}>
      {children}
    </GameDataContext.Provider>
  )
}

export function useGameData(): GameData & {
  status: 'loading' | 'ready'
  catalog: Catalog
  language: GameLanguage
  setLanguage: (language: GameLanguage) => void
  locale: TreeLocale | null
} {
  return useContext(GameDataContext)
}
