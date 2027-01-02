import { afterEach, describe, expect, it, vi } from 'vitest'

const windows: Array<{
  show: ReturnType<typeof vi.fn>
  focus: ReturnType<typeof vi.fn>
  moveTop: ReturnType<typeof vi.fn>
  setAlwaysOnTop: ReturnType<typeof vi.fn>
  isDestroyed: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  once: ReturnType<typeof vi.fn>
  loadURL: ReturnType<typeof vi.fn>
  webContents: {
    on: ReturnType<typeof vi.fn>
    executeJavaScript: ReturnType<typeof vi.fn>
  }
}> = []

vi.mock('electron', () => ({
  BrowserWindow: class {
    show = vi.fn()
    focus = vi.fn()
    moveTop = vi.fn()
    setAlwaysOnTop = vi.fn()
    isDestroyed = vi.fn(() => false)
    close = vi.fn()
    on = vi.fn()
    once = vi.fn()
    loadURL = vi.fn(async () => undefined)
    webContents = {
      on: vi.fn(),
      executeJavaScript: vi.fn(async () => undefined)
    }
    constructor() {
      windows.push(this)
    }
  }
}))

describe('privacy review window visibility', () => {
  afterEach(() => {
    windows.length = 0
    vi.resetModules()
  })

  it('shows and focuses the native review window so a doctor can confirm it', async () => {
    const { reviewPhiPreviewInElectron } = await import('./confirm-window')
    const pending = reviewPhiPreviewInElectron(
      {
        text: '患者：[患者1]',
        highlights: [{ start: 3, end: 8, category: 'PERSON_NAME' }],
        applicationReplacements: 0
      },
      {
        title: 'Review de-identified text',
        explanation: 'Confirm to send.',
        confirm: 'Confirm send',
        cancel: 'Cancel',
        mark: 'Mark selection',
        details: 'Show the request being sent',
        applicationNote: 'Handled automatically.'
      },
      { parent: { isDestroyed: () => false } as never }
    )
    await vi.waitFor(() => expect(windows).toHaveLength(1))
    const win = windows[0]!
    await vi.waitFor(() => expect(win.show).toHaveBeenCalled())
    expect(win.focus).toHaveBeenCalled()
    expect(win.moveTop).toHaveBeenCalled()
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true)
    const closed = win.on.mock.calls.find((call) => call[0] === 'closed')?.[1] as
      (() => void) | undefined
    closed?.()
    await expect(pending).resolves.toEqual({ confirmed: false })
  })
})
