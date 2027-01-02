import type { Project } from '../../../../shared/projects'

// Same research topic should stay in one project. Names are compared after trim so
// a later workflow click does not spawn another empty project with the same title.
export const findReusableResearchProject = (
  projects: readonly Project[],
  topic: string
): Project | undefined => {
  const name = topic.trim()
  if (!name) return undefined
  return projects.find(
    (project) => project.archivedAt === undefined && project.name.trim() === name
  )
}
