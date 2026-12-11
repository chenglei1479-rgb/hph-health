import { WORKFLOW_MODE_ANALYSIS_LINE } from '../../../../shared/deliverable-next-step'
import {
  consultationPackExportPrompt,
  guardDeliverableOutboundText,
  isDeliverablePackage,
  mentorPackAgentInstruction
} from './deliverable-packages'

// Same set as MedicalResearchLaunchpad. Kept here so prompt assembly does not import the page.
type MedicalResearchWorkflow =
  | 'mentor-pack'
  | 'consultation-pack'
  | 'writing-pack'
  | 'novelty'
  | 'evidence'
  | 'protocol'
  | 'analysis'
  | 'manuscript'
  | 'academic-english'

type Translate = (key: string, options?: Record<string, string>) => string

const startingPointLabel = (t: Translate, workflow: MedicalResearchWorkflow): string => {
  switch (workflow) {
    case 'mentor-pack':
      return t('Mentor discussion pack')
    case 'consultation-pack':
      return t('Data audit and statistical consultation pack')
    case 'writing-pack':
      return t('Conference abstract or English draft')
    case 'novelty':
      return t('Research novelty check')
    case 'evidence':
      return t('Literature review')
    case 'protocol':
      return t('Study planning')
    case 'analysis':
      return t('Data analysis')
    case 'manuscript':
      return t('Manuscript writing')
    case 'academic-english':
      return t('Academic English writing')
  }
}

// What the doctor sees and can edit. Internal mode lines and operating instructions stay out.
export const visibleResearchPrompt = (
  t: Translate,
  workflow: MedicalResearchWorkflow,
  theme: string
): string =>
  t(
    'Start a reviewable medical research workflow for “{{theme}}”, beginning with {{startingPoint}}. Show the first stage as an editable draft, identify the evidence or data needed, and ask the researcher to confirm or revise it before proceeding. Respond in the app’s selected language.',
    { theme, startingPoint: startingPointLabel(t, workflow) }
  )

const analysisInstructions = (t: Translate): string =>
  t(
    'For data analysis, ask the researcher to attach a CSV of fictional data. During the beta, use fictional data only; de-identified real data is allowed only in an institution-approved pilot. Preserve the original and stop if direct identifiers or likely patient identifiers are found; do not reproduce them. First provide a reviewable data profile: row and column counts, schema, variable names and types, units, coding, duplicates, ranges, missingness by variable, and appropriate descriptive statistics. Explain limitations and any data-quality decisions. Recommend a statistical plan based on the design, outcomes, distributions, sample size, and missingness; state assumptions, alternatives, effect measures, and missing-data handling. Propose Table 1 and figure specifications. Then stop and wait for explicit researcher approval of the plan. Only after approval run Python or R. Provide the exact reproducible code, software and package versions, input-file checksum, parameters, and generated tables and figures. Report only computed results with effect sizes and uncertainty, then draft Methods and Results from those outputs and request researcher review. If the environment cannot execute an analysis or generate an artifact, say so and provide the code as a draft instead of claiming completion.'
  )

const noveltyInstructions = (t: Translate): string =>
  t(
    'For a novelty check, draft Japanese and English search terms and exact queries for PubMed, Crossref, OpenAlex, and ClinicalTrials.gov. Ask the researcher to approve the search plan first. Search only available sources and record each source, query, date, result count, and limit. If a connector is unavailable, mark it as not searched. Provide the official jRCT search page (https://jrct.mhlw.go.jp/search?language=en) for manual checking; do not scrape it or claim it was searched automatically. After searching, deduplicate prior studies and map established or conflicting evidence, underrepresented populations or outcomes, method gaps, ongoing trials, and possible novelty opportunities. Link every finding to its source. Label novelty as tentative, explain coverage limits, and never infer that no prior work exists from zero results. Ask the researcher to validate the Research Gap Map and novelty claim.'
  )

const academicEnglishInstructions = (t: Translate): string =>
  t(
    'For Japanese-to-English biomedical writing, infer Methods, Results, or Discussion only from supplied context; ask if it is ambiguous. Preserve facts, study details, numbers, citations, uncertainty, and causal strength. Write idiomatic, section-appropriate academic English and explain key choices in the selected app language; show aligned Japanese and English when useful. Follow journal style only after checking current author instructions; otherwise label it general biomedical style. Never invent methods, results, claims, or references. Flag missing context and request researcher approval before finalizing.'
  )

const deliverableInstructions = (t: Translate, workflow: MedicalResearchWorkflow): string => {
  if (!isDeliverablePackage(workflow)) return ''
  const mentor = workflow === 'mentor-pack' ? `\n${mentorPackAgentInstruction(t)}` : ''
  const consultation =
    workflow === 'consultation-pack' ? `\n${consultationPackExportPrompt(t)}` : ''
  return guardDeliverableOutboundText(
    `${t('Load the research-deliverables skill for {{researchPackage}}. Confirm required inputs and the output checklist before starting. Mark missing evidence and unexecuted analyses explicitly.', { researchPackage: startingPointLabel(t, workflow) })}\nPackage mode: ${workflow}${mentor}${consultation}`
  )
}

// System-prompt text for the project. The composer must not repeat it.
export const workflowAgentContextPrefix = (
  t: Translate,
  workflow: MedicalResearchWorkflow
): string => {
  const parts: string[] = []
  if (workflow === 'analysis') {
    parts.push(WORKFLOW_MODE_ANALYSIS_LINE, analysisInstructions(t))
  }
  if (workflow === 'novelty') parts.push(noveltyInstructions(t))
  if (workflow === 'academic-english') parts.push(academicEnglishInstructions(t))
  const deliverable = deliverableInstructions(t, workflow)
  if (deliverable) parts.push(deliverable)
  return parts.join('\n\n')
}

// Appended to Agent Context when a follow-up is actually sent, not shown in the input.
export const followUpContextAddition = (
  t: Translate,
  workflow: 'analysis' | 'writing-pack'
): string =>
  workflow === 'analysis'
    ? `${analysisInstructions(t)}\n${WORKFLOW_MODE_ANALYSIS_LINE}`
    : deliverableInstructions(t, workflow)
