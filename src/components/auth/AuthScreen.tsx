import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  Wallet,
} from 'lucide-react'
import { Alert, AlertDialog, AlertDialogContent } from '../ui'
import { useAuth } from '../../contexts/AuthContext'
import type { CurrencyCode } from '../../types/database'
import { CURRENCY_CONFIGS } from '../../utils/currency'

type AuthMode = 'login' | 'register'

export function AuthScreen() {
  const { signIn, signUp, isConfigured } = useAuth()
  const initialInviteFromUrl =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('invite')?.trim() ?? ''
      : ''
  const [mode, setMode] = useState<AuthMode>(
    initialInviteFromUrl ? 'register' : 'login',
  )
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [currency, setCurrency] = useState<CurrencyCode>('COP')
  const [inviteCode, setInviteCode] = useState(initialInviteFromUrl.toUpperCase())
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)
  const [errorDialogOpen, setErrorDialogOpen] = useState(false)

  const handleModeChange = (nextMode: AuthMode) => {
    setMode(nextMode)
    setErrorMessage(null)
    setInfoMessage(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage(null)
    setInfoMessage(null)

    if (!email.trim() || !password) {
      setErrorMessage('Ingresa tu correo electrónico y contraseña.')
      setErrorDialogOpen(true)
      return
    }

    if (mode === 'register') {
      if (fullName.trim().length < 2) {
        setErrorMessage('Ingresa tu nombre completo.')
        setErrorDialogOpen(true)
        return
      }
      if (password.length < 6) {
        setErrorMessage('La contraseña debe tener al menos 6 caracteres.')
        setErrorDialogOpen(true)
        return
      }
    }

    setSubmitting(true)
    try {
      if (mode === 'login') {
        const result = await signIn(email, password)
        if (result.error) {
          setErrorMessage(result.error)
          setErrorDialogOpen(true)
        }
      } else {
        const result = await signUp({
          email,
          password,
          fullName,
          currency,
          inviteCode: inviteCode.trim() || undefined,
        })
        if (result.error) {
          setErrorMessage(result.error)
          setErrorDialogOpen(true)
        } else if (result.needsEmailConfirmation) {
          setInfoMessage(
            'Cuenta creada con éxito. Revisa tu bandeja de entrada para confirmar tu correo antes de iniciar sesión.',
          )
          setMode('login')
          setPassword('')
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-950 px-4 py-10">
      {/* Fondo ambiental sutil */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-emerald-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 right-1/4 h-80 w-80 rounded-full bg-cyan-500/10 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-md">
        {/* Marca */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shadow-lg shadow-emerald-950/50">
            <Wallet className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            FinanzasApp
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Control de presupuestos, gastos y liquidación inteligente de deudas
          </p>
        </div>

        {/* Aviso si .env aún no está configurado */}
        {!isConfigured && (
          <Alert
            variant="warning"
            title="Configuración pendiente"
            description={
              <>
                <p className="font-semibold">Falta configurar Supabase (.env)</p>
                <p className="mt-1 text-xs opacity-80">
                  Copia <code className="rounded bg-black/20 px-1 py-0.5">.env.example</code> a{' '}
                  <code className="rounded bg-black/20 px-1 py-0.5">.env</code> y agrega tu{' '}
                  <code className="rounded bg-black/20 px-1 py-0.5">VITE_SUPABASE_URL</code> y{' '}
                  <code className="rounded bg-black/20 px-1 py-0.5">VITE_SUPABASE_ANON_KEY</code>.
                </p>
              </>
            }
          />
        )}

        {/* Tarjeta principal */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl shadow-black/50 backdrop-blur-sm sm:p-7">
          {/* Selector Login / Registro */}
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => handleModeChange('login')}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                mode === 'login'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('register')}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                mode === 'register'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label
                    htmlFor="full-name"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Nombre completo
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      id="full-name"
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ej. Camilo Rodríguez"
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2.5 pr-3.5 pl-10 text-sm text-white placeholder-slate-500 transition-colors focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="currency"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Moneda principal
                  </label>
                  <select
                    id="currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white transition-colors focus:border-emerald-500 focus:outline-none"
                  >
                    {Object.values(CURRENCY_CONFIGS).map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="invite-code"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Código de invitación a hogar compartido (opcional)
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      id="invite-code"
                      type="text"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                      placeholder="Ej. 7K9P-2X4M"
                      maxLength={12}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2.5 pr-3.5 pl-10 font-mono text-sm tracking-widest text-white uppercase placeholder-slate-500 transition-colors focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2.5 pr-3.5 pl-10 text-sm text-white placeholder-slate-500 transition-colors focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Contraseña
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2.5 pr-10 pl-10 text-sm text-white placeholder-slate-500 transition-colors focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                  }
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <AlertDialog>
              {({ onOpenChange }) => (
                <AlertDialogContent
                  open={errorDialogOpen}
                  onOpenChange={onOpenChange}
                  variant="destructive"
                  title="Error"
                  description={errorMessage ?? ''}
                  confirmText="Entendido"
                  onConfirm={() => setErrorDialogOpen(false)}
                />
              )}
            </AlertDialog>

            {infoMessage && (
              <Alert variant="success" description={infoMessage} />
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {mode === 'login' ? 'Ingresando...' : 'Creando cuenta...'}
                </>
              ) : (
                <>
                  {mode === 'login' ? 'Ingresar a mi cuenta' : 'Crear mi cuenta'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-center gap-2 border-t border-slate-800/80 pt-4 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-500/80" />
            <span>Sesión persistente y datos protegidos con RLS por usuario</span>
          </div>
        </div>
      </div>
    </div>
  )
}
