import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  Share2,
  Shield,
  Trash2,
  UserPlus,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import {
  createHouseholdInvite,
  formatInviteCode,
  getHouseholdAccounts,
  getHouseholdDetails,
  joinHouseholdByCode,
  removeHouseholdAccount,
  renameHousehold,
} from '../../services/householdService'
import type {
  Household,
  HouseholdAccount,
  HouseholdInvite,
} from '../../types/database'

export function SharedHouseholdPanel() {
  const { user, householdId, refreshProfile } = useAuth()

  const [household, setHousehold] = useState<Household | null>(null)
  const [accounts, setAccounts] = useState<HouseholdAccount[]>([])
  const [loading, setLoading] = useState(false)

  // Nombre del hogar
  const [nameInput, setNameInput] = useState('')
  const [savingName, setSavingName] = useState(false)

  // Invitación generada
  const [invite, setInvite] = useState<HouseholdInvite | null>(null)
  const [generatingInvite, setGeneratingInvite] = useState(false)
  const [copied, setCopied] = useState(false)

  // Unirse con código
  const [joinCode, setJoinCode] = useState('')
  const [joining, setJoining] = useState(false)
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const loadHouseholdInfo = useCallback(async () => {
    if (!householdId) return
    setLoading(true)
    try {
      const [details, accs] = await Promise.all([
        getHouseholdDetails(householdId),
        getHouseholdAccounts(householdId),
      ])
      setHousehold(details)
      setNameInput(details?.name ?? '')
      setAccounts(accs)
    } finally {
      setLoading(false)
    }
  }, [householdId])

  useEffect(() => {
    loadHouseholdInfo()
  }, [loadHouseholdInfo])

  const myAccount = accounts.find((a) => a.user_id === user?.id)
  const isOwner = myAccount?.role === 'owner'

  const handleRename = async (e: FormEvent) => {
    e.preventDefault()
    if (!householdId || !nameInput.trim()) return
    setSavingName(true)
    setFeedback(null)
    const { error } = await renameHousehold(householdId, nameInput)
    setSavingName(false)
    if (error) {
      setFeedback({ type: 'error', text: error })
    } else {
      setFeedback({ type: 'success', text: 'Nombre del hogar actualizado.' })
      loadHouseholdInfo()
    }
  }

  const handleGenerateInvite = async () => {
    if (!householdId) return
    setGeneratingInvite(true)
    setFeedback(null)
    const { invite: nextInvite, error } = await createHouseholdInvite(householdId)
    setGeneratingInvite(false)
    if (error) {
      setFeedback({ type: 'error', text: error })
    } else if (nextInvite) {
      setInvite(nextInvite)
      setCopied(false)
    }
  }

  const handleCopyCode = async () => {
    if (!invite) return
    const formatted = formatInviteCode(invite.code)
    try {
      await navigator.clipboard.writeText(formatted)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setFeedback({
        type: 'error',
        text: `No se pudo copiar automáticamente. Código: ${formatted}`,
      })
    }
  }

  const handleShareWhatsApp = () => {
    if (!invite) return
    const formatted = formatInviteCode(invite.code)
    const text = `Hola! Te invito a unirte a nuestro hogar compartido en FinanzasApp (${household?.name ?? 'Nuestro Hogar'}). Crea tu cuenta, ve a Ajustes → Hogar Compartido e ingresa este código (válido por 24h): ${formatted}`
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      '_blank',
      'noopener,noreferrer',
    )
  }

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault()
    if (!joinCode.trim()) return
    setJoining(true)
    setFeedback(null)
    const res = await joinHouseholdByCode(joinCode)
    setJoining(false)
    if (res.error) {
      setFeedback({ type: 'error', text: res.error })
      return
    }
    setJoinCode('')
    setInvite(null)
    setFeedback({
      type: 'success',
      text: `¡Listo! Ahora estás vinculado a "${res.householdName ?? 'Hogar Compartido'}". Sincronizando datos...`,
    })
    await refreshProfile()
  }

  const handleRemoveAccount = async (target: HouseholdAccount) => {
    if (!householdId) return
    if (
      !window.confirm(
        `¿Desvincular a ${target.full_name} de este hogar compartido?`,
      )
    ) {
      return
    }
    const { error } = await removeHouseholdAccount(householdId, target.user_id)
    if (error) {
      setFeedback({ type: 'error', text: error })
    } else {
      setFeedback({
        type: 'success',
        text: `${target.full_name} fue desvinculado.`,
      })
      loadHouseholdInfo()
    }
  }

  if (!householdId) {
    return (
      <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-xs text-amber-200">
        <p className="font-semibold text-amber-100">
          Falta ejecutar la migración de Hogar Compartido en Supabase
        </p>
        <p className="mt-1 text-amber-200/80">
          Ejecuta el archivo{' '}
          <code className="rounded bg-amber-950/60 px-1 py-0.5">
            supabase/migration_shared_household.sql
          </code>{' '}
          en el SQL Editor de Supabase y recarga la app para activar invitaciones por código.
        </p>
      </section>
    )
  }

  return (
    <section className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-slate-900 to-slate-900 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Share2 className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-bold text-white">
            Hogar Compartido (Invitación por Código Temporal)
          </h2>
        </div>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />}
      </div>

      <p className="mb-4 text-xs text-slate-300">
        Cada persona crea su propia cuenta con correo y contraseña. Genera un código único válido por 24 horas para vincular a tu pareja al mismo presupuesto, deudas y prima en tiempo real.
      </p>

      {/* Nombre del hogar */}
      {isOwner && (
        <form onSubmit={handleRename} className="mb-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Nombre del hogar (ej. Hogar Pámela y Marco)"
            className="min-w-52 flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={savingName}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            {savingName ? 'Guardando...' : 'Renombrar'}
          </button>
        </form>
      )}

      {/* Cuentas vinculadas */}
      <div className="mb-5 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Cuentas vinculadas a &quot;{household?.name ?? 'Mi Hogar'}&quot; (
          {accounts.length})
        </p>
        <div className="space-y-2">
          {accounts.map((acc) => (
            <div
              key={acc.user_id}
              className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/90 px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2">
                <Shield
                  className={`h-3.5 w-3.5 ${
                    acc.role === 'owner' ? 'text-emerald-400' : 'text-cyan-400'
                  }`}
                />
                <span className="font-medium text-white">
                  {acc.full_name}
                  {acc.user_id === user?.id ? ' (Tú)' : ''}
                </span>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                  {acc.role === 'owner' ? 'Dueño' : 'Miembro'}
                </span>
              </div>

              {isOwner && acc.user_id !== user?.id && (
                <button
                  type="button"
                  onClick={() => handleRemoveAccount(acc)}
                  aria-label={`Desvincular a ${acc.full_name}`}
                  className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Dos columnas: Invitar vs Unirme */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Invitar a otra persona */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold text-white">
            <UserPlus className="h-4 w-4 text-emerald-400" />
            Invitar a mi pareja / familiar
          </div>
          <p className="mb-3 text-[11px] text-slate-400">
            Crea un código de un solo uso válido por 24 horas y compártelo.
          </p>

          <button
            type="button"
            disabled={generatingInvite}
            onClick={() => handleGenerateInvite()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {generatingInvite ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            Generar código de invitación
          </button>

          {invite && (
            <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-center">
              <p className="text-[10px] uppercase tracking-wider text-emerald-200/80">
                Código temporal (24h · 1 uso)
              </p>
              <p className="mt-1 font-mono text-xl font-bold tracking-widest text-white">
                {formatInviteCode(invite.code)}
              </p>
              <div className="mt-2.5 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyCode()}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-500"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Unirme a otro hogar con código */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold text-white">
            <Link2 className="h-4 w-4 text-cyan-400" />
            Unirme a un hogar con código
          </div>
          <p className="mb-3 text-[11px] text-slate-400">
            Si recibiste un código de invitación, ingrésalo aquí para sincronizar el hogar compartido.
          </p>

          <form onSubmit={handleJoin} className="space-y-2.5">
            <input
              type="text"
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Ej. 7K9P-2X4M"
              maxLength={12}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-center font-mono text-sm tracking-widest text-white uppercase placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={joining || joinCode.trim().length < 6}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              {joining ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              Vincularme al hogar
            </button>
          </form>
        </div>
      </div>

      {feedback && (
        <div
          className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </section>
  )
}
