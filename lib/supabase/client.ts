// ============================================================
// SUPABASE CLIENT – lazy initialization
// Klient tworzony tylko gdy faktycznie jest potrzebny,
// nie przy starcie aplikacji (unikamy błędów przy braku .env)
// ============================================================

import { createClient, SupabaseClient } from '@supabase/supabase-js'

let _supabase: SupabaseClient | null = null
let _supabaseAdmin: SupabaseClient | null = null

function getSupabaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!url || url.includes('your_')) throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set')
  return url
}

// Klient publiczny – używany na frontendzie, ograniczone uprawnienia
export function getSupabase(): SupabaseClient {
  if (!_supabase) {
    _supabase = createClient(getSupabaseUrl(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
  }
  return _supabase
}

// Klient serwisowy – pełne uprawnienia, tylko na backendzie
export function getSupabaseAdmin(): SupabaseClient {
  if (!_supabaseAdmin) {
    _supabaseAdmin = createClient(getSupabaseUrl(), process.env.SUPABASE_SERVICE_ROLE_KEY!)
  }
  return _supabaseAdmin
}

// Aliasy dla wstecznej kompatybilności (używamy getterów zamiast bezpośrednich instancji)
export const supabase = new Proxy({} as SupabaseClient, {
  get: (_, prop) => getSupabase()[prop as keyof SupabaseClient],
})

export const supabaseAdmin = new Proxy({} as SupabaseClient, {
  get: (_, prop) => getSupabaseAdmin()[prop as keyof SupabaseClient],
})
