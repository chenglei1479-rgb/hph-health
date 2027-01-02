// Mode lines are stable ASCII so the next-step detector can see which workflow
// finished in any UI language. They belong in stored Agent Context, not the
// composer or the user-editable project form.

const MODE_LINE =
  /^(?:Workflow mode: analysis|Package mode: (?:mentor-pack|consultation-pack|writing-pack))$/gm

const INTERNAL_SKILL_LINE = /^.*research-deliverables.*$/gim
const PIPELINE_TOKEN = /Answer → Evidence → Data → Code → Result/g

export const visibleAgentContext = (agentContext: string): string =>
  agentContext
    .replace(MODE_LINE, '')
    .replace(INTERNAL_SKILL_LINE, '')
    .replace(PIPELINE_TOKEN, 'traceable answer, evidence, data, code, and result records')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export const restoreWorkflowModeLines = (visible: string, original: string): string => {
  const body = visibleAgentContext(visible)
  const mode = [...original.matchAll(MODE_LINE)].at(-1)?.[0]
  return (mode ? `${body}\n${mode}` : body).trim()
}

type PendingWorkflowContext = {
  projectId: string
  draftKey: string
  prompt: string
  addition: string
}

let pendingWorkflowContext: PendingWorkflowContext | undefined

const FOLLOW_UP_PREFIX_LENGTH = 48

export const bindPendingWorkflowContext = (next: PendingWorkflowContext): void => {
  const addition = next.addition.trim()
  const prompt = next.prompt.trim()
  pendingWorkflowContext =
    addition && prompt
      ? { projectId: next.projectId, draftKey: next.draftKey, prompt, addition }
      : undefined
}

export const clearPendingWorkflowContext = (draftKey?: string): void => {
  if (!pendingWorkflowContext) return
  if (draftKey === undefined || pendingWorkflowContext.draftKey === draftKey) {
    pendingWorkflowContext = undefined
  }
}

// Claims the staged instructions only for the draft that received the follow-up,
// and only while the outgoing text is still that prefill. Any other send drops it.
export const claimPendingWorkflowContext = (
  projectId: string | undefined,
  draftKey: string,
  sentText: string
): { addition: string; prompt: string } | undefined => {
  const staged = pendingWorkflowContext
  if (!staged) return undefined
  pendingWorkflowContext = undefined
  const prefix = staged.prompt.slice(0, FOLLOW_UP_PREFIX_LENGTH)
  const stillTheFollowUp =
    staged.projectId === projectId &&
    staged.draftKey === draftKey &&
    prefix.length > 0 &&
    sentText.includes(prefix)
  return stillTheFollowUp ? { addition: staged.addition, prompt: staged.prompt } : undefined
}

// Drops earlier mode lines so the addition's line is the one the detector reads last.
export const mergeWorkflowInstructions = (agentContext: string, addition: string): string => {
  const extra = addition.trim()
  const base = visibleAgentContext(agentContext)
  if (!extra) return base
  const extraBody = visibleAgentContext(extra)
  const mode = [...extra.matchAll(MODE_LINE)].at(-1)?.[0]
  const body =
    extraBody && base.includes(extraBody) ? base : [base, extraBody].filter(Boolean).join('\n\n')
  return (mode ? `${body}\n${mode}` : body).trim()
}
