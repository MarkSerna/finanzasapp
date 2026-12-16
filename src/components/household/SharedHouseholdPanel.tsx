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
import { confirmDialog, notifySuccess } from '../../utils/alerts'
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
    void loadHouseholdInfo()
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
      void loadHouseholdInfo()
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
    const text = `Hola! Te invito a unirte a nuestro hogar compartido en FinanzasApp (${household?.name ?? 'Nuestro Hogar'}). Crea tu cuenta con tu correo y contraseña, e ingresa este código (válido por 24h): ${formatted}`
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
    const ok = await confirmDialog({
      title: '¿Desvincular usuario?',
      text: `${target.full_name} perderá el acceso a este hogar compartido.`,
      confirmText: 'Sí, desvincular',
      icon: 'warning',
    })
    if (!ok) return
    const { error } = await removeHouseholdAccount(householdId, target.user_id)
    if (error) {
      setFeedback({ type: 'error', text: error })
    } else {
      notifySuccess('Usuario desvinculado', target.full_name)
      setFeedback({
        type: 'success',
        text: `${target.full_name} fue desvinculado.`,
      })
      void loadHouseholdInfo()
    }
  }

  if (!householdId) {
    return (
      <section
        className="rounded-2xl border p-5 text-xs"
        style={{
          borderColor: 'var(--color-amber-light)',
          backgroundColor: 'var(--color-amber-bg)',
          color: 'var(--color-amber-text)',
        }}
      >
        <p className="font-semibold">
          Falta ejecutar la migración de Hogar Compartido en Supabase
        </p>
        <p className="mt-1 opacity-90">
          Ejecuta el archivo{' '}
          <code className="rounded px-1 py-0.5 font-mono font-semibold">
            supabase/migration_shared_household.sql
          </code>{' '}
          en el SQL Editor de Supabase y recarga la app para activar múltiples usuarios e invitaciones por código.
        </p>
      </section>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <h2
          className="text-xl font-bold"
          style={{ color: 'var(--color-text-primary)' }}
        >
          Hogar Compartido (Varios Usuarios)
        </h2>
        <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
          Invita a tu pareja o familiar con su propia cuenta para compartir presupuesto, deudas, prima y gastos en tiempo real
        </p>
      </div>

      <section
        className="rounded-2xl border p-5"
        style={{
          borderColor: 'var(--color-border-primary)',
          backgroundColor: 'var(--color-bg-secondary)',
        }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Share2 className="h-5 w-5" style={{ color: 'var(--color-emerald)' }} />
            <h3
              className="text-base font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {household?.name ?? 'Mi Hogar'}
            </h3>
          </div>
          {loading && (
            <Loader2
              className="h-4 w-4 animate-spin"
              style={{ color: 'var(--color-emerald)' }}
            />
          )}
        </div>

        {/* Renombrar hogar (solo dueño) */}
        {isOwner && (
          <form onSubmit={handleRename} className="mb-4 flex flex-wrap gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Nombre del hogar (ej. Hogar Pámela y Marco)"
              className="min-w-52 flex-1 rounded-xl border px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={savingName}
              className="rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-primary)',
              }}
            >
              {savingName ? 'Guardando...' : 'Renombrar hogar'}
            </button>
          </form>
        )}

        {/* Cuentas vinculadas */}
        <div
          className="mb-5 rounded-xl border p-3.5"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-tertiary)',
          }}
        >
          <p
            className="mb-2.5 text-[11px] font-bold uppercase tracking-wide"
            style={{ color: 'var(--color-text-muted)' }}
          >
            Usuarios con acceso ({accounts.length})
          </p>
          <div className="space-y-2">
            {accounts.map((acc) => (
              <div
                key={acc.user_id}
                className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-secondary)',
                }}
              >
                <div className="flex items-center gap-2">
                  <Shield
                    className="h-3.5 w-3.5"
                    style={{
                      color:
                        acc.role === 'owner'
                          ? 'var(--color-emerald)'
                          : 'var(--color-cyan)',
                    }}
                  />
                  <span
                    className="font-semibold"
                    style={{ color: 'var(--color-text-primary)' }}
                  >
                    {acc.full_name}
                    {acc.user_id === user?.id ? ' (Tú)' : ''}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor:
                        acc.role === 'owner'
                          ? 'var(--color-emerald-bg)'
                          : 'var(--color-cyan-bg)',
                      color:
                        acc.role === 'owner'
                          ? 'var(--color-emerald-text)'
                          : 'var(--color-cyan-text)',
                    }}
                  >
                    {acc.role === 'owner' ? 'Administrador' : 'Miembro'}
                  </span>
                </div>

                {isOwner && acc.user_id !== user?.id && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAccount(acc)}
                    aria-label={`Desvincular a ${acc.full_name}`}
                    className="rounded-lg p-1 transition-colors"
                    style={{ color: 'var(--color-rose-text)' }}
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
          <div
            className="rounded-xl border p-4"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-tertiary)',
            }}
          >
            <div
              className="mb-1.5 flex items-center gap-2 text-xs font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              <UserPlus className="h-4 w-4" style={{ color: 'var(--color-emerald)' }} />
              Invitar a otra persona
            </div>
            <p
              className="mb-3 text-[11px]"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              Genera un código único de 8 caracteres válido por 24 horas (1 solo uso). La otra persona puede pegarlo al crear su cuenta o aquí mismo.
            </p>

            <button
              type="button"
              disabled={generatingInvite}
              onClick={() => void handleGenerateInvite()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {generatingInvite ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              Generar código de invitación
            </button>

            {invite && (
              <div
                className="mt-3 rounded-xl border p-3 text-center"
                style={{
                  borderColor: 'var(--color-emerald-light)',
                  backgroundColor: 'var(--color-emerald-bg)',
                }}
              >
                <p
                  className="text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--color-emerald-text)' }}
                >
                  Código temporal (24h · 1 uso)
                </p>
                <p
                  className="mt-1 font-mono text-xl font-bold tracking-widest"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  {formatInviteCode(invite.code)}
                </p>
                <div className="mt-2.5 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-secondary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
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
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    WhatsApp
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Unirme a otro hogar con código */}
          <div
            className="rounded-xl border p-4"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-tertiary)',
            }}
          >
            <div
              className="mb-1.5 flex items-center gap-2 text-xs font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              <Link2 className="h-4 w-4 text-cyan-500" />
              Unirme a un hogar con código
            </div>
            <p
              className="mb-3 text-[11px]"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              Si recibiste un código de invitación, ingrésalo aquí para sincronizar tu cuenta con el hogar compartido.
            </p>

            <form onSubmit={handleJoin} className="space-y-2.5">
              <input
                type="text"
                required
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Ej. 7K9P-2X4M"
                maxLength={12}
                className="w-full rounded-xl border px-3 py-2 text-center font-mono text-sm tracking-widest uppercase focus:border-cyan-500 focus:outline-none"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-secondary)',
                  color: 'var(--color-text-primary)',
                }}
              />
              <button
                type="submit"
                disabled={joining || joinCode.trim().length < 6}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50"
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
            className="mt-4 rounded-xl border px-3.5 py-2.5 text-xs"
            style={{
              borderColor:
                feedback.type === 'success'
                  ? 'var(--color-emerald-light)'
                  : 'var(--color-rose-light)',
              backgroundColor:
                feedback.type === 'success'
                  ? 'var(--color-emerald-bg)'
                  : 'var(--color-rose-bg)',
              color:
                feedback.type === 'success'
                  ? 'var(--color-emerald-text)'
                  : 'var(--color-rose-text)',
            }}
          >
            {feedback.text}
          </div>
        )}
      </section>
    </div>
  )
}
