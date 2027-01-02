import { useTranslation } from 'react-i18next'
import { readPublicationIntegrity } from '@aipoch/literature-citations/integrity'
import type { LiteratureItemInput } from '@aipoch/literature-library/item'

const BADGE_CLASS = {
  retracted: 'bg-red-700 text-white',
  'expression-of-concern': 'bg-amber-500 text-amber-950',
  corrected: 'bg-bg-200 text-muted-foreground'
} as const

function publicationIntegrityLabel(
  status: 'retracted' | 'expression-of-concern' | 'corrected',
  t: (key: string) => string
): string {
  if (status === 'retracted') return t('Retracted')
  if (status === 'expression-of-concern') return t('Expression of Concern')
  return t('Corrected')
}

export function PublicationIntegrityBadge({
  item,
  compact = false
}: {
  item: Pick<LiteratureItemInput, 'typeFields'>
  compact?: boolean
}): React.JSX.Element | null {
  const { t } = useTranslation()
  const integrity = readPublicationIntegrity(item.typeFields)
  if (!integrity) return null
  const label = publicationIntegrityLabel(integrity.status, t)
  return (
    <span
      data-publication-integrity={integrity.status}
      className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-semibold leading-4 ${BADGE_CLASS[integrity.status]}`}
    >
      {label}
      {!compact && integrity.noticeDate ? ` · ${integrity.noticeDate}` : null}
    </span>
  )
}

export function PublicationIntegrityNotice({
  item
}: {
  item: Pick<LiteratureItemInput, 'typeFields'>
}): React.JSX.Element | null {
  const { t } = useTranslation()
  const integrity = readPublicationIntegrity(item.typeFields)
  if (!integrity) return null
  const label = publicationIntegrityLabel(integrity.status, t)
  const detail = [integrity.noticeDoi, integrity.noticeDate].filter(Boolean).join(' · ')
  return (
    <div
      role={integrity.status === 'corrected' ? 'status' : 'alert'}
      data-publication-integrity-notice={integrity.status}
      className={`rounded-md border px-3 py-2 text-sm ${
        integrity.status === 'retracted'
          ? 'border-red-700 bg-red-50 text-red-950'
          : integrity.status === 'expression-of-concern'
            ? 'border-amber-500 bg-amber-50 text-amber-950'
            : 'border-border-300 bg-bg-200 text-foreground'
      }`}
    >
      <p className="font-semibold">{label}</p>
      {integrity.status === 'retracted' ? (
        <p className="mt-1">{t('This paper has been retracted. Do not rely on its findings.')}</p>
      ) : integrity.status === 'expression-of-concern' ? (
        <p className="mt-1">
          {t(
            'An expression of concern has been issued for this paper. Review the notice before use.'
          )}
        </p>
      ) : (
        <p className="mt-1">{t('A correction has been published for this paper.')}</p>
      )}
      {detail ? (
        <p className="mt-1 text-xs">
          {t('Notice')}: {detail}
        </p>
      ) : null}
    </div>
  )
}
