import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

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

const readWorkspaceSource = (fileName: string): string =>
  readFileSync(resolve(__dirname, fileName), 'utf8')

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

  it('keeps the center chat column and main-content on a full-height flex chain', () => {
    const panelLayoutSource = readWorkspaceSource('workspace-panel-layout.tsx')
    const workspacePageSource = readWorkspaceSource('WorkspacePage.tsx')
    const conversationPanelSource = readWorkspaceSource('ConversationPanel.tsx')

    expect(panelLayoutSource).toContain('id="center-panel"')
    expect(panelLayoutSource).toContain('className="flex h-full min-h-0 min-w-0 flex-col"')
    expect(workspacePageSource).toContain('flex h-full min-h-0 min-w-[360px] flex-1 flex-col')
    expect(conversationPanelSource).toContain('id="main-content"')
    expect(conversationPanelSource).toContain(
      'className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"'
    )
    expect(conversationPanelSource).not.toContain(
      '<ResizablePanel id="main-content" defaultSize="60%" minSize="30%">'
    )
    expect(conversationPanelSource).toContain(
      'className="relative flex h-full min-w-0 flex-col overflow-hidden bg-bg-10 p-[6px] pl-4 max-md:p-0"'
    )
  })

  it('drops the 144px closed-preview bottom pad at 1280px so the composer is not clipped', () => {
    const workspacePageSource = readWorkspaceSource('WorkspacePage.tsx')

    // At 1280px the new-conversation composer sits left of the corner utility buttons, so
    // that closed-preview state drops the 144px pad. Active sessions keep the pad because
    // their bottom-docked composer would otherwise sit under those buttons. Narrower
    // desktop widths still reserve the clearance.
    expect(workspacePageSource).toContain("? 'md:pb-36'")
    expect(workspacePageSource).toContain(": 'md:pb-36 xl:pb-0'")
    expect(workspacePageSource).toContain('activeSession')
    expect(workspacePageSource).not.toContain("isPreviewPanelCollapsed ? 'md:pb-36' : ''")
    expect(workspacePageSource).not.toContain("isPreviewPanelCollapsed ? 'md:pb-36 xl:pb-0' : ''")
  })
})
