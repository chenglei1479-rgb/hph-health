// Home primary entries. Order is part of the product: data analysis, then
// abstract or paper, then research-plan / RQ structuring. The first card keeps
// the mentor-prep id and mentor-pack workflow so saved sessions stay valid.
// Statistician export is not a home entry.

export const HOME_PRIMARY_ENTRY_IDS = ['analyze-data', 'write-abstract', 'mentor-prep'] as const

export type HomePrimaryEntryId = (typeof HOME_PRIMARY_ENTRY_IDS)[number]

type Translate = (key: string) => string

export type HomePrimaryEntry = {
  id: HomePrimaryEntryId
  workflow: 'mentor-pack' | 'analysis' | 'writing-pack'
  title: string
  subtitle: string
  description: string
  hardRule?: string
}

export const homePrimaryEntries = (t: Translate): HomePrimaryEntry[] => [
  {
    id: 'analyze-data',
    workflow: 'analysis',
    title: t('Analyze your own data'),
    subtitle: t(
      'Upload a fictional CSV, clean the clinical dataset, confirm a statistical plan, then produce Table 1, univariate and multivariate analyses, and Kaplan-Meier curves with reproducible code.'
    ),
    description: t(
      'Clean the data, then create Table 1, univariate and multivariate analyses, and Kaplan-Meier curves with auditable code.'
    ),
    hardRule: t(
      'Use fictional data only during the beta; de-identified real data only in an approved pilot.'
    )
  },
  {
    id: 'write-abstract',
    workflow: 'writing-pack',
    title: t('Prepare a conference abstract or paper'),
    subtitle: t(
      'Japanese conference abstracts with structured headings and character limits, plus English manuscript drafting, references, and reviewer response.'
    ),
    description: t(
      'Draft a structured Japanese conference abstract or English manuscript, then check references and reviewer comments.'
    ),
    hardRule: t('A missing ethics number is a reminder and does not block writing.')
  },
  {
    id: 'mentor-prep',
    workflow: 'mentor-pack',
    title: t('Structure the research plan and research question'),
    subtitle: t(
      'Ethics-committee outlines, grant aims, and study design. Junior doctors can also prepare materials for supervisor discussion.'
    ),
    description: t(
      'Frame the research question, study design, ethics outline, and grant aims. Junior doctors can also prepare a supervisor brief.'
    ),
    hardRule: t('This pack does not load patient data.')
  }
]
