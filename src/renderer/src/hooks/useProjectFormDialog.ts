import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { Project } from '../../../shared/projects'
import { useNavigationStore } from '@/stores/navigation-store'
import { useProjectStore } from '@/stores/project-store'
import {
  restoreWorkflowModeLines,
  visibleAgentContext
} from '@/pages/home/research-workflow-context'

type ProjectFormState =
  { mode: 'create' } | { mode: 'edit'; projectId: string; expectedUpdatedAt: number }

// Structurally matches ProjectFormDialog's props; the dialog stays a controlled component.
type ProjectFormDialogProps = {
  open: boolean
  title: string
  description: string
  submitLabel: string
  nameDraft: string
  descriptionDraft: string
  agentContextDraft: string
  isSubmitting: boolean
  error: string | undefined
  errorDetail?: string
  conflictProject?: Project
  onLoadLatest?: () => void
  onKeepDraft?: () => void
  onNameChange: (value: string) => void
  onDescriptionChange: (value: string) => void
  onAgentContextChange: (value: string) => void
  discardConfirmationOpen: boolean
  onKeepEditing: () => void
  onDiscardChanges: () => void
  onCancel: () => void
  onConfirm: (event: React.FormEvent<HTMLFormElement>) => void
  projectId?: string
  canDeletePatientData?: boolean
  sampleTopic?: string
  onUseSampleTopic?: () => void
}

type UseProjectFormDialogResult = {
  openCreateDialog: (initialValues?: ProjectFormInitialValues) => void
  openEditDialog: (project: Project) => void
  dialogProps: ProjectFormDialogProps
}

type ProjectFormInitialValues = {
  name?: string
  description?: string
  agentContext?: string
  reuseExistingName?: boolean
  sampleTopic?: string
}

type UseProjectFormDialogOptions = {
  onCreated?: (project: Project) => void
  onCreateCancelled?: () => void
  canDeletePatientData?: boolean
}

// Owns the create/edit Project form state machine shared by the Home page and the Workspace sidebar
// project menu. Submissions go through the project store; a successful create navigates into the new
// project, matching the original HomePage behavior.
const useProjectFormDialog = (
  options: UseProjectFormDialogOptions = {}
): UseProjectFormDialogResult => {
  const { t } = useTranslation()
  const createProject = useProjectStore((state) => state.createProject)
  const updateProject = useProjectStore((state) => state.updateProject)
  const projects = useProjectStore((state) => state.projects)
  const openProject = useNavigationStore((state) => state.openProject)

  const [formState, setFormState] = useState<ProjectFormState | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [descriptionDraft, setDescriptionDraft] = useState('')
  const [agentContextDraft, setAgentContextDraft] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string>()
  const [conflictProject, setConflictProject] = useState<Project>()
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const [discardConfirmationOpen, setDiscardConfirmationOpen] = useState(false)
  const initialDraft = useRef({ name: '', description: '', agentContext: '' })
  const hiddenModeSource = useRef('')
  const reuseExistingName = useRef(false)
  const [sampleTopic, setSampleTopic] = useState<string>()

  const openCreateDialog = useCallback(
    (initialValues: ProjectFormInitialValues = {}): void => {
      // A submission is in flight: ignore reopens so the pending mutation keeps its drafts.
      if (isSubmitting) return

      const storedContext = initialValues.agentContext ?? ''
      const visibleContext = visibleAgentContext(storedContext)
      hiddenModeSource.current = storedContext
      reuseExistingName.current = initialValues.reuseExistingName === true
      setSampleTopic(initialValues.sampleTopic)
      initialDraft.current = {
        name: initialValues.name ?? '',
        description: initialValues.description ?? '',
        agentContext: visibleContext
      }
      setDiscardConfirmationOpen(false)
      setConflictProject(undefined)
      setFormState({ mode: 'create' })
      setNameDraft(initialValues.name ?? '')
      setDescriptionDraft(initialValues.description ?? '')
      setAgentContextDraft(visibleContext)
      setFormError(undefined)
      setErrorDetail(undefined)
    },
    [isSubmitting]
  )

  const openEditDialog = useCallback(
    (project: Project): void => {
      // A submission is in flight: ignore reopens so the pending mutation keeps its drafts.
      if (isSubmitting) return

      const storedContext = project.agentContext ?? ''
      const visibleContext = visibleAgentContext(storedContext)
      hiddenModeSource.current = storedContext
      reuseExistingName.current = false
      setSampleTopic(undefined)
      initialDraft.current = {
        name: project.name,
        description: project.description,
        agentContext: visibleContext
      }
      setDiscardConfirmationOpen(false)
      setConflictProject(undefined)
      setFormState({
        mode: 'edit',
        projectId: project.id,
        expectedUpdatedAt: project.updatedAt
      })
      setNameDraft(project.name)
      setDescriptionDraft(project.description)
      setAgentContextDraft(visibleContext)
      setFormError(undefined)
      setErrorDetail(undefined)
    },
    [isSubmitting]
  )

  const closeFormDialog = (): void => {
    if (isSubmitting || !formState) return

    setDiscardConfirmationOpen(false)
    if (formState.mode === 'create') options.onCreateCancelled?.()
    setFormState(null)
  }
  const requestCloseFormDialog = (): void => {
    if (isSubmitting || !formState) return
    if (
      nameDraft !== initialDraft.current.name ||
      descriptionDraft !== initialDraft.current.description ||
      agentContextDraft !== initialDraft.current.agentContext
    ) {
      setDiscardConfirmationOpen(true)
      return
    }
    closeFormDialog()
  }

  // Creates or renames a project. On create, navigate into the new (empty) workspace. Failures keep
  // the dialog open with an inline message instead of an unhandled rejection.
  const confirmForm = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault()

    const name = nameDraft.trim()

    if (!formState || !name || isSubmitting || conflictProject || discardConfirmationOpen) return

    const description = descriptionDraft.trim()
    const restoredContext = restoreWorkflowModeLines(agentContextDraft, hiddenModeSource.current)
    const isCreate = formState.mode === 'create'
    const reusable =
      isCreate && reuseExistingName.current
        ? projects.find(
            (project) => project.archivedAt === undefined && project.name.trim() === name
          )
        : undefined
    const agentContext = reusable ? (reusable.agentContext ?? '') : restoredContext
    const reusedDescription = reusable ? reusable.description : description

    setIsSubmitting(true)
    setFormError(undefined)
    setErrorDetail(undefined)

    const request = reusable
      ? updateProject({
          id: reusable.id,
          name: reusable.name,
          description: reusedDescription,
          agentContext,
          expectedUpdatedAt: reusable.updatedAt
        })
      : isCreate
        ? createProject({ name, description, agentContext })
        : updateProject({
            id: formState.projectId,
            name,
            description,
            agentContext,
            expectedUpdatedAt: formState.expectedUpdatedAt
          })

    void request
      .then((project) => {
        // The store resolves undefined when the IPC layer returns no project row; surface that
        // instead of silently swallowing the save.
        if (!project) {
          setFormError(t('Could not save project. Please try again.'))
          return
        }

        setFormState(null)

        if (isCreate) {
          if (options.onCreated) options.onCreated(project)
          else openProject(project.id, 'user')
        }
      })
      .catch(async (error: unknown) => {
        setErrorDetail(error instanceof Error ? error.message : String(error))
        if (
          error instanceof Error &&
          error.message === 'Project changed elsewhere.' &&
          formState.mode === 'edit'
        ) {
          try {
            const latest = await window.api.projects.get(formState.projectId)
            if (latest) setConflictProject(latest)
          } catch {
            // Keep the stale revision: retry remains conditional if the latest read fails.
          }
        }
        setFormError(
          error instanceof Error && error.message === 'Project changed elsewhere.'
            ? t(
                'Project changed elsewhere. Your draft is kept. Compare the latest values before saving again.'
              )
            : t('Could not save project. Please try again.')
        )
      })
      .finally(() => {
        setIsSubmitting(false)
      })
  }

  const isEdit = formState?.mode === 'edit'

  return {
    openCreateDialog,
    openEditDialog,
    dialogProps: {
      open: formState !== null,
      title: isEdit ? t('Project Settings') : t('New project'),
      description: isEdit
        ? t("Update this project's name, description, and agent context.")
        : t('Group related sessions under a project. You can rename it later.'),
      submitLabel: isSubmitting
        ? isEdit
          ? t('Saving…')
          : t('Creating…')
        : isEdit
          ? t('Save')
          : t('Create project'),
      nameDraft,
      descriptionDraft,
      agentContextDraft,
      isSubmitting,
      error: formError,
      errorDetail,
      conflictProject,
      onLoadLatest: conflictProject ? () => openEditDialog(conflictProject) : undefined,
      onKeepDraft: conflictProject
        ? () => {
            hiddenModeSource.current = conflictProject.agentContext ?? ''
            initialDraft.current = {
              name: conflictProject.name,
              description: conflictProject.description,
              agentContext: visibleAgentContext(conflictProject.agentContext ?? '')
            }
            setFormState({
              mode: 'edit',
              projectId: conflictProject.id,
              expectedUpdatedAt: conflictProject.updatedAt
            })
            setConflictProject(undefined)
            setFormError(undefined)
            setErrorDetail(undefined)
          }
        : undefined,
      onNameChange: setNameDraft,
      onDescriptionChange: setDescriptionDraft,
      onAgentContextChange: setAgentContextDraft,
      discardConfirmationOpen,
      onKeepEditing: () => setDiscardConfirmationOpen(false),
      onDiscardChanges: closeFormDialog,
      onCancel: requestCloseFormDialog,
      projectId: formState?.mode === 'edit' ? formState.projectId : undefined,
      canDeletePatientData: options.canDeletePatientData ?? true,
      sampleTopic: formState?.mode === 'create' ? sampleTopic : undefined,
      onUseSampleTopic:
        formState?.mode === 'create' && sampleTopic ? () => setNameDraft(sampleTopic) : undefined,
      onConfirm: confirmForm
    }
  }
}

export { useProjectFormDialog }
export type {
  ProjectFormInitialValues,
  ProjectFormState,
  UseProjectFormDialogOptions,
  UseProjectFormDialogResult
}
