// Pixel bounds for the desktop workspace split. Percentage defaults drifted when the chat column
// was a raw flex child: a 16% sidebar next to a flex-grow:1 chat expanded toward ~908px after
// restart with the right pane closed. Persist pixels and clamp them on restore.

export const SIDEBAR_PANEL_DEFAULT_WIDTH_PX = 256
export const SIDEBAR_PANEL_MIN_WIDTH_PX = 220
export const SIDEBAR_PANEL_MAX_WIDTH_PX = 320
export const CHAT_PANEL_MIN_WIDTH_PX = 360
export const PREVIEW_PANEL_DEFAULT_WIDTH_PX = 360
export const PREVIEW_PANEL_MIN_WIDTH_PX = 320
export const PREVIEW_PANEL_MAX_WIDTH_PX = 480
export const WORKSPACE_PANE_HANDLE_PX = 1
export const SIDEBAR_WIDTH_STORAGE_KEY = 'open-science.workspace.sidebar-width-px'

export type WorkspacePaneBudgetInput = {
  viewportWidth: number
  previewOpen: boolean
  sidebarWidthPx?: number
  previewWidthPx?: number
}

export type WorkspacePaneBudget = {
  sidebarWidthPx: number
  chatWidthPx: number
  previewWidthPx: number
}

const isFiniteNumber = (value: number): boolean => Number.isFinite(value)

export const readPersistedSidebarWidthPx = (raw: string | null): number => {
  if (raw == null || raw.trim() === '') return SIDEBAR_PANEL_DEFAULT_WIDTH_PX
  const parsed = Number(raw)
  if (!isFiniteNumber(parsed) || parsed <= 0) return SIDEBAR_PANEL_DEFAULT_WIDTH_PX
  return parsed
}

export const clampSidebarWidthPx = (
  widthPx: number,
  options: { viewportWidth: number; previewOpen: boolean }
): number => {
  const viewportWidth = Math.max(0, options.viewportWidth)
  const reservedPreview = options.previewOpen
    ? PREVIEW_PANEL_MIN_WIDTH_PX + WORKSPACE_PANE_HANDLE_PX
    : 0
  const maxForViewport = Math.max(
    SIDEBAR_PANEL_MIN_WIDTH_PX,
    viewportWidth - CHAT_PANEL_MIN_WIDTH_PX - reservedPreview - WORKSPACE_PANE_HANDLE_PX
  )
  const maxWidth = Math.min(SIDEBAR_PANEL_MAX_WIDTH_PX, maxForViewport)
  if (!isFiniteNumber(widthPx)) return SIDEBAR_PANEL_DEFAULT_WIDTH_PX
  return Math.min(maxWidth, Math.max(SIDEBAR_PANEL_MIN_WIDTH_PX, Math.round(widthPx)))
}

export const restoreSidebarWidthPx = (
  raw: string | number | null,
  options: { viewportWidth: number; previewOpen: boolean }
): number => {
  const parsed = typeof raw === 'number' ? raw : readPersistedSidebarWidthPx(raw)
  return clampSidebarWidthPx(parsed, options)
}

export const budgetWorkspacePanes = ({
  viewportWidth,
  previewOpen,
  sidebarWidthPx = SIDEBAR_PANEL_DEFAULT_WIDTH_PX,
  previewWidthPx = PREVIEW_PANEL_DEFAULT_WIDTH_PX
}: WorkspacePaneBudgetInput): WorkspacePaneBudget => {
  const sidebar = clampSidebarWidthPx(sidebarWidthPx, { viewportWidth, previewOpen })
  if (!previewOpen) {
    return {
      sidebarWidthPx: sidebar,
      chatWidthPx: Math.max(CHAT_PANEL_MIN_WIDTH_PX, viewportWidth - sidebar),
      previewWidthPx: 0
    }
  }

  const maxPreview = Math.min(
    PREVIEW_PANEL_MAX_WIDTH_PX,
    Math.max(
      PREVIEW_PANEL_MIN_WIDTH_PX,
      viewportWidth - sidebar - CHAT_PANEL_MIN_WIDTH_PX - WORKSPACE_PANE_HANDLE_PX * 2
    )
  )
  const preview = Math.min(
    maxPreview,
    Math.max(PREVIEW_PANEL_MIN_WIDTH_PX, Math.round(previewWidthPx))
  )
  const chat = Math.max(CHAT_PANEL_MIN_WIDTH_PX, viewportWidth - sidebar - preview)
  return {
    sidebarWidthPx: sidebar,
    chatWidthPx: chat,
    previewWidthPx: preview
  }
}

export const loadPersistedSidebarWidthPx = (
  storage: Pick<Storage, 'getItem'> | undefined,
  options: { viewportWidth: number; previewOpen: boolean }
): number => {
  try {
    return restoreSidebarWidthPx(storage?.getItem(SIDEBAR_WIDTH_STORAGE_KEY) ?? null, options)
  } catch {
    return SIDEBAR_PANEL_DEFAULT_WIDTH_PX
  }
}

export const persistSidebarWidthPx = (
  storage: Pick<Storage, 'setItem'> | undefined,
  widthPx: number,
  options: { viewportWidth: number; previewOpen: boolean }
): number => {
  const clamped = clampSidebarWidthPx(widthPx, options)
  try {
    storage?.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clamped))
  } catch {
    // Ignore quota or privacy-mode storage failures; the in-memory clamp still applies.
  }
  return clamped
}
