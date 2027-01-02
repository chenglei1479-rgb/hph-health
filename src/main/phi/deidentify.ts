import type { PhiCategory, PhiSpan } from './detect'
import { detectPhi, insideUuidIdentifier, isAggregateAgeRule, isPatientMyNumber } from './detect'
import { formatShiftedDate } from './dates'
import { isPhiPlaceholder, PHI_PLACEHOLDER_LABELS as LABELS, type PhiStore } from './store'

export interface PhiReplacement {
  start: number
  end: number
  category: PhiCategory
  original: string
  replacement: string
  shifted: boolean
}

export interface PhiResult {
  text: string
  replacements: PhiReplacement[]
  warnings: string[]
}

export interface DeidentifyOptions {
  allowOriginal?: readonly string[]
  /**
   * Agent bookkeeping fields (`x-codex-*`, #244): an *unlabeled* insured-id shape there is a machine
   * id (a session or turn id), not an insurance card, so it is left alone. A labelled form still
   * masks: #159 keeps a patient number in a workspace path out of the envelope.
   */
  keepUnlabeledInsuredIds?: boolean
  /**
   * Machine tool fields (`function_call_output` / `arguments`, #266): a span that sits entirely inside
   * a canonical UUID is an artifact or version identifier — the id the agent must send back to name the
   * file it just wrote — not patient data. It is neither replaced nor counted. `detectPhi` still
   * reports the shape; this option is how the field scope decides, and user text does not pass it.
   * Labelled spans are excluded: a label states what the value is, so `被保険者番号 <uuid tail>` is
   * still an insured number and gets masked like any other.
   */
  keepUuidIdentifiers?: boolean
  /**
   * Machine tool fields: a bare ISO date there is the agent's own bookkeeping (run timestamps,
   * query windows), not a patient date. Blocking already exempts `date-bare-iso` in those fields;
   * leaving the value unshifted keeps the follow-up request free of review highlights.
   */
  keepBareIsoDates?: boolean
}

const HIGH_RISK = new Set<PhiCategory>(['MY_NUMBER', 'INSURER_NO', 'INSURED_ID', 'KARTE_NO'])

export const MY_NUMBER_WARNING = '研究データから削除してください'

function isHighRisk(span: PhiSpan): boolean {
  return HIGH_RISK.has(span.category) || span.ageGe90 === true
}

function contained(inner: PhiSpan, outer: PhiSpan): boolean {
  return (
    inner !== outer &&
    inner.start >= outer.start &&
    inner.end <= outer.end &&
    (inner.start > outer.start || inner.end < outer.end)
  )
}

function ageReplacement(span: PhiSpan, value: string): string {
  const label = span.text.match(/^(年齢\s*[:：]\s*|Age\s+|享年\s*)/)
  return label ? `${label[1]}${value}` : value
}

export function deidentify(
  text: string,
  store: PhiStore,
  options: DeidentifyOptions = {}
): PhiResult {
  // Scan the whole string on every request. Known vault substitutions are already masked;
  // do not turn e.g. 患者：[患者1] into a fresh placeholder on every tool hop.
  // A detection extending beyond a substitution still requires a new replacement.
  const protectedSpans = store
    .highlights(text)
    .filter((mark) => isPhiPlaceholder(text.slice(mark.start, mark.end)))
  const detected = detectPhi(text).filter(
    (span) =>
      !protectedSpans.some((mark) => span.start >= mark.start && span.end <= mark.end) &&
      (span.category !== 'MY_NUMBER' || isPatientMyNumber(text, span))
  )
  const spans = detected.filter((span) => !detected.some((other) => contained(span, other)))
  const allow = new Set(options.allowOriginal ?? [])
  const replacements: PhiReplacement[] = []
  const counts: Record<string, number> = {}
  let patientPseudonym = '[患者0]'

  const identifierSpans = spans.filter(
    (span) => span.category === 'KARTE_NO' || span.category === 'PERSON_NAME'
  )
  const primary = identifierSpans.find((span) => span.category === 'KARTE_NO') ?? identifierSpans[0]
  if (primary) {
    patientPseudonym = store.placeholder(primary.category, primary.text, LABELS[primary.category])
  }

  for (const span of spans) {
    // A labelled span is never kept: the same reason as in gate.ts — `被保険者番号 …` says what the
    // number is, and an identifier-shaped surrounding does not turn that into an artifact id.
    if (
      options.keepUuidIdentifiers &&
      !span.labeled &&
      insideUuidIdentifier(text, span.start, span.end)
    )
      continue
    if (options.keepUnlabeledInsuredIds && span.category === 'INSURED_ID' && !span.labeled) continue
    if (options.keepBareIsoDates && span.category === 'DATE' && span.rule === 'date-bare-iso')
      continue
    counts[span.category] = (counts[span.category] ?? 0) + 1
    if (!isHighRisk(span) && allow.has(span.text)) {
      store.log('allow', { [span.category]: 1 })
      continue
    }
    // #170: a mean age or a per-N-years rate denominator is a group statistic. Replacing it would
    // corrupt a number the model needs, and it identifies nobody.
    if (isAggregateAgeRule(span.rule)) continue
    if (span.category === 'DATE' && span.kind === 'document') continue
    if (span.category === 'DATE' && (span.ageGe90 || span.kind === 'age')) {
      const value = span.ageGe90 ? '90歳以上' : store.placeholder('DATE', span.text, LABELS.AGE)
      if (span.ageGe90) store.placeholder('DATE', span.text, LABELS.AGE)
      replacements.push({
        start: span.start,
        end: span.end,
        category: span.category,
        original: span.text,
        replacement: ageReplacement(span, value),
        shifted: false
      })
      continue
    }
    if (span.category === 'DATE' && span.parsed && span.shift !== false) {
      const replacement = formatShiftedDate(
        span.text,
        span.parsed,
        store.dateOffset(patientPseudonym)
      )
      store.rememberShift(replacement, span.text)
      replacements.push({
        start: span.start,
        end: span.end,
        category: span.category,
        original: span.text,
        replacement,
        shifted: true
      })
      continue
    }
    if (span === primary) {
      replacements.push({
        start: span.start,
        end: span.end,
        category: span.category,
        original: span.text,
        replacement: patientPseudonym,
        shifted: false
      })
      continue
    }
    const label = LABELS[span.category]
    replacements.push({
      start: span.start,
      end: span.end,
      category: span.category,
      original: span.text,
      replacement: store.placeholder(span.category, span.text, label),
      shifted: false
    })
  }

  let redacted = text
  for (const replacement of [...replacements].sort((a, b) => b.start - a.start)) {
    redacted =
      redacted.slice(0, replacement.start) +
      replacement.replacement +
      redacted.slice(replacement.end)
  }
  store.log('deidentify', counts)
  const warnings = spans.some((span) => span.category === 'MY_NUMBER') ? [MY_NUMBER_WARNING] : []
  return { text: redacted, replacements, warnings }
}
