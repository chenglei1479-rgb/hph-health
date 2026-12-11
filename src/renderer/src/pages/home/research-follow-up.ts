import type { MedicalResearchWorkflow } from './MedicalResearchLaunchpad'
import { followUpContextAddition, visibleResearchPrompt } from './research-workflow-prompt'

type Translate = (key: string, options?: Record<string, string>) => string

// The composer shows only the short starter. Mode lines and package instructions
// are merged into Agent Context when the follow-up is sent.
export const buildResearchFollowUpPrompt = (
  t: Translate,
  workflow: 'analysis' | 'writing-pack',
  theme: string
): string => visibleResearchPrompt(t, workflow as MedicalResearchWorkflow, theme)

export { followUpContextAddition }
