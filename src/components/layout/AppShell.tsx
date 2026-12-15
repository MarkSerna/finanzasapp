import { useState } from 'react'
import {
  ArrowLeftRight,
  Bell,
  BellOff,
  Bot,
  CloudOff,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Moon,
  PieChart,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  Tag,
  Wallet,
  Wifi,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useSync } from '../../contexts/SyncContext'
import { usePaymentReminders } from '../../hooks/usePaymentReminders'
import { useTheme } from '../../contexts/ThemeContext'
import { AiAdvisorView } from '../advisor/AiAdvisorView'
import { BudgetsView } from '../budgets/BudgetsView'
import { CategoriesAndHouseholdView } from '../categories/CategoriesAndHouseholdView'
import { DashboardView } from '../dashboard/DashboardView'
import { DebtsView } from '../debts/DebtsView'
import { PrimaAndScheduledView } from '../prima/PrimaAndScheduledView'
import { TransactionsView } from '../transactions/TransactionsView'

type TabId =
  | 'dashboard'
  | 'transactions'
  | 'debts'
  | 'budgets'
  | 'prima'
  | 'advisor'
  | 'categories'

const NAV_ITEMS: { id: TabId; label: string; shortLabel: string; icon: typeof Wallet }[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Inicio', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transacciones', shortLabel: 'Movim.', icon: ArrowLeftRight },
  { id: 'debts', label: 'Deudas', shortLabel: 'Deudas', icon: CreditCard },
  { id: 'budgets', label: 'Presupuestos', shortLabel: 'Presup.', icon: PieChart },
  { id: 'prima', label: 'Prima y Pendientes', shortLabel: 'Prima', icon: Sparkles },
  { id: 'advisor', label: 'Asesor IA', shortLabel: 'IA', icon: Bot },
  { id: 'categories', label: 'Categorías y Hogar', shortLabel: 'Ajustes', icon: Tag },
]

const MOBILE_BOTTOM_ITEMS = NAV_ITEMS.filter((item) => item.id !== 'categories')

export function AppShell() {
  const { user, profile, signOut } = useAuth()
  const { isOnline, isSyncing, pendingCount, lastError, triggerSync } = useSync()
  const { permission, scheduledCount, enableNotifications } = usePaymentReminders()
  const { theme, resolvedTheme, setTheme } = useTheme()
  const [activeTab, setActiveTab] = useState<TabId>('dashboard')

  return (
    <div className="flex min-h-screen text-slate-100" style={{ backgroundColor: 'var(--color-bg-primary)' }}>
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col border-r md:flex" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
        <div className="flex items-center gap-3 border-b px-5 py-4" style={{ borderColor: 'var(--color-border-primary)' }}>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border bg-emerald-500/10 text-emerald-400" style={{ borderColor: 'var(--color-emerald)' }}>
            <Wallet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>FinanzasApp</h1>
            <p className="truncate text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
              {profile?.full_name || user?.email}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-colors"
                style={{
                  color: active ? 'var(--color-emerald-text)' : 'var(--color-text-tertiary)',
                  backgroundColor: active ? 'var(--color-emerald-bg)' : 'transparent',
                }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="border-t p-3" style={{ borderColor: 'var(--color-border-primary)' }}>
          <button
            type="button"
            onClick={() => signOut()}
            className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors hover:bg-slate-800 hover:text-white"
            style={{ color: 'var(--color-text-tertiary)' }}
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Contenido principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b px-4 py-3 backdrop-blur-md md:px-6"
          style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
          <div className="flex items-center gap-2 md:hidden">
            <Wallet className="h-5 w-5 text-emerald-400" />
            <span className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>FinanzasApp</span>
          </div>

          <div className="hidden text-xs md:block" style={{ color: 'var(--color-text-tertiary)' }}>
            Moneda activa:{' '}
            <span className="font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
              {profile?.currency ?? 'COP'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Botón de recordatorios (Android LocalNotifications / Web Notification API) */}
            {permission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => enableNotifications()}
                title={
                  permission === 'granted'
                    ? `${scheduledCount} recordatorio(s) programados (1 día antes y día del vencimiento)`
                    : permission === 'denied'
                      ? 'Notificaciones bloqueadas en el dispositivo/navegador'
                      : 'Activar recordatorios de pagos y cuotas'
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  permission === 'granted'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : permission === 'denied'
                      ? 'border-slate-800 bg-slate-900 text-slate-500'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-emerald-500/40 hover:text-white'
                }`}
              >
                {permission === 'denied' ? (
                  <BellOff className="h-3.5 w-3.5" />
                ) : (
                  <Bell className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {permission === 'granted'
                    ? `Alertas (${scheduledCount})`
                    : permission === 'denied'
                      ? 'Bloqueadas'
                      : 'Activar alertas'}
                </span>
              </button>
            )}

            {/* Theme Toggle (Mobile) */}
            <button
              type="button"
              onClick={() => {
                if (theme === 'light') setTheme('dark')
                else if (theme === 'dark') setTheme('system')
                else setTheme('light')
              }}
              title={
                theme === 'light'
                  ? 'Modo claro → Cambiar a oscuro'
                  : theme === 'dark'
                    ? 'Modo oscuro → Cambiar a automático'
                    : 'Automático → Cambiar a claro'
              }
              className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors md:hidden"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-tertiary)',
              }}
            >
              {resolvedTheme === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>

            {/* Indicador Offline-First / Sync */}
            <button
              type="button"
              onClick={() => triggerSync()}
              disabled={!isOnline || isSyncing}
              title={
                lastError
                  ? `Error sync: ${lastError}`
                  : 'Clic para sincronizar con Supabase'
              }
              className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors"
              style={{
                borderColor: !isOnline ? 'var(--color-amber-light)' :
                  lastError ? 'var(--color-rose-light)' :
                    pendingCount > 0 ? 'var(--color-cyan-light)' : 'var(--color-border-primary)',
                backgroundColor: !isOnline ? 'var(--color-amber-bg)' :
                  lastError ? 'var(--color-rose-bg)' :
                    pendingCount > 0 ? 'var(--color-cyan-bg)' : 'var(--color-bg-tertiary)',
                color: !isOnline ? 'var(--color-amber-text)' :
                  lastError ? 'var(--color-rose-text)' :
                    pendingCount > 0 ? 'var(--color-cyan-text)' : 'var(--color-text-tertiary)',
              }}
            >
              {!isOnline ? (
                <>
                  <CloudOff className="h-3.5 w-3.5" />
                  <span>Offline{pendingCount > 0 ? ` (${pendingCount})` : ''}</span>
                </>
              ) : isSyncing ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--color-emerald)' }} />
                  <span>Sincronizando...</span>
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5" style={{ color: 'var(--color-emerald)' }} />
                  <span>
                    {pendingCount > 0 ? `${pendingCount} pendientes` : 'Sincronizado'}
                  </span>
                </>
              )}
            </button>

            {/* Theme Toggle (Desktop) */}
            <button
              type="button"
              onClick={() => {
                if (theme === 'light') setTheme('dark')
                else if (theme === 'dark') setTheme('system')
                else setTheme('light')
              }}
              title={
                theme === 'light'
                  ? 'Modo claro → Cambiar a oscuro'
                  : theme === 'dark'
                    ? 'Modo oscuro → Cambiar a automático'
                    : 'Automático → Cambiar a claro'
              }
              className="hidden md:inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-tertiary)',
              }}
            >
              {resolvedTheme === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              <span className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                {theme === 'light' ? 'Claro' : theme === 'dark' ? 'Oscuro' : 'Auto'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('categories')}
              aria-label="Categorías y ajustes"
              className="rounded-xl border p-2 md:hidden"
              style={{
                borderColor: activeTab === 'categories' ? 'var(--color-emerald-light)' : 'var(--color-border-primary)',
                backgroundColor: activeTab === 'categories' ? 'var(--color-emerald-bg)' : 'var(--color-bg-tertiary)',
                color: activeTab === 'categories' ? 'var(--color-emerald-text)' : 'var(--color-text-tertiary)',
              }}
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => signOut()}
              aria-label="Cerrar sesión"
              className="rounded-xl border p-2 md:hidden"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-tertiary)',
              }}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {lastError && (
          <div className="border-b px-4 py-2 text-xs md:px-6" style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}>
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Error de sincronización:</strong> {lastError}
              </span>
              <button
                type="button"
                onClick={() => triggerSync()}
                className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold hover:bg-rose-500/30"
                style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}
              >
                Reintentar
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-24 md:px-6 md:pb-8">
          {activeTab === 'dashboard' && <DashboardView />}
          {activeTab === 'transactions' && <TransactionsView />}
          {activeTab === 'debts' && <DebtsView />}
          {activeTab === 'budgets' && <BudgetsView />}
          {activeTab === 'prima' && <PrimaAndScheduledView />}
          {activeTab === 'advisor' && <AiAdvisorView />}
          {activeTab === 'categories' && <CategoriesAndHouseholdView />}
        </main>
      </div>

      {/* Bottom Navigation Bar Móvil */}
      <nav className="fixed right-0 bottom-0 left-0 z-40 grid grid-cols-6 border-t px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
        style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
        {MOBILE_BOTTOM_ITEMS.map((item) => {
          const Icon = item.icon
          const active = activeTab === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className="flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-medium"
              style={{ color: active ? 'var(--color-emerald)' : 'var(--color-text-muted)' }}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
