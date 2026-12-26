import { supabase } from './lib/supabase.js'
import { buildOutline } from './lib/content.js'
import { buildPptx, getThemeByKey, ROSVODOKANAL_COLORS } from './lib/pptxBuilder.js'
import { buildPdf } from './lib/pdfBuilder.js'
import { saveBlob } from './lib/saveBlob.js'
import { getVersionTheme } from './templatesApi.js'
import { downloadBrandAsset, getBrandProfile, getBrandProfileForTemplate } from './brandProfilesApi.js'

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

function formatError(err) {
  if (err?.message?.includes('JWT')) return 'Сессия истекла. Войдите снова.'
  if (err?.message) return err.message
  return 'Что-то пошло не так, попробуйте еще раз'
}

export async function getSession() {
  if (!supabase) return { session: null }
  const { data: { session } } = await supabase.auth.getSession()
  return session
}

export async function signIn(email, password) {
  if (!supabase) throw new ApiError('Supabase не настроен: задайте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env', 500)
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new ApiError(error.message, 401)
  return data
}

export async function signUp(email, password, name) {
  if (!supabase) throw new ApiError('Supabase не настроен: задайте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env', 500)
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  })
  if (error) throw new ApiError(error.message, 400)
  return data
}

export async function signOut() {
  if (supabase) await supabase.auth.signOut()
}

export async function getCurrentUser() {
  if (!supabase) return null
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  return { id: user.id, name: user.user_metadata?.name || user.email }
}

export const api = {
  async listTasks() {
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw new ApiError(formatError(error), 500)
    return data.map(mapTask)
  },

  async getTask(id) {
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (error) throw new ApiError(formatError(error), 500)
    if (!data) throw new ApiError('Задача не найдена', 404)
    return mapTask(data)
  },

  async createTask(body) {
    console.info('[Presentator] Создание презентации', {
      template_id: body.template_id,
      template_version_id: body.template_version_id,
    })
    const request = { ...body }
    delete request.mode

    const { data, error } = await supabase
      .from('tasks')
      .insert({
        title: body.title,
        want_pdf: body.want_pdf,
        request,
        status: 'processing',
        progress: 0,
      })
      .select()
      .single()
    if (error) throw new ApiError(formatError(error), 500)

    const task = mapTask(data)
    try {
      await generatePresentation(task)
    } catch (err) {
      await supabase.from('tasks').update({ status: 'failed', error: err.message }).eq('id', task.id)
      return { ...task, status: 'failed', error: err.message }
    }
    return await this.getTask(task.id)
  },

  async deleteTask(taskId, pptxKey, pdfKey) {
    const paths = [pptxKey, pdfKey].filter(Boolean)
    if (paths.length) {
      await supabase.storage.from('presentations').remove(paths)
    }
    const { error } = await supabase.from('tasks').delete().eq('id', taskId)
    if (error) throw new ApiError(formatError(error), 500)
  },

  async rebuildTask(taskId, changes) {
    const parent = await this.getTask(taskId)
    const newRequest = { ...parent.request, ...changes }
    const title = changes.title || parent.title
    const wantPdf = changes.want_pdf ?? parent.want_pdf

    const { data, error } = await supabase
      .from('tasks')
      .insert({
        parent_task_id: parent.id,
        title,
        want_pdf: wantPdf,
        request: newRequest,
        status: 'processing',
        progress: 0,
      })
      .select()
      .single()
    if (error) throw new ApiError(formatError(error), 500)

    const task = mapTask(data)
    setTimeout(() => {
      generatePresentation(task).catch(async (err) => {
        await supabase
          .from('tasks')
          .update({ status: 'failed', progress: 0, error: err.message })
          .eq('id', task.id)
      })
    }, 0)
    return task
  },
  async saveTaskOutline(taskId, outline) {
    const { error } = await supabase
      .from('tasks')
      .update({ outline })
      .eq('id', taskId)
    if (error) throw new ApiError(formatError(error), 500)
  },
}

function mapTask(row) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    progress: row.progress,
    error: row.error,
    parent_task_id: row.parent_task_id,
    want_pdf: row.want_pdf,
    request: row.request,
    outline: row.outline,
    ai_generated: Boolean(row.request?.ai_generated || row.outline?.some((slide) => slide.visualAdvisor)),
    has_pptx: !!row.pptx_key,
    has_pdf: !!row.pdf_key,
    created_at: row.created_at,
    updated_at: row.updated_at,
    _pptx_key: row.pptx_key,
    _pdf_key: row.pdf_key,
  }
}

function profileToTheme(profile, baseTheme) {
  const data = profile.profile ?? {}
  const primary = data.palette?.primary ?? []
  const secondary = data.palette?.secondary ?? []
  const pick = (index, fallback) => (primary[index]?.hex ?? fallback).replace('#', '')
  const colors = {
    ...baseTheme.colors,
    primary: pick(0, baseTheme.colors.primary),
    dark: pick(1, baseTheme.colors.dark),
    accent: pick(2, baseTheme.colors.accent),
    secondary: (secondary[0]?.hex ?? baseTheme.colors.secondary ?? baseTheme.colors.muted).replace('#', ''),
    muted: (secondary[1]?.hex ?? baseTheme.colors.muted).replace('#', ''),
    text: pick(1, baseTheme.colors.text),
  }
  const family = data.fonts?.primary?.family ?? baseTheme.font
  return {
    ...baseTheme,
    brandId: `profile:${profile.slug || profile.id}`,
    brandProfile: { id: profile.id, status: data.status ?? 'needs_review', slug: profile.slug },
    colors,
    font: family,
    headingFont: family,
  }
}

async function resolveTheme(req, visualAdvisor) {
  if (req.template_id === 'rosvodokanal') {
    const baseTheme = req.template_version_id
      ? await getVersionTheme(req.template_version_id)
      : getThemeByKey('default')
    return { ...baseTheme, brandId: 'rosvodokanal', colors: ROSVODOKANAL_COLORS }
  }
  if (req.template_version_id) {
    return getVersionTheme(req.template_version_id)
  }
  return getThemeByKey(visualAdvisor ? 'corporate' : req.template_id || 'default')
}

async function resolveBrandProfile(theme, req) {
  try {
    let profile = null
    if (theme.brandProfile?.id) {
      profile = await getBrandProfile(theme.brandProfile.id)
    } else if (req.template_id && req.template_id !== 'rosvodokanal') {
      profile = await getBrandProfileForTemplate(req.template_id)
    }
    if (!profile) return theme
    if (!theme.brandProfile?.id) theme = profileToTheme(profile, theme)
    const assets = {}
    for (const [key, fileKey] of Object.entries(profile.asset_keys ?? {})) {
      try {
        const blob = await downloadBrandAsset(fileKey)
        const bytes = new Uint8Array(await blob.arrayBuffer())
        let binary = ''
        for (const byte of bytes) binary += String.fromCharCode(byte)
        assets[key] = `data:image/png;base64,${btoa(binary)}`
      } catch {
        // asset optional
      }
    }
    return { ...theme, brandAssets: assets, brandRules: profile.profile?.rules ?? [] }
  } catch {
    return theme
  }
}

export async function generatePresentation(task) {
  const req = task.request
  const outline = buildOutline(req)
  let theme = await resolveTheme(req, outline.some((slide) => slide.visualAdvisor))
  theme = await resolveBrandProfile(theme, req)

  console.info('[Presentator] Сборка PPTX', {
    template_id: req.template_id,
    template_version_id: req.template_version_id,
    brand: theme.brandId ?? null,
  })
  const pptxBlob = await buildPptx(task.title, outline, theme)
  const pptxFileName = `presentations/${task.id}/${Date.now()}.pptx`
  const { error: pptxError } = await supabase.storage
    .from('presentations')
    .upload(pptxFileName, pptxBlob, { contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
  if (pptxError) throw new Error('Не удалось сохранить PPTX: ' + pptxError.message)

  const update = {
    status: 'completed',
    progress: 100,
    outline,
    pptx_key: pptxFileName,
  }

  // PDF is always built because the preview dialog needs it; the
  // "download PDF" option only controls whether it is offered as a file.
  try {
    const pdfBlob = await buildPdf(task.title, outline, theme)
    const pdfFileName = `presentations/${task.id}/${Date.now()}.pdf`
    const { error: pdfError } = await supabase.storage
      .from('presentations')
      .upload(pdfFileName, pdfBlob, { contentType: 'application/pdf' })
    if (!pdfError) update.pdf_key = pdfFileName
  } catch {
    // PDF optional — PPTX is the primary deliverable
  }

  await supabase.from('tasks').update(update).eq('id', task.id)
}

async function downloadBlob(key, filename) {
  const { data, error } = await supabase.storage
    .from('presentations')
    .download(key)
  if (error) throw new ApiError('Не удалось скачать файл', error.status || 500)
  saveBlob(data, filename)
}

export async function downloadResult(taskId, taskPptxKey, title) {
  const safeName = title.replace(/[\\/:*?"<>|]/g, '_')
  await downloadBlob(taskPptxKey, `${safeName}.pptx`)
}

export async function downloadPdfResult(taskPdfKey, title) {
  const safeName = title.replace(/[\\/:*?"<>|]/g, '_')
  await downloadBlob(taskPdfKey, `${safeName}.pdf`)
}

export async function getPreviewBlob(storageKey) {
  const { data, error } = await supabase.storage
    .from('presentations')
    .download(storageKey)
  if (error) throw new ApiError('Не удалось загрузить файл для предпросмотра', error.status || 500)
  return data
}
