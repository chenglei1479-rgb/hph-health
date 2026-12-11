import { afterEach, expect, it } from 'vitest'

import { WORKFLOW_MODE_ANALYSIS_LINE } from '../../../../shared/deliverable-next-step'
import {
  bindPendingWorkflowContext,
  claimPendingWorkflowContext,
  clearPendingWorkflowContext,
  mergeWorkflowInstructions
} from './research-workflow-context'
import {
  followUpContextAddition,
  visibleResearchPrompt,
  workflowAgentContextPrefix
} from './research-workflow-prompt'

afterEach(() => clearPendingWorkflowContext())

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

it('claims a follow-up only for its draft while the prefill is still being sent', () => {
  const prompt = 'Start a reviewable medical research workflow'
  bindPendingWorkflowContext({
    projectId: 'project-1',
    draftKey: 'new:project-1',
    prompt,
    addition: 'Package mode: writing-pack'
  })
  expect(claimPendingWorkflowContext('project-2', 'new:project-2', prompt)).toBeUndefined()
  expect(claimPendingWorkflowContext('project-1', 'new:project-1', prompt)).toBeUndefined()
})

it('drops a follow-up when the draft text was replaced', () => {
  bindPendingWorkflowContext({
    projectId: 'project-1',
    draftKey: 'new:project-1',
    prompt: 'Start a reviewable medical research workflow for the cohort',
    addition: 'Package mode: writing-pack'
  })
  expect(
    claimPendingWorkflowContext('project-1', 'new:project-1', 'Look at something else entirely')
  ).toBeUndefined()
  expect(
    claimPendingWorkflowContext(
      'project-1',
      'new:project-1',
      'Start a reviewable medical research workflow for the cohort, and also check age'
    )
  ).toBeUndefined()
})

it('returns the staged instructions for the matching follow-up draft', () => {
  const prompt = 'Start a reviewable medical research workflow for the cohort'
  bindPendingWorkflowContext({
    projectId: 'project-1',
    draftKey: 'new:project-1',
    prompt,
    addition: 'Package mode: writing-pack'
  })
  expect(claimPendingWorkflowContext('project-1', 'new:project-1', `${prompt}, please`)).toEqual({
    addition: 'Package mode: writing-pack',
    prompt
  })
})
