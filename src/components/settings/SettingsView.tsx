import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Coffee,
  Copy,
  Database,
  Download,
  Loader2,
  Monitor,
  Moon,
  RefreshCw,
  Save,
  Send,
  Smartphone,
  Sun,
  Trash2,
  User,
} from 'lucide-react'
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../../config/appVersion'
import { useAuth } from '../../contexts/AuthContext'
import { useSync } from '../../contexts/SyncContext'
import { useTheme } from '../../contexts/ThemeContext'
import { usePaymentReminders } from '../../hooks/usePaymentReminders'
import { db } from '../../lib/db'
import {
  checkForAppUpdate,
  fetchLatestReleaseInfo,
  isNativeAndroid,
  openApkUpdateUrl,
  type RemoteReleaseInfo,
  type UpdateCheckResult,
} from '../../services/appUpdater'
import { clearLocalCacheForHousehold } from '../../services/syncEngine'
import type { CurrencyCode } from '../../types/database'
import { confirmDialog, notifyError, notifySuccess } from '../../utils/alerts'
import { CURRENCY_CONFIGS, formatCurrency } from '../../utils/currency'
import { exportTransactionsToJson } from '../../utils/exportData'

export function SettingsView() {
  const { user, profile, householdId, updateProfileSettings } = useAuth()
  const { isOnline, isSyncing, pendingCount, lastSyncedAt, triggerSync } = useSync()
  const { theme, setTheme } = useTheme()
  const {
    permission,
    scheduledCount,
    dailyReminder,
    enableNotifications,
    updateDailyReminder,
    triggerTestNotification,
  } = usePaymentReminders()

  const dailyTimeValue = `${String(dailyReminder.hour).padStart(2, '0')}:${String(
    dailyReminder.minute,
  ).padStart(2, '0')}`

  const handleToggleDailyReminder = async (enabled: boolean) => {
    await updateDailyReminder({ ...dailyReminder, enabled })
    notifySuccess(
      enabled ? 'Recordatorio diario activado' : 'Recordatorio diario desactivado',
      enabled
        ? `Te avisaremos todos los días a las ${dailyTimeValue} para registrar tus movimientos.`
        : 'Ya no recibirás el recordatorio diario.',
    )
  }

  const handleDailyTimeChange = async (timeStr: string) => {
    const [hStr, mStr] = timeStr.split(':')
    const hour = Number(hStr)
    const minute = Number(mStr)
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return
    await updateDailyReminder({ ...dailyReminder, hour, minute })
    notifySuccess(
      'Horario actualizado',
      `Recordatorio diario programado para las ${timeStr}.`,
    )
  }

  const handleTestNotification = async () => {
    const ok = await triggerTestNotification()
    if (ok) {
      notifySuccess(
        'Notificación enviada',
        'Deberías ver el aviso en tu dispositivo en unos segundos.',
      )
    } else {
      notifyError(
        'No se pudo enviar',
        'Verifica que los permisos de notificaciones estén activos en tu navegador o Android.',
      )
    }
  }

  const [fullName, setFullName] = useState(profile?.full_name ?? '')
  const [currency, setCurrency] = useState<CurrencyCode>(profile?.currency ?? 'COP')
  const [incomeGoal, setIncomeGoal] = useState(
    String(profile?.monthly_income_goal ?? 0),
  )
  const [antThreshold, setAntThreshold] = useState(
    String(profile?.ant_expense_threshold ?? 30000),
  )
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  const nativeAndroid = isNativeAndroid()
  const [clearingCache, setClearingCache] = useState(false)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null)
  const [latestRelease, setLatestRelease] = useState<RemoteReleaseInfo | null>(null)
  const [loadingRelease, setLoadingRelease] = useState(false)
  const [releaseError, setReleaseError] = useState<string | null>(null)

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true)
    const res = await checkForAppUpdate()
    setUpdateResult(res)
    setCheckingUpdate(false)
  }

  useEffect(() => {
    if (nativeAndroid || !isOnline) return
    let cancelled = false
    setLoadingRelease(true)
    setReleaseError(null)
    void fetchLatestReleaseInfo().then(({ release, error }) => {
      if (cancelled) return
      setLatestRelease(release)
      setReleaseError(error)
      setLoadingRelease(false)
    })
    return () => {
      cancelled = true
    }
  }, [nativeAndroid, isOnline])

  const handleCopyApkLink = async () => {
    if (!latestRelease?.apkUrl) return
    try {
      await navigator.clipboard.writeText(latestRelease.apkUrl)
      notifySuccess(
        'Enlace copiado',
        'Pégalo en tu celular o compártelo para descargar el APK.',
      )
    } catch {
      notifyError('No se pudo copiar', 'Copia el enlace manualmente desde el navegador.')
    }
  }

  useEffect(() => {
    if (!profile) return
    setFullName(profile.full_name ?? '')
    setCurrency(profile.currency ?? 'COP')
    setIncomeGoal(String(profile.monthly_income_goal ?? 0))
    setAntThreshold(String(profile.ant_expense_threshold ?? 30000))
  }, [profile])

  const transactions =
    useLiveQuery(
      () =>
        householdId
          ? db.transactions.where('household_id').equals(householdId).toArray()
          : [],
      [householdId],
      [],
    ) ?? []

  const categories =
    useLiveQuery(
      () =>
        householdId
          ? db.categories.where('household_id').equals(householdId).toArray()
          : [],
      [householdId],
      [],
    ) ?? []

  const members =
    useLiveQuery(
      () =>
        householdId
          ? db.household_members.where('household_id').equals(householdId).toArray()
          : [],
      [householdId],
      [],
    ) ?? []

  const debts =
    useLiveQuery(
      () =>
        householdId
          ? db.debts.where('household_id').equals(householdId).toArray()
          : [],
      [householdId],
      [],
    ) ?? []

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setStatusMsg(null)
    const { error } = await updateProfileSettings({
      fullName,
      currency,
      monthlyIncomeGoal: Number(incomeGoal || 0),
      antExpenseThreshold: Number(antThreshold || 0),
    })
    setSaving(false)
    if (error) {
      setStatusMsg({ type: 'error', text: error })
    } else {
      setStatusMsg({
        type: 'success',
        text: 'Configuración guardada y sincronizada en tu perfil.',
      })
    }
  }

  const handleResetLocalCache = async () => {
    if (!householdId) return
    const ok = await confirmDialog({
      title: '¿Limpiar caché local?',
      text: 'Se borrarán los datos en caché de este dispositivo y se volverán a descargar desde Supabase.',
      confirmText: 'Sí, limpiar y sincronizar',
      icon: 'info',
    })
    if (!ok) return
    setClearingCache(true)
    try {
      await clearLocalCacheForHousehold(householdId)
      await triggerSync()
      notifySuccess('Caché regenerada', 'Datos sincronizados desde Supabase.')
      setStatusMsg({
        type: 'success',
        text: 'Caché local regenerada y sincronizada con Supabase.',
      })
    } finally {
      setClearingCache(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2
          className="text-xl font-bold"
          style={{ color: 'var(--color-text-primary)' }}
        >
          Configuración
        </h2>
        <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
          Perfil personal, moneda, gastos hormiga, apariencia, alertas y sincronización
        </p>
      </div>

      {/* 1. PERFIL Y PREFERENCIAS FINANCIERAS */}
      <section
        className="rounded-2xl border p-5"
        style={{
          borderColor: 'var(--color-border-primary)',
          backgroundColor: 'var(--color-bg-secondary)',
        }}
      >
        <div className="mb-4 flex items-center gap-2">
          <User className="h-5 w-5" style={{ color: 'var(--color-emerald)' }} />
          <h3
            className="text-sm font-bold"
            style={{ color: 'var(--color-text-primary)' }}
          >
            Perfil y Preferencias Financieras
          </h3>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                className="mb-1.5 block text-xs font-medium"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Nombre completo
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Tu nombre"
                className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </div>

            <div>
              <label
                className="mb-1.5 block text-xs font-medium"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Correo electrónico
              </label>
              <input
                type="email"
                disabled
                value={user?.email ?? ''}
                className="w-full cursor-not-allowed rounded-xl border px-3 py-2 text-sm opacity-70"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-tertiary)',
                }}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label
                className="mb-1.5 block text-xs font-medium"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Moneda principal
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-primary)',
                }}
              >
                {Object.values(CURRENCY_CONFIGS).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                className="mb-1.5 block text-xs font-medium"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Meta de ingresos / mes
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={incomeGoal}
                onChange={(e) => setIncomeGoal(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-primary)',
                }}
              />
            </div>

            <div>
              <label
                className="mb-1.5 flex items-center gap-1 text-xs font-medium"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                <Coffee className="h-3.5 w-3.5 text-amber-500" />
                Umbral Gasto Hormiga
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={antThreshold}
                onChange={(e) => setAntThreshold(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-primary)',
                }}
              />
              <p
                className="mt-1 text-[10px]"
                style={{ color: 'var(--color-text-muted)' }}
              >
                Gastos no esenciales ≤{' '}
                {formatCurrency(Number(antThreshold || 0), currency)} se detectan automáticamente
              </p>
            </div>
          </div>

          {statusMsg && (
            <div
              className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
              style={{
                borderColor:
                  statusMsg.type === 'success'
                    ? 'var(--color-emerald-light)'
                    : 'var(--color-rose-light)',
                backgroundColor:
                  statusMsg.type === 'success'
                    ? 'var(--color-emerald-bg)'
                    : 'var(--color-rose-bg)',
                color:
                  statusMsg.type === 'success'
                    ? 'var(--color-emerald-text)'
                    : 'var(--color-rose-text)',
              }}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Guardar cambios
            </button>
          </div>
        </form>
      </section>

      {/* 2. APARIENCIA Y NOTIFICACIONES */}
      <div className="grid gap-4 md:grid-cols-2">
        <section
          className="rounded-2xl border p-5"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          <h3
            className="mb-1 text-sm font-bold"
            style={{ color: 'var(--color-text-primary)' }}
          >
            Apariencia
          </h3>
          <p
            className="mb-4 text-xs"
            style={{ color: 'var(--color-text-tertiary)' }}
          >
            Elige cómo prefieres visualizar FinanzasApp
          </p>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'light', label: 'Claro', icon: Sun },
                { id: 'dark', label: 'Oscuro', icon: Moon },
                { id: 'system', label: 'Sistema', icon: Monitor },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon
              const active = theme === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  className="flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-semibold transition-colors"
                  style={{
                    borderColor: active
                      ? 'var(--color-emerald)'
                      : 'var(--color-border-primary)',
                    backgroundColor: active
                      ? 'var(--color-emerald-bg)'
                      : 'var(--color-bg-tertiary)',
                    color: active
                      ? 'var(--color-emerald-text)'
                      : 'var(--color-text-secondary)',
                  }}
                >
                  <Icon className="h-4 w-4" />
                  <span>{opt.label}</span>
                </button>
              )
            })}
          </div>
        </section>

        <section
          className="rounded-2xl border p-5"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          <div className="mb-1 flex items-center gap-2">
            {permission === 'denied' ? (
              <BellOff className="h-4 w-4 text-rose-400" />
            ) : (
              <Bell
                className="h-4 w-4"
                style={{ color: 'var(--color-emerald)' }}
              />
            )}
            <h3
              className="text-sm font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              Notificaciones y Recordatorios
            </h3>
          </div>
          <p
            className="mb-3 text-xs"
            style={{ color: 'var(--color-text-tertiary)' }}
          >
            Recibe un recordatorio diario para anotar tus gastos y avisos 1 día antes y el mismo día del vencimiento de tus pagos y cuotas.
          </p>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              Estado:{' '}
              <strong>
                {permission === 'granted'
                  ? `Activas (${scheduledCount} programadas)`
                  : permission === 'denied'
                    ? 'Bloqueadas por el navegador/sistema'
                    : permission === 'unsupported'
                      ? 'No soportado'
                      : 'Pendiente de activar'}
              </strong>
            </span>

            {permission !== 'unsupported' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void enableNotifications()}
                  className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  {permission === 'granted' ? 'Reprogramar' : 'Activar alertas'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestNotification()}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-primary)',
                  }}
                >
                  <Send className="h-3.5 w-3.5" />
                  Probar
                </button>
              </div>
            )}
          </div>

          {permission !== 'unsupported' && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
              }}
            >
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={dailyReminder.enabled}
                  onChange={(e) => void handleToggleDailyReminder(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-500"
                />
                <div>
                  <p
                    className="text-xs font-semibold"
                    style={{ color: 'var(--color-text-primary)' }}
                  >
                    Recordatorio diario de movimientos
                  </p>
                  <p
                    className="text-[11px]"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    ¿Ya registraste tus gastos de hoy?
                  </p>
                </div>
              </label>

              <div className="flex items-center gap-1.5">
                <Clock
                  className="h-3.5 w-3.5"
                  style={{ color: 'var(--color-text-muted)' }}
                />
                <input
                  type="time"
                  value={dailyTimeValue}
                  disabled={!dailyReminder.enabled}
                  onChange={(e) => void handleDailyTimeChange(e.target.value)}
                  className="rounded-lg border px-2 py-1 text-xs font-semibold focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-secondary)',
                    color: 'var(--color-text-primary)',
                  }}
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 3. DATOS Y SINCRONIZACIÓN OFFLINE-FIRST */}
      <section
        className="rounded-2xl border p-5"
        style={{
          borderColor: 'var(--color-border-primary)',
          backgroundColor: 'var(--color-bg-secondary)',
        }}
      >
        <div className="mb-3 flex items-center gap-2">
          <Database className="h-5 w-5 text-cyan-500" />
          <h3
            className="text-sm font-bold"
            style={{ color: 'var(--color-text-primary)' }}
          >
            Datos y Sincronización Offline-First
          </h3>
        </div>

        <div
          className="mb-4 grid grid-cols-3 gap-3 rounded-xl border p-3 text-xs"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-tertiary)',
          }}
        >
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Estado red</span>
            <p
              className="mt-0.5 font-semibold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {isOnline ? 'En línea' : 'Sin conexión'}
            </p>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>En cola local</span>
            <p
              className="mt-0.5 font-semibold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {pendingCount} pendiente(s)
            </p>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Último sync</span>
            <p
              className="mt-0.5 truncate font-semibold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {lastSyncedAt
                ? new Date(lastSyncedAt).toLocaleTimeString('es-CO', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Pendiente'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!isOnline || isSyncing}
            onClick={() => void triggerSync()}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-tertiary)',
              color: 'var(--color-text-primary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            Sincronizar ahora
          </button>

          <button
            type="button"
            onClick={() =>
              exportTransactionsToJson({
                transactions,
                categories,
                members,
                debts,
                filenamePrefix: 'respaldo-finanzas',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-tertiary)',
              color: 'var(--color-text-primary)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
            Exportar respaldo JSON
          </button>

          <button
            type="button"
            disabled={clearingCache || !isOnline}
            onClick={() => void handleResetLocalCache()}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50"
            style={{
              borderColor: 'var(--color-rose-light)',
              backgroundColor: 'var(--color-rose-bg)',
              color: 'var(--color-rose-text)',
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearingCache ? 'Limpiando...' : 'Limpiar caché local'}
          </button>
        </div>
      </section>

      {/* 4. APP MÓVIL ANDROID: DESCARGA EN WEB vs. ACTUALIZADOR EN APK NATIVA */}
      <section
        className="rounded-2xl border p-5"
        style={{
          borderColor: 'var(--color-border-primary)',
          backgroundColor: 'var(--color-bg-secondary)',
        }}
      >
        {nativeAndroid ? (
          <>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-5 w-5" style={{ color: 'var(--color-emerald)' }} />
                <h3
                  className="text-sm font-bold"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  Actualizaciones de la App (Android APK)
                </h3>
              </div>
              <span
                className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                Versión instalada: v{APP_VERSION_NAME} (build {APP_VERSION_CODE})
              </span>
            </div>

            <p
              className="mb-4 text-xs"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              La APK comprueba automáticamente al abrir si hay una nueva versión publicada para descargarla e instalarla sin perder tus datos.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={checkingUpdate || !isOnline}
                onClick={() => void handleCheckUpdate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
              >
                {checkingUpdate ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Buscar actualizaciones
              </button>

              {updateResult?.status === 'update_available' && updateResult.remote && (
                <button
                  type="button"
                  onClick={() => openApkUpdateUrl(updateResult.remote!.apkUrl)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400"
                >
                  <Download className="h-4 w-4" />
                  Descargar v{updateResult.remote.versionName} (.apk)
                </button>
              )}
            </div>

            {updateResult && (
              <div
                className="mt-3 rounded-xl border px-3.5 py-2.5 text-xs"
                style={{
                  borderColor:
                    updateResult.status === 'update_available'
                      ? 'var(--color-cyan-light)'
                      : updateResult.status === 'error'
                        ? 'var(--color-rose-light)'
                        : 'var(--color-emerald-light)',
                  backgroundColor:
                    updateResult.status === 'update_available'
                      ? 'var(--color-cyan-bg)'
                      : updateResult.status === 'error'
                        ? 'var(--color-rose-bg)'
                        : 'var(--color-emerald-bg)',
                  color:
                    updateResult.status === 'update_available'
                      ? 'var(--color-cyan-text)'
                      : updateResult.status === 'error'
                        ? 'var(--color-rose-text)'
                        : 'var(--color-emerald-text)',
                }}
              >
                {updateResult.status === 'update_available' && updateResult.remote ? (
                  <div>
                    <p className="font-semibold">
                      ¡Nueva versión disponible: v{updateResult.remote.versionName} (build{' '}
                      {updateResult.remote.versionCode})!
                    </p>
                    {updateResult.remote.notes && (
                      <p className="mt-1 opacity-90">{updateResult.remote.notes}</p>
                    )}
                  </div>
                ) : updateResult.status === 'up_to_date' ? (
                  <span>Tu app está actualizada en la última versión disponible.</span>
                ) : updateResult.status === 'not_configured' ? (
                  <span>No se encontró la URL de actualizaciones.</span>
                ) : (
                  <span>No se pudo comprobar actualizaciones: {updateResult.error}</span>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-5 w-5" style={{ color: 'var(--color-emerald)' }} />
                <h3
                  className="text-sm font-bold"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  App Móvil para Android (APK)
                </h3>
              </div>
              <span
                className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                {loadingRelease
                  ? 'Consultando última versión...'
                  : latestRelease
                    ? `Última versión: v${latestRelease.versionName}`
                    : `Versión web: v${APP_VERSION_NAME}`}
              </span>
            </div>

            <p
              className="mb-3 text-xs"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              Descarga la versión más reciente de FinanzasApp para tu celular Android. Si ya la tienes instalada, puedes instalarla encima sin perder tus datos ni tu sesión.
            </p>

            {latestRelease?.notes && (
              <div
                className="mb-3.5 rounded-xl border px-3.5 py-2.5 text-xs"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                  Novedades v{latestRelease.versionName}:
                </p>
                <p className="mt-0.5">{latestRelease.notes}</p>
              </div>
            )}

            {!isOnline ? (
              <p className="text-xs" style={{ color: 'var(--color-amber-text)' }}>
                Conéctate a internet para consultar y descargar la última APK de Android.
              </p>
            ) : releaseError ? (
              <p className="text-xs" style={{ color: 'var(--color-rose-text)' }}>
                No se pudo obtener el enlace del APK: {releaseError}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingRelease || !latestRelease?.apkUrl}
                  onClick={() =>
                    latestRelease && openApkUpdateUrl(latestRelease.apkUrl)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                >
                  {loadingRelease ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {latestRelease
                    ? `Descargar última APK (v${latestRelease.versionName})`
                    : 'Descargar última APK'}
                </button>

                {latestRelease?.apkUrl && (
                  <button
                    type="button"
                    onClick={() => void handleCopyApkLink()}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copiar enlace
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
