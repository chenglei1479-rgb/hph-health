import { detectPhi, isAggregateAgeRule, type PhiSpan } from '../../phi/detect'
import { assertModelBoundTextReleased, PhiGateError } from '../../phi/gate'
import { hasOnlyOrdinaryLabelPhi } from '../../phi/ordinary-label'

// detectPhi treats an entire short Japanese string as a personal name. Aggregate labels such as
// 男性 / 内科 are that shape. The connector query gate ignores only that whole-string guess;
// labeled names and structured identifiers still go through guardProviderBody → releaseModelText.
const NAME_GUESS_MARK = /患者|氏名|さん|Pt:|キーパーソン|長男|長女|娘の/

const isWholeStringNameGuess = (text: string, span: PhiSpan): boolean => {
  if (span.category !== 'PERSON_NAME' && span.category !== 'PHYSICIAN_NAME') return false
  if (span.text !== text.trim()) return false
  return !NAME_GUESS_MARK.test(text)
}

export const hasReleasablePatientPhi = (text: string): boolean =>
  detectPhi(text).some(
    (span) =>
      !isWholeStringNameGuess(text, span) &&
      // #170: a mean age or a per-N-years rate denominator is a group statistic, not patient data.
      !isAggregateAgeRule(span.rule)
  )

export const PHI_OUTPUT_BLOCK_MESSAGE =
  'This output was withheld because it contains patient information. Print only aggregates with direct identifiers removed.'

/**
 * Full provider PHI gate for one string already known to contain patient PHI.
 * `guardProviderBody` scans non-JSON text with `releaseModelText` (detectPhi + deidentify).
 * A refused send becomes `onRefuse` and never echoes the original spans.
 */
export const releaseTextThroughPhiGate = async (
  text: string,
  projectId: string,
  onRefuse: string
): Promise<string> => {
  try {
    const spans = detectPhi(text)
    if (spans.length > 0 && hasOnlyOrdinaryLabelPhi(text, spans)) {
      // Preserve only the reviewed subset of main's label exception; exercise the installed
      // scanner, approval reader and review deadline. Faults must never return the label.
      await assertModelBoundTextReleased('', projectId)
      return text
    }
    const released = await assertModelBoundTextReleased(text, projectId)
    if (hasReleasablePatientPhi(text) && released === text) return onRefuse
    return released
  } catch (error) {
    // A detected-patient refusal can return a fixed message. Infrastructure/review failures
    // (including timeouts) stop the enclosing send instead of being converted into output.
    if (error instanceof PhiGateError && error.spans.length > 0) return onRefuse
    throw error
  }
}
