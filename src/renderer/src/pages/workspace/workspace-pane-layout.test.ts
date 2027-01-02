import { describe, expect, it } from 'vitest'

import {
  CHAT_PANEL_MIN_WIDTH_PX,
  PREVIEW_PANEL_DEFAULT_WIDTH_PX,
  SIDEBAR_PANEL_DEFAULT_WIDTH_PX,
  SIDEBAR_PANEL_MAX_WIDTH_PX,
  SIDEBAR_PANEL_MIN_WIDTH_PX,
  budgetWorkspacePanes,
  clampSidebarWidthPx,
  readPersistedSidebarWidthPx,
  restoreSidebarWidthPx
} from './workspace-pane-layout'

describe('workspace pane layout', () => {
  it('clamps a corrupted 908px sidebar restore when the right pane is closed', () => {
    expect(clampSidebarWidthPx(908, { viewportWidth: 1280, previewOpen: false })).toBe(
      SIDEBAR_PANEL_MAX_WIDTH_PX
    )
    expect(
      restoreSidebarWidthPx(908, { viewportWidth: 1280, previewOpen: false })
    ).toBeLessThanOrEqual(SIDEBAR_PANEL_MAX_WIDTH_PX)
    expect(
      restoreSidebarWidthPx(908, { viewportWidth: 1280, previewOpen: false })
    ).toBeGreaterThanOrEqual(SIDEBAR_PANEL_MIN_WIDTH_PX)
  })

  it('falls back to the default sidebar width for missing or invalid persisted values', () => {
    expect(readPersistedSidebarWidthPx(null)).toBe(SIDEBAR_PANEL_DEFAULT_WIDTH_PX)
    expect(readPersistedSidebarWidthPx('not-a-width')).toBe(SIDEBAR_PANEL_DEFAULT_WIDTH_PX)
    expect(readPersistedSidebarWidthPx('908')).toBe(908)
    expect(restoreSidebarWidthPx('908', { viewportWidth: 1280, previewOpen: false })).toBe(
      SIDEBAR_PANEL_MAX_WIDTH_PX
    )
  })

  it('keeps a restored two-pane sidebar from crushing the chat column at 1280px', () => {
    const panes = budgetWorkspacePanes({
      viewportWidth: 1280,
      previewOpen: false,
      sidebarWidthPx: 908
    })

    expect(panes.sidebarWidthPx).toBeLessThanOrEqual(SIDEBAR_PANEL_MAX_WIDTH_PX)
    expect(panes.sidebarWidthPx).toBeGreaterThanOrEqual(SIDEBAR_PANEL_MIN_WIDTH_PX)
    expect(panes.chatWidthPx).toBeGreaterThanOrEqual(CHAT_PANEL_MIN_WIDTH_PX)
    expect(panes.previewWidthPx).toBe(0)
    expect(panes.sidebarWidthPx + panes.chatWidthPx).toBe(1280)
  })

  it('budgets three-pane 1280px widths so the chat composer stays usable', () => {
    const panes = budgetWorkspacePanes({
      viewportWidth: 1280,
      previewOpen: true,
      sidebarWidthPx: SIDEBAR_PANEL_DEFAULT_WIDTH_PX
    })

    expect(panes.sidebarWidthPx).toBe(SIDEBAR_PANEL_DEFAULT_WIDTH_PX)
    expect(panes.previewWidthPx).toBe(PREVIEW_PANEL_DEFAULT_WIDTH_PX)
    expect(panes.previewWidthPx).toBeLessThan(649)
    expect(panes.chatWidthPx).toBeGreaterThanOrEqual(480)
    expect(panes.sidebarWidthPx + panes.chatWidthPx + panes.previewWidthPx).toBe(1280)
  })
})
