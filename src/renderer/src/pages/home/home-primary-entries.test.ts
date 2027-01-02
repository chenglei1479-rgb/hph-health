import { expect, it } from 'vitest'

import { HOME_PRIMARY_ENTRY_IDS, homePrimaryEntries } from './home-primary-entries'
import { HOME_SENIOR_ENTRY_IDS, homeSeniorEntries } from './home-senior-entries'

it('keeps data analysis, abstract writing, and research-plan structuring in that order', () => {
  const entries = homePrimaryEntries((key) => key)
  expect(HOME_PRIMARY_ENTRY_IDS).toEqual(['analyze-data', 'write-abstract', 'mentor-prep'])
  expect(entries.map((entry) => entry.id)).toEqual([...HOME_PRIMARY_ENTRY_IDS])
  expect(entries.map((entry) => entry.workflow)).toEqual([
    'analysis',
    'writing-pack',
    'mentor-pack'
  ])
  expect(entries[0]?.description).toContain('Table 1')
  expect(entries[0]?.description).toContain('Kaplan-Meier')
  expect(entries[1]?.description).toContain('Japanese conference abstract')
  expect(entries[2]?.title).toBe('Structure the research plan and research question')
  expect(entries[2]?.hardRule).toContain('does not load patient data')
  expect(entries.map((entry) => entry.title)).not.toContain('Aggregate statistics export')
  expect(entries.map((entry) => entry.title)).not.toContain(
    'Prepare to consult your supervising doctor'
  )
})

it('surfaces reviewer response and colleague draft review without adding primary cards', () => {
  const entries = homeSeniorEntries((key) => key)
  expect(HOME_SENIOR_ENTRY_IDS).toEqual(['reviewer-response', 'draft-review'])
  expect(entries.map((entry) => entry.workflow)).toEqual(['reviewer-response', 'draft-review'])
  expect(entries[0]?.title).toContain('reviewers')
  expect(entries[1]?.title).toContain('trainee')
})
