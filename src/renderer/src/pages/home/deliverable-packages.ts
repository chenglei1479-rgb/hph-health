// Deliverable packages (交付包). The three chat modes match
// resources/skills/research-deliverables. Statistician export writes aggregate
// files and does not start a chat workflow; it is offered from the analysis flow,
// not as a home card.

import { isMentorDiscussionPack } from '../../../../shared/deliverable-pack-policy'

export const DELIVERABLE_PACKAGE_IDS = ['mentor-pack', 'consultation-pack', 'writing-pack'] as const

export type DeliverablePackageId = (typeof DELIVERABLE_PACKAGE_IDS)[number]

export const HOME_DELIVERABLE_CARD_IDS = [
  'writing-pack',
  'consultation-pack',
  'mentor-pack',
  'statistician-export'
] as const

export type HomeDeliverableCardId = (typeof HOME_DELIVERABLE_CARD_IDS)[number]

export const isDeliverablePackage = (workflow: string): workflow is DeliverablePackageId =>
  (DELIVERABLE_PACKAGE_IDS as readonly string[]).includes(workflow)

type Translate = (key: string) => string

export type DeliverableCardCopy = {
  title: string
  subtitle: string
  description: string
  hardRule?: string
  inputNotice?: string
}

export const deliverableCardCopy = (
  t: Translate
): Record<HomeDeliverableCardId, DeliverableCardCopy> => ({
  'writing-pack': {
    title: t('Conference abstract or English draft'),
    subtitle: t(
      'Japanese conference abstracts with structured headings and character limits, plus English manuscript drafting, references, and reviewer response.'
    ),
    description: t(
      'This pack covers a structured Japanese conference abstract or an English manuscript draft, with reference checks and reviewer-response notes. Continue a long paper from Manuscript writing or Academic English writing. Before writing, the ethics approval number is checked. A missing number is only a reminder and does not block writing.'
    )
  },
  'consultation-pack': {
    title: t('Data audit and statistical consultation pack'),
    subtitle: t(
      'Audit results, a statistical plan, and a consultation list to hand to a statistician.'
    ),
    description: t(
      'If you only need to run the tables yourself, use Data analysis. This pack organizes the problem before a consultation. The approval number is checked before a patient table is used or writing begins. A missing number is only a reminder.'
    )
  },
  'mentor-pack': {
    title: t('Research plan and RQ pack'),
    subtitle: t(
      'Ethics-committee outlines, grant aims, and study design. Junior doctors can also prepare materials for supervisor discussion.'
    ),
    description: t(
      'Structure the research question, study design, ethics-committee outline, and grant aims. Junior doctors can also prepare a brief for supervisor discussion. An approval number is not required. For data analysis, start from "Analyze your own data".'
    ),
    hardRule: t('This pack does not load patient data.'),
    inputNotice: t(
      'Do not paste individual patient data. Keep this pack to the research question, study design, ethics outline, and a summary of aggregate results.'
    )
  },
  'statistician-export': {
    title: t('Aggregate statistics export'),
    subtitle: t('Aggregated results only; source data is not included'),
    description: t(
      'This does not run an analysis. It only exports the aggregate package for a statistician. Source data and chat history are not included.'
    )
  }
})

export const workflowRemindsEthicsApproval = (workflow: string): boolean =>
  workflow === 'manuscript' ||
  workflow === 'writing-pack' ||
  workflow === 'academic-english' ||
  workflow === 'consultation-pack'

export const mentorPackAgentInstruction = (t: Translate): string =>
  t(
    'This pack does not load patient data. Do not ask for patient tables or individual rows. Keep the work to the research question, study design, ethics outline, grant aims, and a summary of aggregate results. If the researcher is a junior doctor, also prepare a structured brief for supervisor discussion.'
  )

export const mentorPackContext = (agentContext: string | null | undefined): boolean =>
  isMentorDiscussionPack(agentContext)

/**
 * Builds local draft text; it does not authorize sending. Every package type goes
 * through releasePromptContent in the main-process provider prompt executor and
 * guardProviderBody at the final checked HTTP boundary. Keep the vault in main.
 */
export const guardDeliverableOutboundText = (text: string, projectId?: string): string => {
  void projectId
  return text
}

export const consultationPackExportPrompt = (t: (key: string) => string): string =>
  t(
    'Beta statistician export writes only a statistical report as Word or PDF, result tables as Excel with real counts and no masking under 10, a runnable R or Python script, and the variable definition table and execution log as PDF. Do not export raw data, Notebook outputs that contain individual rows, or chat history, and do not offer those options. A doctor confirms the de-identification check before export.'
  )
