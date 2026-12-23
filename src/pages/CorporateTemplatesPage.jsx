import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import TemplateFormDialog from '../components/TemplateFormDialog.jsx'
import { useAuth } from '../AuthContext.jsx'
import { formatDate } from '../labels.js'
import { deleteTemplate, installReferenceTemplate, listTemplates } from '../templatesApi.js'
import {
  deleteBrandProfile,
  downloadProfileJson,
  listBrandProfiles,
  PROFILE_STATUS_LABELS,
} from '../brandProfilesApi.js'

function MiniPalette({ profile }) {
  const colors = [...(profile.palette?.primary ?? []), ...(profile.palette?.secondary ?? [])].slice(0, 6)
  if (colors.length === 0) return null
  return (
    <div className="palette-swatches">
      {colors.map((color, i) => (
        <span key={i} className="palette-dot" style={{ background: color.hex }} title={color.name} />
      ))}
    </div>
  )
}

export default function CorporateTemplatesPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [templates, setTemplates] = useState(null)
  const [profiles, setProfiles] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  const load = useCallback(() => {
    listTemplates()
      .then((data) => {
        setTemplates(data)
        setError('')
      })
      .catch((err) => setError(err.message))
    listBrandProfiles()
      .then((data) => setProfiles(data))
      .catch((err) => console.error('brand profiles load failed', err))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const installReference = async () => {
    setInstalling(true)
    setError('')
    try {
      const created = await installReferenceTemplate()
      setCreating(false)
      navigate(`/corporate-templates/${created.id}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setInstalling(false)
    }
  }

  const removeProfile = async (profile) => {
    if (!window.confirm(`Удалить профиль бренда «${profile.brand_name}»?`)) return
    try {
      await deleteBrandProfile(profile)
      setProfiles((current) => current.filter((item) => item.id !== profile.id))
    } catch (err) {
      setError(err.message)
    }
  }

  const confirmDelete = async (template) => {
    setDeletingId(template.id)
    setError('')
    try {
      await deleteTemplate(template)
      setTemplates((current) => current.filter((item) => item.id !== template.id))
      setConfirmDeleteId(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section className="page">
      <header className="page-header">
        <div className="page-title-row">
          <h1 className="title">Корпоративные шаблоны</h1>
          <div className="page-title-row">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={installReference}
              disabled={installing}
            >
              {installing ? 'Добавляем эталон…' : 'Установить «Росводоканал»'}
            </button>
            <Link to="/brand-import" className="btn btn-ghost">Импорт брендбука (PDF)</Link>
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              Загрузить шаблон
            </button>
          </div>
        </div>
        <p className="muted">
          Фирменные презентации PowerPoint. Их цвета, шрифты, фон и отступы применяются к новым презентациям.
        </p>
        <p className="muted small">
          Кнопка «Установить «Росводоканал»» добавляет эталонный шаблон, собранный по брендбуку:
          палитра Pantone 275/300/485 C, шрифт PF BeauSans Pro (fallback Arial), логотип и «волна».
        </p>
      </header>

      {error && <p className="alert alert-error">{error}</p>}
      {templates === null && !error && <p className="muted">Загружаем шаблоны…</p>}

      {templates?.length === 0 && (
        <div className="card empty">
          <p>Пока нет ни одного корпоративного шаблона.</p>
        </div>
      )}

      {templates?.length > 0 && (
        <ul className="list">
          {templates.map((template) => (
            <li key={template.id}>
              <Link to={`/corporate-templates/${template.id}`} className="card list-item list-item-wrap">
                <div className="list-item-main">
                  <strong className="list-title">{template.name}</strong>
                  <div className="list-item-meta">
                    {template.brand && <span className="tag">{template.brand}</span>}
                    <span className="muted small">Обновлён {formatDate(template.updated_at)}</span>
                  </div>
                </div>
                <div className="list-meta">
                  {template.current && <span className="tag tag-success">Версия {template.current.version_number}</span>}
                </div>
              </Link>
              {user?.id === template.created_by && (
                <div className="delete-confirm-row">
                  {confirmDeleteId === template.id ? (
                    <>
                      <span className="muted small">Удалить шаблон и все его версии?</span>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={deletingId === template.id}
                        onClick={() => confirmDelete(template)}
                      >
                        {deletingId === template.id ? 'Удаляем…' : 'Удалить'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Отмена
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmDeleteId(template.id)}
                    >
                      Удалить ✕
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <section className="stack">
        <h2 className="subtitle">Профили брендов</h2>
        {profiles === null && <p className="muted">Загружаем профили…</p>}
        {profiles?.length === 0 && (
          <p className="muted small">
            Пока нет ни одного профиля. Загрузите PDF-брендбук через «Импорт брендбука (PDF)».
          </p>
        )}
        {profiles?.length > 0 && (
          <ul className="list">
            {profiles.map((profile) => (
              <li key={profile.id}>
                <div className="card list-item">
                  <div className="list-item-main">
                    <strong className="list-title">{profile.brand_name}</strong>
                    <div className="list-item-meta">
                      <MiniPalette profile={profile.profile} />
                      <span className="muted small">
                        Ассетов: {Object.keys(profile.asset_keys ?? {}).length || (profile.profile?.assets?.length ?? 0)}
                      </span>
                      <span className="muted small">
                        Обновлён {formatDate(profile.updated_at)}
                      </span>
                    </div>
                  </div>
                  <div className="list-meta brand-profile-actions">
                    {profile.currentVersion && (
                      <span className="tag tag-success">Версия {profile.currentVersion.version_number}</span>
                    )}
                    <span className={`tag ${profile.profile?.status === 'parsed' ? 'tag-success' : ''}`}>
                      {PROFILE_STATUS_LABELS[profile.profile?.status] ?? 'Требует проверки'}
                    </span>
                    <Link to={`/brand-profiles/${profile.id}`} className="btn btn-ghost btn-sm">
                      Открыть карту признаков
                    </Link>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => downloadProfileJson(profile)}
                    >
                      Скачать JSON
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => removeProfile(profile)}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {creating && (
        <TemplateFormDialog
          onClose={() => setCreating(false)}
          onSaved={(created) => navigate(`/corporate-templates/${created.id}`)}
        />
      )}
    </section>
  )
}
