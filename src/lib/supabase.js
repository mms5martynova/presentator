import { createClient } from '@supabase/supabase-js'

const fallbackUrl = 'https://xszbdknabewdllagodzf.supabase.co'
const fallbackAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhzemJka25hYmV3ZGxsYWdvZHpmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4NjQwOTEsImV4cCI6MjExMzQ0MDA5MX0.iop6Z3FmClKHOhdcqqbMgIHV3W4l5Xe2A7Xwmpq_I_I'

const url = import.meta.env.VITE_SUPABASE_URL || import.meta.env.SUPABASE_URL || fallbackUrl
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.SUPABASE_ANON_KEY || fallbackAnonKey

if (!url || !anonKey) {
  console.error(
    'Supabase не настроен: задайте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY ' +
      'в настройках опубликованного приложения.',
  )
}

export const supabase =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    : null
