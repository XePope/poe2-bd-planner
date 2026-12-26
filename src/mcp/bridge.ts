import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { readGameCache } from '../data/loadGameData'
import { downloadOfficialBuild, downloadStageBuilds } from '../model/officialBuild'
import { useBuildStore } from '../store/buildStore'
import { executeTool, type Envelope, type ToolDeps, type ToolRequest } from './toolRegistry'

interface ToolCallEvent {
  id: string
  domain: string
  request: ToolRequest
}

function depsFromStore(): ToolDeps {
  return {
    game: readGameCache(),
    listBuilds: () => useBuildStore.getState().listBuilds(),
    activeId: () => useBuildStore.getState().registry.activeId,
    getDoc: (id) => useBuildStore.getState().getBuildDoc(id),
    revision: (id) => useBuildStore.getState().buildRevision(id ?? ''),
    getSourcePath: (id) => {
      const state = useBuildStore.getState()
      const entry = state.registry.builds.find((item) => item.id === (id || state.registry.activeId))
      return entry?.sourcePath ?? null
    },
    isDirty: (id) => {
      const state = useBuildStore.getState()
      const entry = state.registry.builds.find((item) => item.id === (id || state.registry.activeId))
      return entry?.dirty ?? false
    },
    mutate: (id, fn) => useBuildStore.getState().applyToBuild(id, fn),
    create: () => useBuildStore.getState().newBuild(),
    open: (doc, sourcePath) => useBuildStore.getState().openBuild(doc, sourcePath),
    select: (id) => useBuildStore.getState().selectBuild(id),
    close: (id) => useBuildStore.getState().closeBuild(id),
    markSaved: (id, path) => useBuildStore.getState().markSaved(id, path),
    readFile: (path) => invoke<string>('mcp_read_file', { path }),
    writeFile: (path, content) => invoke<void>('mcp_write_file', { path, content }),
    download: (doc, mode) => (mode === 'stage' ? downloadStageBuilds(doc) : downloadOfficialBuild(doc)),
  }
}

/** 在 Web 环境也能跑的入口：Rust 侧拿不到它，仅用于直接测试与本地调试。 */
export function runTool(domain: string, request: ToolRequest): Promise<Envelope> {
  return executeTool(domain, request, depsFromStore())
}

export async function startBridge(): Promise<() => void> {
  const unlisten = await listen<ToolCallEvent>('mcp-tool-call', async (event) => {
    const { id, domain, request } = event.payload
    let result: Envelope
    try {
      result = await executeTool(domain, request, depsFromStore())
    } catch (error) {
      result = {
        ok: false,
        code: 'INTERNAL',
        data: null,
        warnings: [],
        error: { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) },
        state: {
          active_build_id: '',
          build_id: request?.build_id ?? '',
          revision: 0,
          dirty: false,
        },
      }
    }
    await invoke('mcp_respond', { id, result })
  })
  return unlisten
}
