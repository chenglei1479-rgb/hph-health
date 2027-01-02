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
  | 'reviewer-response'
  | 'draft-review'

type Translate = (key: string, options?: Record<string, string>) => string

const startingPointLabel = (t: Translate, workflow: MedicalResearchWorkflow): string => {
  switch (workflow) {
    case 'mentor-pack':
      return t('Research plan and RQ pack')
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
    case 'reviewer-response':
      return t('Respond to reviewers and revise the English manuscript')
    case 'draft-review':
      return t('Review colleague and trainee drafts')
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
    'For data analysis, ask the researcher to attach a CSV of fictional data. During the beta, use fictional data only; de-identified real data is allowed only in an institution-approved pilot. Preserve the original and stop if direct identifiers or likely patient identifiers are found; do not reproduce them. First provide a reviewable data profile and cleaning notes: row and column counts, schema, variable names and types, units, coding, duplicates, ranges, missingness by variable, and appropriate descriptive statistics. Explain limitations and any data-quality decisions. Recommend a statistical plan based on the design, outcomes, distributions, sample size, and missingness; state assumptions, alternatives, effect measures, and missing-data handling. Propose Table 1 baseline characteristics, univariate and multivariate analyses, and Kaplan-Meier survival curves when time-to-event outcomes are present, plus other figure specifications. Then stop and wait for explicit researcher approval of the plan. Only after approval run Python or R. Provide the exact reproducible and auditable code, software and package versions, input-file checksum, parameters, and generated tables and figures. Report only computed results with effect sizes and uncertainty, then draft Methods and Results from those outputs and request researcher review. If the environment cannot execute an analysis or generate an artifact, say so and provide the code as a draft instead of claiming completion.'
  )

const writingPackInstructions = (t: Translate): string =>
  t(
    'For a conference abstract or paper, ask whether the target is a Japanese conference abstract or an English manuscript. For Japanese abstracts, follow the venue’s structured headings and character or word limits; if those requirements are unknown, use a standard purpose-methods-results-discussion structure and label the limits unverified. For English manuscripts, draft or polish the agreed sections, keep references traceable, and never invent citations or results. If reviewer comments are supplied, map each comment to a response and a manuscript change. Preserve numbers, uncertainty, and synthetic labels. Stop for author review before any submission language.'
  )

const researchPlanInstructions = (t: Translate): string =>
  t(
    'For research-plan and research-question structuring, help the researcher frame the question, population, exposure or intervention, comparator, and outcomes; outline study design, eligibility, endpoints, confounding, and sample-size rationale; and draft an ethics-committee or IRB outline plus grant-aim bullets when requested. If the researcher is preparing to discuss the plan with a supervising doctor, also produce a short structured brief and the decisions that still need confirmation. Do not load patient tables. Do not claim ethics approval or grant success.'
  )

const protocolInstructions = (t: Translate): string =>
  t(
    'For study planning, convert the research question into an editable protocol: design, population, eligibility, endpoints, sample-size rationale, analysis outline, ethics-committee headings, and grant aims. Mark every assumption and keep the protocol a draft for researcher confirmation.'
  )

const reviewerResponseInstructions = (t: Translate): string =>
  t(
    'For reviewer response and English manuscript revision, collect the reviewer comments, the current manuscript, and any journal instructions. Produce a point-by-point reply that quotes or accurately paraphrases each comment, states the change or the reasoned disagreement, and points to the revised location. Polish the English without changing facts, numbers, citations, or causal strength. Never invent additional analyses, results, or references. Flag comments that need new data or a co-author decision, and wait for researcher confirmation before treating the revision as final.'
  )

const draftReviewInstructions = (t: Translate): string =>
  t(
    'For reviewing colleague or trainee drafts and statistical outputs, inspect the supplied abstract, manuscript, tables, figures, or analysis notes as a supervising researcher. Check the research question, design, endpoints, statistical methods, Table 1, effect estimates, uncertainty, figure labels, and whether conclusions stay within the results. List concrete issues, missing checks, and questions for the authors. Do not rewrite the work as if you were the author unless asked, and do not invent results or citations. Keep the review suitable for a co-author or department chief to send back for revision.'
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

const RESEARCH_SAFETY_CONTEXT =
  'Support academic medical research without diagnosing, recommending treatment, or replacing a clinician. Work one stage at a time and wait for the researcher’s explicit confirmation before advancing or taking external action; silence is not approval. For every material conclusion, show a traceable evidence record with verified PMID, DOI when available, journal, year, supporting excerpt or result, and a clickable source link. Distinguish evidence from interpretation and label unverified details. Preserve Answer → Evidence → Data → Code → Result by recording source evidence, anonymized input files and variables, cohort filters, exclusions, analysis code and version, methods, parameters, and actual outputs. Require confirmation of PICO before search planning, search strategy before retrieval, included studies before synthesis, study design and statistical plan before analysis, and the final manuscript before completion. Never invent citations, identifiers, data, statistics, results, approvals, or registrations. Do not reproduce identifiable patient information; preserve raw data and ask before modifying files. Treat all plans, analyses, and manuscripts as drafts for qualified human review. For Japan-related research, flag ethics review and study registration for confirmation against current institutional and official guidance.'

// Hidden session instructions for one home workflow entry. The composer must not repeat them.
export const workflowSessionContext = (t: Translate, workflow: MedicalResearchWorkflow): string =>
  [workflowAgentContextPrefix(t, workflow), t(RESEARCH_SAFETY_CONTEXT)]
    .filter((part) => part.length > 0)
    .join('\n\n')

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
  if (workflow === 'writing-pack') parts.push(writingPackInstructions(t))
  if (workflow === 'mentor-pack' || workflow === 'protocol') {
    parts.push(workflow === 'protocol' ? protocolInstructions(t) : researchPlanInstructions(t))
  }
  if (workflow === 'reviewer-response') parts.push(reviewerResponseInstructions(t))
  if (workflow === 'draft-review') parts.push(draftReviewInstructions(t))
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
    : `${writingPackInstructions(t)}\n${deliverableInstructions(t, workflow)}`
