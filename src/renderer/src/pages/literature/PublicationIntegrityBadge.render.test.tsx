// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { i18next } from '@/i18n'
import { PublicationIntegrityBadge, PublicationIntegrityNotice } from './PublicationIntegrityBadge'

const item = (
  status?: string,
  extra: Record<string, unknown> = {}
): { typeFields: Record<string, unknown> } => ({
  typeFields: status
    ? {
        publicationIntegrityStatus: status,
        publicationIntegrityNoticeDoi: '10.1000/notice',
        publicationIntegrityNoticeDate: '2024-05-01',
        ...extra
      }
    : extra
})

describe('publication integrity badges', () => {
  it('renders retracted, expression of concern, corrected, and clean states', async () => {
    await i18next.changeLanguage('en')
    const { rerender } = render(<PublicationIntegrityBadge item={item('retracted')} compact />)
    expect(screen.getByText('Retracted')).toBeTruthy()
    rerender(<PublicationIntegrityBadge item={item('expression-of-concern')} compact />)
    expect(screen.getByText('Expression of Concern')).toBeTruthy()
    rerender(<PublicationIntegrityBadge item={item('corrected')} compact />)
    expect(screen.getByText('Corrected')).toBeTruthy()
    rerender(<PublicationIntegrityBadge item={item()} />)
    expect(screen.queryByText('Retracted')).toBeNull()
    expect(screen.queryByText('Expression of Concern')).toBeNull()
    expect(screen.queryByText('Corrected')).toBeNull()
  })

  it('shows the notice DOI and date in the detail warning', async () => {
    await i18next.changeLanguage('en')
    render(<PublicationIntegrityNotice item={item('retracted')} />)
    expect(screen.getByRole('alert').textContent).toContain('Retracted')
    expect(screen.getByRole('alert').textContent).toContain('10.1000/notice')
    expect(screen.getByRole('alert').textContent).toContain('2024-05-01')
  })

  it('localizes badge labels in Japanese and Chinese', async () => {
    await i18next.changeLanguage('ja')
    const { rerender } = render(<PublicationIntegrityBadge item={item('retracted')} />)
    expect(screen.getByText('撤回済み')).toBeTruthy()
    await i18next.changeLanguage('zh-Hans')
    rerender(<PublicationIntegrityBadge item={item('retracted')} />)
    expect(screen.getByText('已撤稿')).toBeTruthy()
    await i18next.changeLanguage('en')
  })
})
