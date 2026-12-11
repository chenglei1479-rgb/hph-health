// Mode lines are stable ASCII so the next-step detector can see which workflow
// finished in any UI language. They belong in Agent Context, not the composer.

const MODE_LINE =
  /^(?:Workflow mode: analysis|Package mode: (?:mentor-pack|consultation-pack|writing-pack))$/gm

type PendingWorkflowContext = {
  projectId: string
  addition: string
}

let pendingWorkflowContext: PendingWorkflowContext | undefined

export const stagePendingWorkflowContext = (projectId: string, addition: string): void => {
  const text = addition.trim()
  pendingWorkflowContext = text ? { projectId, addition: text } : undefined
}

export const takePendingWorkflowContext = (projectId: string | undefined): string | undefined => {
  if (!pendingWorkflowContext || pendingWorkflowContext.projectId !== projectId) return undefined
  const addition = pendingWorkflowContext.addition
  pendingWorkflowContext = undefined
  return addition
}

// Drops earlier mode lines so the addition's line is the one the detector reads last.
export const mergeWorkflowInstructions = (agentContext: string, addition: string): string => {
  const extra = addition.trim()
  const base = agentContext
    .replace(MODE_LINE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!extra) return base
  const extraBody = extra
    .replace(MODE_LINE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const mode = [...extra.matchAll(MODE_LINE)].at(-1)?.[0]
  const body =
    extraBody && base.includes(extraBody) ? base : [base, extraBody].filter(Boolean).join('\n\n')
  return (mode ? `${body}\n${mode}` : body).trim()
}
