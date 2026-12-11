import { expect, it } from 'vitest'

import { WORKFLOW_MODE_ANALYSIS_LINE } from '../../../../shared/deliverable-next-step'
import {
  mergeWorkflowInstructions,
  stagePendingWorkflowContext,
  takePendingWorkflowContext
} from './research-workflow-context'
import {
  followUpContextAddition,
  visibleResearchPrompt,
  workflowAgentContextPrefix
} from './research-workflow-prompt'

const t = (key: string, options?: Record<string, string>): string => {
  if (!options) return key
  return Object.entries(options).reduce(
    (text, [name, value]) => text.replaceAll(`{{${name}}}`, value),
    key
  )
}

it('keeps workflow mode lines out of the composer prompt', () => {
  const visible = visibleResearchPrompt(t, 'analysis', '合成コホート')
  expect(visible).toContain('合成コホート')
  expect(visible).toContain('Data analysis')
  expect(visible).not.toContain('Workflow mode')
  expect(visible).not.toContain('Package mode')
  expect(visible).not.toContain('For data analysis, ask the researcher')
})

it('stores analysis instructions and the mode line in agent context', () => {
  const context = workflowAgentContextPrefix(t, 'analysis')
  expect(context).toContain(WORKFLOW_MODE_ANALYSIS_LINE)
  expect(context).toContain('For data analysis, ask the researcher')
  expect(visibleResearchPrompt(t, 'analysis', 'theme')).not.toContain(
    'For data analysis, ask the researcher'
  )
})

it('moves the latest mode line to the end when a follow-up is merged', () => {
  const merged = mergeWorkflowInstructions(
    `${WORKFLOW_MODE_ANALYSIS_LINE}\nKeep the cohort fictional.`,
    followUpContextAddition(t, 'writing-pack')
  )
  expect(merged.endsWith('Package mode: writing-pack')).toBe(true)
  expect(merged).not.toContain(WORKFLOW_MODE_ANALYSIS_LINE)
  expect(merged).toContain('Keep the cohort fictional.')
  expect(merged).toContain('Load the research-deliverables skill')
})

it('takes a staged follow-up only for the project that staged it', () => {
  stagePendingWorkflowContext('project-1', 'Package mode: writing-pack')
  expect(takePendingWorkflowContext('project-2')).toBeUndefined()
  expect(takePendingWorkflowContext('project-1')).toBe('Package mode: writing-pack')
  expect(takePendingWorkflowContext('project-1')).toBeUndefined()
})
