import { getThemes } from './pptxBuilder.js'

const BUILT_IN_TEMPLATE_NAMES = Object.fromEntries([
  ...getThemes().map((theme) => [theme.key, theme.name]),
  ['rosvodokanal', 'Росводоканал'],
])

export function getAppliedTemplateName(task, templates) {
  const request = task.request ?? {}
  const versionId = request.template_version_id
  const templateId = request.template_id

  if (versionId) {
    const versionTemplate = templates.find((template) => template.versions?.some((version) => version.id === versionId))
    if (versionTemplate) return versionTemplate.name
  }
  if (templateId && BUILT_IN_TEMPLATE_NAMES[templateId]) return BUILT_IN_TEMPLATE_NAMES[templateId]
  const template = templates.find((item) => item.id === templateId)
  return template?.name || 'Стандартная'
}
