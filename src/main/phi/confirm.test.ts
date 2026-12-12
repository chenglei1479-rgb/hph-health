import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { AcpProviderPromptExecutor } from '../acp/provider-prompt-executor'
import type { ProviderPromptExecutionInput } from '../acp/provider-prompt-executor'
import { fetchProviderRequest } from '../settings/provider-fetch'
import {
  applyManualSpans,
  buildConfirmInstaller,
  parseConfirmDecision,
  previewFromResult
} from './confirm'
import {
  createVaultBackedGate,
  installMachineApproval,
  installPhiConfirmer,
  installPhiGate,
  releaseModelText
} from './gate'
import { createMemoryPhiVault } from './store'

describe('PHI pre-send confirmation', () => {
  it('builds a review page that escapes the de-identified text', () => {
    const preview = previewFromResult('患者：山田', [
      {
        start: 3,
        end: 5,
        category: 'PERSON_NAME',
        original: '山田',
        replacement: '[患者1]',
        shifted: false
      }
    ])
    expect(preview.text).toBe('患者：[患者1]')
    expect(preview.highlights).toEqual([{ start: 3, end: 8, category: 'PERSON_NAME' }])
    const script = buildConfirmInstaller(
      {
        text: `${preview.text}</script>`,
        highlights: preview.highlights,
        applicationReplacements: 0
      },
      {
        title: 'Review de-identified text',
        explanation: 'Highlighted text was replaced before sending.',
        confirm: 'Confirm send',
        cancel: 'Cancel',
        mark: 'Mark selection',
        details: 'Show the request being sent',
        applicationNote:
          'Text replaced inside the application instructions was handled automatically.'
      }
    )
    expect(script).toContain('\\u003c/script>')
    expect(script).not.toContain('</script>')
    expect(parseConfirmDecision('PHI_CONFIRM {"confirmed":false}')).toEqual({ confirmed: false })
    expect(
      parseConfirmDecision('PHI_CONFIRM {"confirmed":true,"extraSpans":[{"start":1,"end":2}]}')
    ).toEqual({
      confirmed: true,
      extraSpans: [{ start: 1, end: 2 }]
    })
  })

  it('replaces a manually marked span and restores it from the vault', () => {
    const source = '患者：[患者1] 未検出'
    const start = source.indexOf('未検出')
    const replaced = applyManualSpans(
      source,
      [{ start, end: start + '未検出'.length }],
      (original) => {
        expect(original).toBe('未検出')
        return '[追記1]'
      }
    )
    expect(replaced).toBe('患者：[患者1] [追記1]')
    expect(() => applyManualSpans('abc', [{ start: 2, end: 1 }], () => '[追記1]')).toThrow(
      /marked span/
    )
  })

  it('fails closed when the review is dismissed and does not call the model', async () => {
    installMachineApproval(() => true)
    installPhiGate(createVaultBackedGate(createMemoryPhiVault()))
    installPhiConfirmer(async () => ({ confirmed: false }))
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    const prompt = vi.fn(async (content: unknown) => {
      await fetchProviderRequest(fetchImpl, 'https://gateway.invalid/v1/messages', {
        method: 'POST',
        body: JSON.stringify({ content })
      })
      return { stopReason: 'end_turn' }
    })
    const executor = new AcpProviderPromptExecutor({
      backendGeneration: {
        openCodeUsageApi: () => undefined,
        current: { adapter: { nativeMcpEnabled: true, bridgeMcpAliasesEnabled: false } }
      }
    })
    const input = {
      session: {
        sessionId: 'phi-confirm',
        prompt,
        nextUpdate: async () => {
          await prompt.mock.results[0]?.value
          return { kind: 'stop', response: { stopReason: 'end_turn' } }
        }
      },
      content: '患者：山田 太郎',
      cwd: '/tmp/phi-confirm',
      frameworkId: 'claude-code',
      isCurrent: () => true,
      beforeDispatch: async () => 'active' as const,
      captureStop: () => true,
      onAccepted: () => undefined,
      routeNotification: () => undefined
    } as unknown as ProviderPromptExecutionInput
    try {
      await expect(executor.execute(input)).rejects.toThrow(/Sending cancelled/)
      expect(fetchImpl).not.toHaveBeenCalled()
      await expect(
        fetchProviderRequest(fetchImpl, 'https://gateway.invalid/v1/messages', {
          method: 'POST',
          body: JSON.stringify({ messages: [{ content: '患者：山田 太郎' }] })
        })
      ).rejects.toThrow(/Sending cancelled/)
      expect(fetchImpl).not.toHaveBeenCalled()
    } finally {
      installPhiConfirmer(null)
      installMachineApproval(null)
      installPhiGate({
        release: (text) => ({ text, replacements: [], warnings: [] }),
        restore: (text) => text
      })
    }
  })

  it('sends only after confirmation and redacts a span the user marked', async () => {
    const vault = createMemoryPhiVault()
    installMachineApproval(() => true)
    installPhiGate(createVaultBackedGate(vault))
    installPhiConfirmer(async (preview) => {
      expect(preview.text).not.toContain('山田')
      expect(preview.highlights.length).toBeGreaterThan(0)
      const start = preview.text.indexOf('未検出')
      return { confirmed: true, extraSpans: [{ start, end: start + '未検出'.length }] }
    })
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    const prompt = vi.fn(async (content: unknown) => {
      await fetchProviderRequest(fetchImpl, 'https://gateway.invalid/v1/messages', {
        method: 'POST',
        body: JSON.stringify({ content })
      })
      return { stopReason: 'end_turn' }
    })
    const executor = new AcpProviderPromptExecutor({
      backendGeneration: {
        openCodeUsageApi: () => undefined,
        current: { adapter: { nativeMcpEnabled: true, bridgeMcpAliasesEnabled: false } }
      }
    })
    try {
      await executor.execute({
        session: {
          sessionId: 'phi-mark',
          prompt,
          nextUpdate: async () => {
            await prompt.mock.results[0]?.value
            return { kind: 'stop', response: { stopReason: 'end_turn' } }
          }
        },
        content: [{ type: 'text', text: '所見に未検出と記載。患者：山田 太郎' }],
        cwd: '/tmp/phi-mark',
        frameworkId: 'claude-code',
        isCurrent: () => true,
        beforeDispatch: async () => 'active' as const,
        captureStop: () => true,
        onAccepted: () => undefined,
        routeNotification: () => undefined
      } as unknown as ProviderPromptExecutionInput)
      const sent = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)).content as Array<{
        text: string
      }>
      expect(sent[0].text).not.toContain('未検出')
      expect(sent[0].text).not.toContain('山田')
      expect(sent[0].text).toContain('[追記1]')
      expect(vault.store('/tmp/phi-mark').restore(sent[0].text)).toContain('未検出')
      // Later scans can wrap an existing pseudonym; both vault mappings remain local.
      expect(
        vault.store('/tmp/phi-mark').restore(vault.store('/tmp/phi-mark').restore(sent[0].text))
      ).toContain('山田')
    } finally {
      installPhiConfirmer(null)
      installMachineApproval(null)
      installPhiGate({
        release: (text) => ({ text, replacements: [], warnings: [] }),
        restore: (text) => text
      })
    }
  })

  // #160: the page shows the changed snippets first, keeps the whole request behind a detail, and its
  // buttons sit in a footer that cannot be scrolled away. The window used to open with the entire request
  // JSON in a growing <pre>, so the buttons could end up outside the viewport.
  it('summarises the changed snippets, hides the full request behind a detail and pins the buttons', () => {
    const script = buildConfirmInstaller(
      {
        text: '{"model":"gpt-5","instructions":"APP","input":[{"text":"患者：[患者1]"}]}',
        highlights: [{ start: 55, end: 60, category: 'PERSON_NAME' }],
        applicationReplacements: 2
      },
      {
        title: 'Review de-identified text',
        explanation: 'Highlighted text was replaced before sending.',
        confirm: 'Confirm send',
        cancel: 'Cancel',
        mark: 'Mark selection',
        details: 'Show the request being sent',
        applicationNote:
          'Text replaced inside the application instructions was handled automatically.'
      }
    )
    expect(script).toContain("document.createElement('ul')")
    expect(script).toContain("snippets.id = 'snippets'")
    expect(script).toContain("document.createElement('details')")
    expect(script).toContain('payload.labels.details')
    // Application-prompt replacements are reported, not listed as review work.
    expect(script).toContain('payload.applicationReplacements > 0')
    expect(script).toContain('payload.labels.applicationNote')
    // The footer is a flex child outside the scrolling <main>, so it cannot be pushed off screen.
    expect(script).toContain('main{flex:1 1 auto;overflow:auto')
    expect(script).toContain('footer{flex:none;display:flex')
    // Escape cancels, and the safe action owns the initial focus.
    expect(script).toContain("event.key === 'Escape'")
    expect(script).toContain('cancel.autofocus = true')
  })

  it('asks for confirmation from the desktop startup path', () => {
    const source = readFileSync(join(__dirname, '../index.ts'), 'utf8')
    const translateAt = source.indexOf('const translate = localeOwner.t.bind(localeOwner)')
    const confirmAt = source.indexOf('installPhiConfirmer(createElectronPhiConfirmer(translate))')
    const localeAt = source.indexOf("const locale = (await client.invokeHost('locale:snapshot'))")
    const approvalAt = source.indexOf('ensureMachineApprovalDeclaration(')
    expect(translateAt).toBeGreaterThan(-1)
    expect(confirmAt).toBeGreaterThan(translateAt)
    expect(localeAt).toBeGreaterThan(translateAt)
    expect(approvalAt).toBeGreaterThan(localeAt)
  })

  it('still redacts when no confirmer is installed', async () => {
    installPhiConfirmer(null)
    installMachineApproval(() => true)
    installPhiGate(createVaultBackedGate(createMemoryPhiVault()))
    const text = await releaseModelText('患者：山田 太郎', 'no-ui')
    expect(text).not.toContain('山田')
    installMachineApproval(null)
    installPhiGate({
      release: (value) => ({ text: value, replacements: [], warnings: [] }),
      restore: (value) => value
    })
  })
})
