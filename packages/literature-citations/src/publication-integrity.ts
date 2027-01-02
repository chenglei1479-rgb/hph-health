export const PUBLICATION_INTEGRITY_STATUS_FIELD = 'publicationIntegrityStatus'
export const PUBLICATION_INTEGRITY_NOTICE_DOI_FIELD = 'publicationIntegrityNoticeDoi'
export const PUBLICATION_INTEGRITY_NOTICE_DATE_FIELD = 'publicationIntegrityNoticeDate'

export type PublicationIntegrityStatus = 'retracted' | 'expression-of-concern' | 'corrected'

export type PublicationIntegrity = {
  status: PublicationIntegrityStatus
  noticeDoi?: string
  noticeDate?: string
}

const STATUS_RANK: Record<PublicationIntegrityStatus, number> = {
  corrected: 1,
  'expression-of-concern': 2,
  retracted: 3
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const normalizeDoi = (value: string): string =>
  value
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//iu, '')
    .replace(/^doi:\s*/iu, '')

const dateFromUnknown = (value: unknown): string | undefined => {
  if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 32)
  const record = asRecord(value)
  const parts = record?.['date-parts']
  if (!Array.isArray(parts) || !Array.isArray(parts[0])) return undefined
  const [year, month, day] = parts[0] as unknown[]
  if (typeof year !== 'number') return undefined
  const mm = typeof month === 'number' ? String(month).padStart(2, '0') : undefined
  const dd = typeof day === 'number' ? String(day).padStart(2, '0') : undefined
  return [String(year), mm, dd].filter(Boolean).join('-')
}

const statusFromUpdateType = (value: string): PublicationIntegrityStatus | undefined => {
  const normalized = value.trim().toLowerCase().replace(/[_-]+/gu, ' ')
  if (
    /\bretract(?:ion|ed)?\b/u.test(normalized) ||
    /\bwithdrawal\b/u.test(normalized) ||
    /\bremoval\b/u.test(normalized)
  )
    return 'retracted'
  if (/\bexpression of concern\b/u.test(normalized) || normalized === 'eoc')
    return 'expression-of-concern'
  if (
    /\bcorrect(?:ion|ed)\b/u.test(normalized) ||
    /\berratum\b/u.test(normalized) ||
    /\bcorrigendum\b/u.test(normalized)
  )
    return 'corrected'
  return undefined
}

const stronger = (
  current: PublicationIntegrity | undefined,
  incoming: PublicationIntegrity | undefined
): PublicationIntegrity | undefined => {
  if (!incoming) return current
  if (!current) return incoming
  if (STATUS_RANK[incoming.status] > STATUS_RANK[current.status]) return incoming
  if (STATUS_RANK[incoming.status] < STATUS_RANK[current.status]) return current
  return {
    status: current.status,
    noticeDoi: current.noticeDoi || incoming.noticeDoi,
    noticeDate: current.noticeDate || incoming.noticeDate
  }
}

const integrityFromUpdate = (update: unknown): PublicationIntegrity | undefined => {
  const record = asRecord(update)
  if (!record) return undefined
  const status = statusFromUpdateType(text(record.type) || text(record.label))
  if (!status) return undefined
  const noticeDoi = normalizeDoi(text(record.DOI) || text(record.doi))
  const noticeDate =
    dateFromUnknown(record.updated) ||
    dateFromUnknown(record.date) ||
    text(record.updated) ||
    undefined
  return {
    status,
    ...(noticeDoi ? { noticeDoi } : {}),
    ...(noticeDate ? { noticeDate } : {})
  }
}

export const readPublicationIntegrity = (
  typeFields: Record<string, unknown> | undefined
): PublicationIntegrity | undefined => {
  const status = text(typeFields?.[PUBLICATION_INTEGRITY_STATUS_FIELD])
  if (status !== 'retracted' && status !== 'expression-of-concern' && status !== 'corrected')
    return undefined
  const noticeDoi = normalizeDoi(text(typeFields?.[PUBLICATION_INTEGRITY_NOTICE_DOI_FIELD]))
  const noticeDate = text(typeFields?.[PUBLICATION_INTEGRITY_NOTICE_DATE_FIELD])
  return {
    status,
    ...(noticeDoi ? { noticeDoi } : {}),
    ...(noticeDate ? { noticeDate } : {})
  }
}

export const writePublicationIntegrity = (
  typeFields: Record<string, unknown>,
  integrity: PublicationIntegrity | undefined
): Record<string, unknown> => {
  if (!integrity) return typeFields
  return {
    ...typeFields,
    [PUBLICATION_INTEGRITY_STATUS_FIELD]: integrity.status,
    ...(integrity.noticeDoi
      ? { [PUBLICATION_INTEGRITY_NOTICE_DOI_FIELD]: integrity.noticeDoi }
      : {}),
    ...(integrity.noticeDate
      ? { [PUBLICATION_INTEGRITY_NOTICE_DATE_FIELD]: integrity.noticeDate }
      : {})
  }
}

export const mergePublicationIntegrity = (
  current: Record<string, unknown>,
  incoming: Record<string, unknown> | PublicationIntegrity | undefined
): Record<string, unknown> => {
  const next =
    incoming && 'status' in incoming && typeof incoming.status === 'string'
      ? (incoming as PublicationIntegrity)
      : readPublicationIntegrity(incoming as Record<string, unknown> | undefined)
  return writePublicationIntegrity(current, stronger(readPublicationIntegrity(current), next))
}

export const publicationIntegrityFromPubmed = (input: {
  publicationTypes?: readonly string[]
  fields?: Readonly<Record<string, readonly string[] | string | undefined>>
}): PublicationIntegrity | undefined => {
  const types = (input.publicationTypes ?? []).map((value) => value.trim().toLowerCase())
  const fieldValues = (name: string): string[] => {
    const value = input.fields?.[name]
    if (!value) return []
    return (Array.isArray(value) ? value : [value]).map((entry) => entry.trim()).filter(Boolean)
  }
  // Notices themselves must not be labeled as the retracted or corrected paper.
  if (types.includes('retraction of publication') || types.includes('published erratum')) {
    return undefined
  }
  if (types.includes('retracted publication')) {
    const notice = fieldValues('RIN')[0] || fieldValues('EIN')[0]
    return { status: 'retracted', ...(notice ? { noticeDoi: notice } : {}) }
  }
  if (types.includes('expression of concern')) return { status: 'expression-of-concern' }
  const erratumIn = fieldValues('EIN')[0]
  if (erratumIn) return { status: 'corrected', noticeDoi: erratumIn }
  return undefined
}

export const publicationIntegrityFromCrossref = (
  message: Record<string, unknown> | undefined
): PublicationIntegrity | undefined => {
  if (!message) return undefined
  // `update-to` means this DOI is the notice, not the paper that was updated.
  const updatedBy = message['updated-by']
  let integrity: PublicationIntegrity | undefined
  if (Array.isArray(updatedBy)) {
    for (const update of updatedBy) integrity = stronger(integrity, integrityFromUpdate(update))
  }
  const relation = asRecord(message.relation)
  if (relation) {
    for (const [kind, value] of Object.entries(relation)) {
      const status = statusFromUpdateType(kind)
      if (!status) continue
      const entries = Array.isArray(value) ? value : [value]
      for (const entry of entries) {
        const record = asRecord(entry)
        const noticeDoi = normalizeDoi(text(record?.id) || text(record?.DOI) || text(entry))
        integrity = stronger(integrity, {
          status,
          ...(noticeDoi ? { noticeDoi } : {})
        })
      }
    }
  }
  return integrity
}

export const publicationIntegrityFromOpenAlex = (
  work: Record<string, unknown> | undefined
): PublicationIntegrity | undefined =>
  work?.is_retracted === true ? { status: 'retracted' } : undefined

export const publicationIntegrityFromRis = (record: string): PublicationIntegrity | undefined => {
  const notes = record
    .split(/\r?\n/u)
    .filter((line) => /^[ \t]*(?:N1|N2|KW|M1)[ \t]+-/u.test(line))
    .map((line) => line.replace(/^[ \t]*[A-Z0-9]{2}[ \t]+-[ \t]*/u, ''))
    .join(' ')
    .toLowerCase()
  if (!notes) return undefined
  if (/\bretracted(?: publication)?\b/u.test(notes) && !/\bretraction of\b/u.test(notes))
    return { status: 'retracted' }
  if (/\bexpression of concern\b/u.test(notes)) return { status: 'expression-of-concern' }
  if (/\b(?:erratum|correction|corrected)\b/u.test(notes) && !/\bpublished erratum\b/u.test(notes))
    return { status: 'corrected' }
  return undefined
}

export const publicationIntegrityFromSource = (source: {
  provider?: string
  rawMetadata?: unknown
}): PublicationIntegrity | undefined => {
  const raw = asRecord(source.rawMetadata)
  if (!raw) return undefined
  if (source.provider === 'crossref' || raw['updated-by'] || raw.relation)
    return publicationIntegrityFromCrossref(raw)
  if (source.provider === 'openalex' || 'is_retracted' in raw)
    return publicationIntegrityFromOpenAlex(raw)
  const pubmed = asRecord(raw.normalizedRecord)
  if (source.provider === 'pubmed' || pubmed) {
    return readPublicationIntegrity(asRecord(pubmed?.typeFields) ?? undefined)
  }
  return undefined
}
