import { useState } from 'react'
import BrandAssetList from './BrandAssetList.jsx'

const RULE_CATEGORY_LABELS = { logo: 'Логотип', color: 'Цвета', element: 'Элементы' }
const SAMPLE_TEXT = 'АБВГДЕЁЖЗИЙ КЛМНОПРСТУФХЦЧШЩ абвгдеёжзийклмнопрстуфхцчшщ 0123456789'

export function withEnabledFlags(source) {
  return {
    ...source,
    palette: {
      primary: (source.palette?.primary ?? []).map((color) => ({ ...color, enabled: true })),
      secondary: (source.palette?.secondary ?? []).map((color) => ({ ...color, enabled: true })),
    },
    rules: (source.rules ?? []).map((rule) => ({ ...rule, enabled: true })),
    assets: (source.assets ?? []).map((asset, index) => ({
      ...asset,
      id: asset.id ?? `asset_${index + 1}`,
      enabled: true,
    })),
  }
}

export default function BrandProfileReview({ value, onChange, profileId, onSave, saving, error }) {
  const [tab, setTab] = useState('features')
  const [newRule, setNewRule] = useState('')

  const updateColor = (list, index, patch) => {
    onChange({
      ...value,
      palette: {
        ...value.palette,
        [list]: value.palette[list].map((color, i) => (i === index ? { ...color, ...patch } : color)),
      },
    })
  }

  const updateRule = (index, patch) => {
    onChange({
      ...value,
      rules: value.rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)),
    })
  }

  const updateAsset = (id, patch) => {
    onChange({
      ...value,
      assets: value.assets.map((asset) => (asset.id === id ? { ...asset, ...patch } : asset)),
    })
  }

  const setPrimaryFont = (family) => {
    onChange({
      ...value,
      fonts: {
        ...value.fonts,
        primary: { ...value.fonts.primary, family },
      },
    })
  }

  const addRule = () => {
    const text = newRule.trim()
    if (!text) return
    onChange({ ...value, rules: [...value.rules, { category: 'element', text, enabled: true }] })
    setNewRule('')
  }

  const fonts = value.fonts ?? {}
  const colors = [...(value.palette?.primary ?? []), ...(value.palette?.secondary ?? [])]
  const status = value.status ?? 'needs_review'

  return (
    <div className="stack">
      <div className="card brand-summary">
        <div className="brand-summary-row">
          <span className="label">Уверенность извлечения</span>
          <span className="tag tag-success">{Math.round((value.confidence ?? 0) * 100)}%</span>
        </div>
        <div className="brand-confidence">
          <span>Цвета</span>
          <span>Шрифты</span>
          <span>Ассеты</span>
        </div>
        {status === 'needs_review' && (
          <p className="brand-warning">Проверьте и подтвердите: часть признаков распознана приблизительно.</p>
        )}
      </div>

      <div className="filter-tabs">
        <button
          type="button"
          className={`filter-tab ${tab === 'features' ? 'filter-tab-active' : ''}`}
          onClick={() => setTab('features')}
        >
          Признаки
        </button>
        <button
          type="button"
          className={`filter-tab ${tab === 'assets' ? 'filter-tab-active' : ''}`}
          onClick={() => setTab('assets')}
        >
          Ассеты
        </button>
      </div>

      {tab === 'features' ? (
        <div className="stack">
          <section className="stack">
            <h3 className="subtitle">Палитра</h3>
            <div className="brand-color-list">
              {['primary', 'secondary'].map((list) =>
                (value.palette?.[list] ?? []).map((color, index) => (
                  <label key={`${list}-${index}`} className="brand-color-card">
                    <input
                      type="checkbox"
                      checked={color.enabled}
                      onChange={() => updateColor(list, index, { enabled: !color.enabled })}
                    />
                    <span className="brand-color-swatch" style={{ background: color.hex }} />
                    <span className="brand-color-info">
                      <strong>{color.name}</strong>
                      <span className="mono small">
                        {color.hex}
                        {color.rgb ? ` · RGB ${color.rgb.join(', ')}` : ''}
                      </span>
                      {color.pantone && <span className="small">Pantone {color.pantone}</span>}
                      <span className="muted small">
                        {list === 'primary' ? 'Основной' : 'Дополнительный'}
                        {color.source_page ? ` · стр. ${color.source_page}` : ''}
                        {color.detected_from_pixels ? ' · со страницы' : ''}
                      </span>
                    </span>
                  </label>
                )),
              )}
            </div>
            {colors.length === 0 && <p className="muted small">Цвета не найдены — добавьте их вручную после сохранения.</p>}
          </section>

          <section className="stack">
            <h3 className="subtitle">Шрифты</h3>
            <div className="card brand-font-card">
              {fonts.primary ? (
                <>
                  <div className="brand-font-sample" style={{ fontFamily: `"${fonts.primary.family}", Arial, sans-serif` }}>
                    {SAMPLE_TEXT}
                  </div>
                  <div className="brand-font-meta">
                    <span><strong>{fonts.primary.family}</strong></span>
                    <span className="muted small">Начертания: {(fonts.primary.weights ?? []).join(', ') || '—'}</span>
                    {fonts.primary.mapping && (
                      <span className="muted small">
                        Назначение: {Object.entries(fonts.primary.mapping).map(([role, weight]) => `${role} — ${weight}`).join('; ')}
                      </span>
                    )}
                  </div>
                  {(fonts.detected ?? []).length > 0 && (
                    <label className="field">
                      <span className="label">Основной шрифт</span>
                      <select
                        className="input"
                        value={fonts.primary.family}
                        onChange={(event) => setPrimaryFont(event.target.value)}
                      >
                        {fonts.primary.family &&
                          !fonts.detected.some((item) => item.name === fonts.primary.family) && (
                            <option value={fonts.primary.family}>{fonts.primary.family}</option>
                          )}
                        {fonts.detected.map((item) => (
                          <option key={item.name} value={item.name}>{item.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              ) : (
                <p className="muted small">Шрифт не распознан — проверьте документ или укажите его позже.</p>
              )}
              {fonts.fallback && (
                <span className="muted small">
                  Fallback: {fonts.fallback.family} ({(fonts.fallback.weights ?? []).join(', ') || 'Regular, Bold'})
                  {fonts.fallback.usage ? ` — ${fonts.fallback.usage}` : ''}
                </span>
              )}
            </div>
          </section>

          <section className="stack">
            <h3 className="subtitle">Правила</h3>
            <ul className="brand-rule-list">
              {value.rules.map((rule, index) => (
                <li key={index} className={`brand-rule ${rule.enabled ? '' : 'brand-rule-off'}`}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => updateRule(index, { enabled: !rule.enabled })}
                    />
                    <span className="tag">{RULE_CATEGORY_LABELS[rule.category] ?? rule.category}</span>
                    <span>{rule.text}</span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="brand-rule-add">
              <input
                className="input"
                placeholder="Добавить правило вручную"
                value={newRule}
                onChange={(event) => setNewRule(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && addRule()}
              />
              <button type="button" className="btn btn-secondary" onClick={addRule} disabled={!newRule.trim()}>
                Добавить
              </button>
            </div>
          </section>
        </div>
      ) : (
        <BrandAssetList
          assets={value.assets}
          profileId={profileId}
          onToggle={(id) => updateAsset(id, { enabled: !(value.assets.find((a) => a.id === id)?.enabled !== false) })}
          onReplace={(id) => updateAsset(id, { enabled: true })}
        />
      )}

      {error && <p className="alert alert-error">{error}</p>}

      {onSave && (
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={onSave} disabled={saving}>
            {saving ? 'Сохраняем профиль…' : 'Сохранить профиль'}
          </button>
        </div>
      )}
    </div>
  )
}
