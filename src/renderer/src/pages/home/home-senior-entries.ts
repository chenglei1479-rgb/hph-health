// Compact supervising-researcher entries. They stay off the three-card grid so
// the home layout does not grow a second row of primary cards.

export const HOME_SENIOR_ENTRY_IDS = ['reviewer-response', 'draft-review'] as const

export type HomeSeniorEntryId = (typeof HOME_SENIOR_ENTRY_IDS)[number]

type Translate = (key: string) => string

export type HomeSeniorEntry = {
  id: HomeSeniorEntryId
  workflow: HomeSeniorEntryId
  title: string
  description: string
}

export const homeSeniorEntries = (t: Translate): HomeSeniorEntry[] => [
  {
    id: 'reviewer-response',
    workflow: 'reviewer-response',
    title: t('Respond to reviewers and revise the English manuscript'),
    description: t(
      'Organize reviewer comments, draft point-by-point replies, and revise the English manuscript.'
    )
  },
  {
    id: 'draft-review',
    workflow: 'draft-review',
    title: t('Review colleague and trainee drafts'),
    description: t(
      'Check co-author or trainee abstracts, manuscripts, and statistical outputs before you sign off.'
    )
  }
]
