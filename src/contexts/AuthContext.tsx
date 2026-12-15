import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type { CurrencyCode, Profile } from '../types/database'
import { getLocaleForCurrency } from '../utils/currency'

interface AuthActionResult {
  error: string | null
  needsEmailConfirmation?: boolean
}

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  householdId: string | null
  loading: boolean
  isConfigured: boolean
  signIn: (email: string, password: string) => Promise<AuthActionResult>
  signUp: (params: {
    email: string
    password: string
    fullName: string
    currency: CurrencyCode
  }) => Promise<AuthActionResult>
  signOut: () => Promise<void>
  updateCurrency: (currency: CurrencyCode) => Promise<AuthActionResult>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

function translateAuthError(message: string): string {
  const normalized = message.toLowerCase()
  if (normalized.includes('invalid login credentials')) {
    return 'Correo o contraseña incorrectos.'
  }
  if (normalized.includes('email not confirmed')) {
    return 'Debes confirmar tu correo electrónico antes de iniciar sesión.'
  }
  if (normalized.includes('user already registered')) {
    return 'Ya existe una cuenta registrada con este correo electrónico.'
  }
  if (normalized.includes('password should be at least')) {
    return 'La contraseña debe tener al menos 6 caracteres.'
  }
  if (normalized.includes('rate limit')) {
    return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.'
  }
  return message
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState<boolean>(true)

  const fetchProfile = useCallback(async (userId: string) => {
    if (!isSupabaseConfigured) return
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()

    if (!error && data) {
      setProfile(data as Profile)
    }
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    let mounted = true

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return
        setSession(data.session)
        if (data.session?.user) {
          await fetchProfile(data.session.user.id)
        }
        setLoading(false)
      })
      .catch(() => {
        if (mounted) setLoading(false)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (nextSession?.user) {
        void fetchProfile(nextSession.user.id)
      } else {
        setProfile(null)
      }
      setLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [fetchProfile])

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!isSupabaseConfigured) {
        return {
          error:
            'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en tu archivo .env antes de iniciar sesión.',
        }
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (error) {
        return { error: translateAuthError(error.message) }
      }
      return { error: null }
    },
    [],
  )

  const signUp = useCallback(
    async ({
      email,
      password,
      fullName,
      currency,
    }: {
      email: string
      password: string
      fullName: string
      currency: CurrencyCode
    }): Promise<AuthActionResult> => {
      if (!isSupabaseConfigured) {
        return {
          error:
            'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en tu archivo .env antes de registrarte.',
        }
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            currency,
          },
        },
      })

      if (error) {
        return { error: translateAuthError(error.message) }
      }

      return {
        error: null,
        needsEmailConfirmation: Boolean(data.user && !data.session),
      }
    },
    [],
  )

  const signOut = useCallback(async () => {
    if (!isSupabaseConfigured) return
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
  }, [])

  const updateCurrency = useCallback(
    async (currency: CurrencyCode): Promise<AuthActionResult> => {
      if (!session?.user) {
        return { error: 'No hay sesión activa.' }
      }

      const locale = getLocaleForCurrency(currency)
      const { data, error } = await supabase
        .from('profiles')
        .update({ currency, locale })
        .eq('id', session.user.id)
        .select('*')
        .single()

      if (error) {
        return { error: error.message }
      }

      setProfile(data as Profile)
      return { error: null }
    },
    [session],
  )

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await fetchProfile(session.user.id)
    }
  }, [session, fetchProfile])

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        householdId: profile?.active_household_id ?? null,
        loading,
        isConfigured: isSupabaseConfigured,
        signIn,
        signUp,
        signOut,
        updateCurrency,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider')
  }
  return ctx
}
