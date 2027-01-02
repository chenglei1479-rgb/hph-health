// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { within } from '@testing-library/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { Project } from '../../../../shared/projects'
import { initI18n } from '@/i18n'
import { createInitialProjectState, useProjectStore } from '@/stores/project-store'
import { useNavigationStore } from '@/stores/navigation-store'
import { createInitialSessionState, useSessionStore } from '@/stores/session-store'
import { createInitialSettingsState, useSettingsStore } from '@/stores/settings-store'
import { HomePage } from './HomePage'

vi.mock('@/components/GitHubStarBadge', () => ({ GitHubStarBadge: () => null }))
vi.mock('@/components/UpdateCapsule', () => ({ UpdateCapsule: () => null }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let createProject: ReturnType<typeof vi.fn>
let updateProject: ReturnType<typeof vi.fn>
let listProjects: ReturnType<typeof vi.fn>
let startResearchConversation: ReturnType<
  typeof vi.fn<(projectId: string, prompt: string, contextAddition?: string) => boolean>
>
const originalStartResearchConversation = useNavigationStore.getState().startResearchConversation

const topic = '術後感染の予測'

const project = (overrides: Partial<Project> = {}): Project => ({
  id: 'project-topic',
  name: topic,
  description: 'Clean the data',
  isExample: false,
  createdAt: 1,
  updatedAt: 1,
  agentContext: 'Keep the cohort fictional.\nWorkflow mode: analysis',
  ...overrides
})

beforeEach(() => {
  initI18n('ja')
  createProject = vi.fn()
  updateProject = vi.fn()
  listProjects = vi.fn().mockResolvedValue([])
  startResearchConversation = vi.fn().mockReturnValue(true)
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      projects: {
        list: listProjects,
        create: createProject,
        update: updateProject
      },
      projectFiles: {
        getOverview: vi.fn().mockResolvedValue({
          totalCount: 0,
          uploadCount: 0,
          artifactCount: 0,
          artifactGroupCount: 0,
          isIndexComplete: true
        }),
        onChanged: vi.fn(() => vi.fn())
      }
    }
  })
  useProjectStore.setState({ ...createInitialProjectState(), isLoaded: true })
  useSessionStore.setState(createInitialSessionState())
  useSettingsStore.setState(createInitialSettingsState())
  useNavigationStore.setState({ startResearchConversation })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  useNavigationStore.setState({ startResearchConversation: originalStartResearchConversation })
  initI18n('en')
})

const renderHome = async (): Promise<void> => {
  await act(async () => {
    root.render(
      <HomePage canDeleteProjects hasCompleteSessionCatalog onOpenGlobalSearch={vi.fn()} />
    )
  })
}

const fillTheme = async (value: string): Promise<void> => {
  const theme = container.querySelector<HTMLTextAreaElement>('#medical-research-theme')
  expect(theme).toBeTruthy()
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    setter?.call(theme, value)
    theme!.dispatchEvent(new Event('input', { bubbles: true }))
    theme!.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

it('opens the new-project modal from a workflow entry when the topic box is empty', async () => {
  await renderHome()

  const analyze = container.querySelector<HTMLButtonElement>(
    '[data-testid="home-entry-analyze-data"]'
  )
  expect(analyze?.disabled).toBe(false)
  await act(async () => analyze!.click())

  const dialog = within(document.body).getByRole('dialog', { name: '新しいプロジェクト' })
  const name = within(dialog).getByRole('textbox', { name: '名前' }) as HTMLInputElement
  const context = within(dialog).getByRole('textbox', {
    name: 'エージェントコンテキスト'
  }) as HTMLTextAreaElement
  expect(name.value).toBe('')
  expect(name.disabled).toBe(false)
  expect(within(dialog).getByTestId('project-form-sample-topic')).toBeDefined()
  expect(context.value).not.toContain('Workflow mode:')
  expect(context.value).not.toContain('Package mode:')
  expect(dialog.textContent).not.toContain('Workflow mode:')
  expect(dialog.textContent).not.toContain('Package mode:')
  expect(dialog.textContent).not.toContain('β／種期間中')
  expect(dialog.textContent).not.toContain('ベースリオ')
  expect(dialog.textContent).not.toContain('research-deliverables')
  expect(dialog.textContent).not.toContain('Answer → Evidence → Data → Code → Result')
})

it('reuses the matching project instead of creating a second empty project for the same topic', async () => {
  const existing = project()
  listProjects.mockResolvedValue([existing])
  useProjectStore.setState({
    ...createInitialProjectState(),
    isLoaded: true,
    projects: [existing]
  })
  updateProject.mockImplementation(async (request: { id: string; agentContext?: string }) => ({
    ...existing,
    agentContext: request.agentContext,
    updatedAt: 2
  }))

  await renderHome()
  await fillTheme(topic)

  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="home-entry-write-abstract"]')!.click()
  )

  expect(createProject).not.toHaveBeenCalled()
  expect(updateProject).not.toHaveBeenCalled()
  expect(startResearchConversation).toHaveBeenCalledWith(
    existing.id,
    expect.stringContaining(topic),
    expect.stringContaining('Package mode: writing-pack')
  )
  expect(useProjectStore.getState().projects[0]?.agentContext).toBe(existing.agentContext)
  expect(useProjectStore.getState().projects[0]?.description).toBe(existing.description)
  expect(useProjectStore.getState().projects).toHaveLength(1)
  expect(within(document.body).queryByRole('dialog', { name: '新しいプロジェクト' })).toBeNull()
})

it('creates one project from the first workflow click and reuses it for later entries', async () => {
  const created = project({
    id: 'created-topic',
    agentContext: 'Workflow mode: analysis'
  })
  createProject.mockResolvedValue(created)
  updateProject.mockImplementation(async (request: { agentContext?: string }) => ({
    ...created,
    agentContext: request.agentContext,
    updatedAt: 2
  }))

  await renderHome()
  await fillTheme(topic)
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="home-entry-analyze-data"]')!.click()
  )

  const dialog = within(document.body).getByRole('dialog', { name: '新しいプロジェクト' })
  expect(
    (
      within(dialog).getByRole('textbox', {
        name: 'エージェントコンテキスト'
      }) as HTMLTextAreaElement
    ).value
  ).not.toContain('Workflow mode:')
  await act(async () => within(dialog).getByRole('button', { name: 'プロジェクトを作成' }).click())

  expect(createProject).toHaveBeenCalledOnce()
  expect(String(createProject.mock.calls[0]?.[0]?.agentContext ?? '')).not.toContain(
    'Workflow mode: analysis'
  )
  expect(String(createProject.mock.calls[0]?.[0]?.agentContext ?? '')).not.toContain(
    'research-deliverables'
  )
  expect(startResearchConversation).toHaveBeenCalledWith(
    created.id,
    expect.stringContaining(topic),
    expect.stringContaining('Workflow mode: analysis')
  )

  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="home-entry-mentor-prep"]')!.click()
  )

  expect(createProject).toHaveBeenCalledOnce()
  expect(updateProject).not.toHaveBeenCalled()
  expect(startResearchConversation).toHaveBeenLastCalledWith(
    created.id,
    expect.stringContaining(topic),
    expect.stringContaining('Package mode: mentor-pack')
  )
  expect(useProjectStore.getState().projects.filter((item) => item.name === topic)).toHaveLength(1)
})

it('does not append conflicting workflow instructions when the same topic is reused', async () => {
  const existing = project({
    description: '術後感染の予測',
    agentContext: 'Keep the cohort fictional.'
  })
  listProjects.mockResolvedValue([existing])
  useProjectStore.setState({
    ...createInitialProjectState(),
    isLoaded: true,
    projects: [existing]
  })

  await renderHome()
  await fillTheme(topic)
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="home-entry-analyze-data"]')!.click()
  )
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="home-entry-mentor-prep"]')!.click()
  )

  expect(updateProject).not.toHaveBeenCalled()
  expect(useProjectStore.getState().projects[0]).toMatchObject({
    description: '術後感染の予測',
    agentContext: 'Keep the cohort fictional.'
  })
  expect(startResearchConversation.mock.calls[0]?.[2]).toContain('Workflow mode: analysis')
  expect(startResearchConversation.mock.calls[0]?.[2]).not.toContain(
    '患者表は読み込まないでください'
  )
  expect(startResearchConversation.mock.calls[1]?.[2]).toContain('Package mode: mentor-pack')
  expect(startResearchConversation.mock.calls[1]?.[2]).not.toContain('Workflow mode: analysis')
})
