import { useEffect, useState } from 'react'
import { getThemes } from '../lib/pptxBuilder.js'
import { listTemplates } from '../templatesApi.js'
import { getBrandProfileForTemplate } from '../brandProfilesApi.js'

const BUILT_IN_THEMES = getThemes()

export default function ThemePicker({ value, onChange }) {
  const [templates, setTemplates] = useState([])
  const [error, setError] = useState('')
  const [reviewProfile, setReviewProfile] = useState(false)

  useEffect(() => {
    let cancelled = false
    listTemplates()
      .then((data) => {
        if (cancelled) return
        const withCurrent = data.filter((template) => template.current)
        setTemplates(withCurrent)
        const selectedId = value.templateVersionId ?? value.templateId
        const selected = withCurrent.find(
          (template) => template.id === selectedId || template.current?.id === selectedId,
        )
        if (selected && selected.brand !== 'rosvodokanal') {
          getBrandProfileForTemplate(selected.id)
            .then((profile) => {
              if (!cancelled && profile?.profile?.status === 'needs_review') setReviewProfile(true)
            })
            .catch(() => {})
        } else if (!cancelled) {
          setReviewProfile(false)
        }
      })
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [value.templateId, value.templateVersionId])

  return (
    <>
      <div className="palette-grid">
        {BUILT_IN_THEMES.map((theme) => {
          const active = value.templateVersionId === null && value.templateId === theme.key
          return (
            <button
              type="button"
              key={theme.key}
              className={`palette-card ${active ? 'palette-card-active' : ''}`}
              onClick={() => onChange({ templateId: theme.key, templateVersionId: null })}
            >
              <div className="palette-swatches">
                {theme.swatch.map((color, i) => (
                  <span key={i} className="palette-dot" style={{ background: `#${color}` }} />
                ))}
              </div>
              <span className="palette-name">{theme.name}</span>
              <span className="palette-desc">{theme.desc}</span>
            </button>
          )
        })}
        {templates.map((template) => {
          const { current } = template
          const { colors } = current.theme
          const active = value.templateVersionId === current.id
          return (
            <button
              type="button"
              key={template.id}
              className={`palette-card ${active ? 'palette-card-active' : ''}`}
              onClick={() => onChange({
                templateId: template.brand === 'rosvodokanal' ? 'rosvodokanal' : template.id,
                templateVersionId: current.id,
              })}
            >
              <div className="palette-swatches">
                {[colors.primary, colors.light, colors.dark].map((color, i) => (
                  <span key={i} className="palette-dot" style={{ background: `#${color}` }} />
                ))}
              </div>
              <span className="palette-name">{template.name}</span>
              <span className="palette-desc">
                {template.brand ? `${template.brand} · ` : ''}версия {current.version_number}
              </span>
            </button>
          )
        })}
        <button
          type="button"
          className={`palette-card ${value.templateId === 'rosvodokanal' ? 'palette-card-active' : ''}`}
          onClick={() => onChange({ templateId: 'rosvodokanal', templateVersionId: null })}
        >
          <div className="palette-swatches">
            {['1074B9', 'FFFFFF', '243970'].map((color, i) => (
              <span key={i} className="palette-dot" style={{ background: `#${color}` }} />
            ))}
          </div>
          <span className="palette-name">Росводоканал</span>
          <span className="palette-desc">Фирменный стиль: логотип, волна, палитра Pantone</span>
        </button>
      </div>
      {reviewProfile && (
        <p className="brand-warning">Профиль бренда требует проверки</p>
      )}
      {error && <p className="alert alert-error">{error}</p>}
    </>
  )
}
