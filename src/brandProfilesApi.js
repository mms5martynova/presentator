import { supabase } from './lib/supabase.js'
import { saveBlob } from './lib/saveBlob.js'

const BUCKET = 'brand-assets'
const PROFILE_QUERY = '*, versions:brand_profile_versions(*)'

export const PROFILE_STATUS_LABELS = {
  parsed: 'Разобран',
  needs_review: 'Требует проверки',
  error: 'Ошибка разбора',
}

function mapProfile(row) {
  const versions = [...(row.versions ?? [])].sort((a, b) => b.version_number - a.version_number)
  return {
    ...row,
    versions,
    currentVersion: versions[0] ?? null,
  }
}

function currentUserName(user) {
  return user?.user_metadata?.name || user?.email || null
}

export function isBrandProfileAvailable() {
  return Boolean(supabase)
}

export async function listBrandProfiles() {
  const { data, error } = await supabase
    .from('brand_profiles')
    .select(PROFILE_QUERY)
    .order('created_at', { ascending: false })
  if (error) {
    console.error('listBrandProfiles failed', error)
    throw new Error('Не удалось загрузить профили бренда')
  }
  return data.map(mapProfile)
}

export async function getBrandProfile(profileId) {
  const { data, error } = await supabase
    .from('brand_profiles')
    .select(PROFILE_QUERY)
    .eq('id', profileId)
    .maybeSingle()
  if (error) {
    console.error('getBrandProfile failed', error)
    throw new Error('Не удалось загрузить профиль бренда')
  }
  if (!data) throw new Error('Профиль бренда не найден')
  return mapProfile(data)
}

export async function getBrandProfileForTemplate(templateId) {
  // template_id в brand_profiles — uuid; строковые идентификаторы тем
  // ('default', 'corporate', 'rosvodokanal') профиля не имеют.
  if (!templateId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(templateId))) {
    return null
  }
  const { data, error } = await supabase
    .from('brand_profiles')
    .select(PROFILE_QUERY)
    .eq('template_id', templateId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('getBrandProfileForTemplate failed', error)
    throw new Error('Не удалось загрузить профиль бренда')
  }
  return data ? mapProfile(data) : null
}

function toParserVersion(profile) {
  return {
    brand_name: profile.brand_name || '',
    source_document: profile.source_document || null,
    palette: profile.palette || { primary: [], secondary: [] },
    fonts: profile.fonts || null,
    assets: profile.assets || [],
    rules: profile.rules || [],
    status: profile.status || 'needs_review',
    confidence: typeof profile.confidence === 'number' ? profile.confidence : 0.5,
  }
}

export async function createBrandProfile({ brandName, sourceDocument, templateId, profile }) {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError) {
    console.error('brand profile user lookup failed', userError)
    throw new Error('Не удалось определить пользователя')
  }

  const payload = {
    slug: `brand-${crypto.randomUUID()}`,
    brand_name: brandName,
    source_document: sourceDocument || null,
    template_id: templateId || null,
    profile,
    asset_keys: {},
    created_by: user?.id ?? null,
  }
  const { data, error } = await supabase
    .from('brand_profiles')
    .insert(payload)
    .select(PROFILE_QUERY)
    .maybeSingle()
  if (error) {
    console.error('createBrandProfile failed', error)
    throw new Error('Не удалось сохранить профиль бренда')
  }
  const mapped = mapProfile(data)

  const { error: versionError } = await supabase.from('brand_profile_versions').insert({
    profile_id: mapped.id,
    version_number: 1,
    profile: toParserVersion(profile),
    change_note: 'Импорт из PDF-брендбука',
    author_name: currentUserName(user),
  })
  if (versionError) {
    console.error('brand profile version insert failed', versionError)
    throw new Error('Не удалось сохранить версию профиля')
  }
  return mapped
}

export async function updateBrandProfile(profileId, { brandName, templateId, profile }) {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError) {
    console.error('brand profile user lookup failed', userError)
    throw new Error('Не удалось определить пользователя')
  }

  const { data: existing, error: fetchError } = await supabase
    .from('brand_profiles')
    .select('profile, versions:brand_profile_versions(version_number)')
    .eq('id', profileId)
    .maybeSingle()
  if (fetchError || !existing) {
    console.error('updateBrandProfile fetch failed', fetchError)
    throw new Error('Не удалось загрузить профиль бренда')
  }

  const payload = { profile, updated_at: new Date().toISOString() }
  if (brandName !== undefined) payload.brand_name = brandName
  if (templateId !== undefined) payload.template_id = templateId || null

  const { error } = await supabase.from('brand_profiles').update(payload).eq('id', profileId)
  if (error) {
    console.error('updateBrandProfile failed', error)
    throw new Error('Не удалось сохранить профиль бренда')
  }

  const nextNumber =
    Math.max(0, ...(existing.versions ?? []).map((item) => item.version_number)) + 1
  const { error: versionError } = await supabase.from('brand_profile_versions').insert({
    profile_id: profileId,
    version_number: nextNumber,
    profile: toParserVersion(profile),
    change_note: 'Профиль подтверждён пользователем',
    author_name: currentUserName(user),
  })
  if (versionError) {
    console.error('brand profile version insert failed', versionError)
    throw new Error('Не удалось сохранить версию профиля')
  }
  return getBrandProfile(profileId)
}

export async function deleteBrandProfile(profile) {
  const assetKeys = Object.values(profile.asset_keys ?? {})
  if (assetKeys.length) {
    const { error: storageError } = await supabase.storage.from(BUCKET).remove(assetKeys)
    if (storageError) console.error('brand asset cleanup failed', storageError)
  }
  const { error } = await supabase.from('brand_profiles').delete().eq('id', profile.id)
  if (error) {
    console.error('deleteBrandProfile failed', error)
    throw new Error('Не удалось удалить профиль бренда')
  }
}

export function assetPath(profileId, fileName) {
  return `profiles/${profileId}/${fileName}`
}

export async function uploadBrandAsset(profileId, fileName, blob, contentType) {
  const path = assetPath(profileId, fileName)
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType,
    upsert: true,
  })
  if (error) {
    console.error('brand asset upload failed', error)
    throw new Error('Не удалось сохранить файл ассета')
  }
  return path
}

export async function downloadBrandAsset(fileKey) {
  const { data, error } = await supabase.storage.from(BUCKET).download(fileKey)
  if (error) {
    console.error('brand asset download failed', error)
    throw new Error('Не удалось скачать файл ассета')
  }
  return data
}

export async function createAssetUrl(fileKey) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(fileKey, 600)
  if (error) {
    console.error('brand asset url failed', error)
    throw new Error('Не удалось получить ссылку на ассет')
  }
  return data.signedUrl
}

export function downloadProfileJson(profile) {
  const payload = {
    brand_name: profile.brand_name,
    source_document: profile.source_document,
    template_id: profile.template_id,
    parser_version: profile.parser_version,
    profile: profile.profile,
    asset_keys: profile.asset_keys,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const safeName = (profile.brand_name || 'brand-profile').replace(/[\\/:*?"<>|]/g, '_')
  saveBlob(blob, `${safeName}-profile.json`)
}

export async function parsePdfFile(file, handlers = {}) {
  const { parseBrandbookPdf } = await import('./lib/brandParser.js')
  return parseBrandbookPdf(file, handlers)
}
