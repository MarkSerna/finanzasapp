import { useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  Bell,
  BellOff,
  Bot,
  CloudOff,
  CreditCard,
  Download,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PieChart,
  RefreshCw,
  Settings,
  ShoppingCart,
  Sparkles,
  Sun,
  Tag,
  Users,
  Wallet,
  Wifi,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useSync } from '../../contexts/SyncContext'
import { useTheme } from '../../contexts/ThemeContext'
import { usePaymentReminders } from '../../hooks/usePaymentReminders'
import {
  checkForAppUpdate,
  isNativeAndroid,
  openApkUpdateUrl,
  type RemoteReleaseInfo,
} from '../../services/appUpdater'
import { confirmDialog } from '../../utils/alerts'
import { AiAdvisorView } from '../advisor/AiAdvisorView'
import { BudgetsView } from '../budgets/BudgetsView'
import { CategoriesAndHouseholdView } from '../categories/CategoriesAndHouseholdView'
import { DashboardView } from '../dashboard/DashboardView'
import { DebtsView } from '../debts/DebtsView'
import { GroceryCalculatorView } from '../grocery/GroceryCalculatorView'
import { SharedHouseholdPanel } from '../household/SharedHouseholdPanel'
import { PrimaAndScheduledView } from '../prima/PrimaAndScheduledView'
import { SettingsView } from '../settings/SettingsView'
import { TransactionsView } from '../transactions/TransactionsView'

type TabId =
  | 'dashboard'
  | 'transactions'
  | 'debts'
  | 'budgets'
  | 'grocery'
  | 'prima'
  | 'advisor'
  | 'household'
  | 'categories'
  | 'settings'

interface NavItem {
  id: TabId
  label: string
  shortLabel: string
  section: 'finanzas' | 'ia' | 'sistema'
  icon: typeof Wallet
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Inicio', section: 'finanzas', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transacciones', shortLabel: 'Movim.', section: 'finanzas', icon: ArrowLeftRight },
  { id: 'debts', label: 'Deudas', shortLabel: 'Deudas', section: 'finanzas', icon: CreditCard },
  { id: 'budgets', label: 'Presupuestos', shortLabel: 'Presup.', section: 'finanzas', icon: PieChart },
  { id: 'grocery', label: 'Calculadora Mercado', shortLabel: 'Mercado', section: 'finanzas', icon: ShoppingCart },
  { id: 'prima', label: 'Fijos y Prima', shortLabel: 'Fijos', section: 'finanzas', icon: Sparkles },
  { id: 'advisor', label: 'Asesor IA', shortLabel: 'IA', section: 'ia', icon: Bot },
  { id: 'household', label: 'Hogar Compartido', shortLabel: 'Hogar', section: 'sistema', icon: Users },
  { id: 'categories', label: 'Categorías y Titulares', shortLabel: 'Categ.', section: 'sistema', icon: Tag },
  { id: 'settings', label: 'Configuración', shortLabel: 'Config.', section: 'sistema', icon: Settings },
]

const SIDEBAR_SECTIONS: { id: NavItem['section']; title: string }[] = [
  { id: 'finanzas', title: 'Finanzas' },
  { id: 'ia', title: 'Inteligencia' },
  { id: 'sistema', title: 'Hogar y Sistema' },
]

const MOBILE_PRIMARY_TABS: TabId[] = [
  'dashboard',
  'transactions',
  'grocery',
  'debts',
]

const MOBILE_BOTTOM_ITEMS: NavItem[] = MOBILE_PRIMARY_TABS.map(
  (id) => NAV_ITEMS.find((item) => item.id === id)!,
)

const MOBILE_MORE_ITEMS: NavItem[] = NAV_ITEMS.filter(
  (item) => !MOBILE_PRIMARY_TABS.includes(item.id),
)

function getInitials(nameOrEmail: string): string {
  const clean = nameOrEmail.trim()
  if (!clean) return 'FA'
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  }
  return clean.slice(0, 2).toUpperCase()
}

export function AppShell() {
  const { user, profile, signOut } = useAuth()
  const { isOnline, isSyncing, pendingCount, lastError, triggerSync } = useSync()
  const { permission, scheduledCount, enableNotifications } = usePaymentReminders()
  const { theme, resolvedTheme, setTheme } = useTheme()
  
  // Persist active tab in localStorage
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('finanzas-active-tab') as TabId) || 'dashboard'
    }
    return 'dashboard'
  })
  const [collapsed, setCollapsed] = useState(false)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [availableUpdate, setAvailableUpdate] = useState<RemoteReleaseInfo | null>(null)

  const isMoreTabActive = MOBILE_MORE_ITEMS.some((item) => item.id === activeTab)

  const handleSelectTab = (tab: TabId) => {
    setActiveTab(tab)
    setMobileMoreOpen(false)
  }

  useEffect(() => {
    localStorage.setItem('finanzas-active-tab', activeTab)
  }, [activeTab])

  useEffect(() => {
    if (!isOnline || !isNativeAndroid()) return
    let cancelled = false
    void checkForAppUpdate().then(async (res) => {
      if (cancelled || res.status !== 'update_available' || !res.remote) return
      const remote = res.remote
      setAvailableUpdate(remote)

      const promptedKey = 'finanzas_prompted_update_code'
      const lastPrompted = Number(localStorage.getItem(promptedKey) || '0')
      if (lastPrompted < remote.versionCode) {
        localStorage.setItem(promptedKey, String(remote.versionCode))
        const wantsUpdate = await confirmDialog({
          title: `Nueva versión v${remote.versionName} disponible`,
          text: `${remote.notes}\n\n¿Deseas descargar e instalar la actualización ahora? Tus datos se conservarán intactos.`,
          confirmText: 'Descargar APK',
          cancelText: 'Más tarde',
          icon: 'info',
        })
        if (wantsUpdate) {
          openApkUpdateUrl(remote.apkUrl)
        }
      }
    })
    return () => {
      cancelled = true
    }
  }, [isOnline])

  const displayName = profile?.full_name || user?.email || 'Usuario'
  const activeNav = NAV_ITEMS.find((i) => i.id === activeTab)

  const cycleTheme = () => {
    if (theme === 'light') setTheme('dark')
    else if (theme === 'dark') setTheme('system')
    else setTheme('light')
  }

  return (
    <div
      className="flex h-dvh w-full overflow-hidden"
      style={{
        backgroundColor: 'var(--color-bg-primary)',
        color: 'var(--color-text-primary)',
      }}
    >
      {/* Sidebar Desktop Mejorado */}
      <aside
        className={`hidden h-full shrink-0 flex-col border-r transition-all duration-200 md:flex ${
          collapsed ? 'w-[76px]' : 'w-64'
        }`}
        style={{
          borderColor: 'var(--color-border-primary)',
          backgroundColor: 'var(--color-bg-secondary)',
        }}
      >
        {/* Header Marca + Botón Colapsar */}
        <div
          className="flex items-center justify-between gap-2 border-b px-4 py-4"
          style={{ borderColor: 'var(--color-border-primary)' }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border bg-emerald-500/15 text-emerald-500 shadow-xs"
              style={{ borderColor: 'var(--color-emerald-light)' }}
            >
              <Wallet className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <h1
                  className="truncate text-sm font-bold tracking-tight"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  FinanzasApp
                </h1>
                <p
                  className="truncate text-[10px] font-medium"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  Presupuestos &amp; Deudas
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            title={collapsed ? 'Expandir menú' : 'Contraer menú'}
            className="rounded-lg p-1.5 transition-colors hover:opacity-80"
            style={{ color: 'var(--color-text-muted)' }}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Navegación agrupada por secciones */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {SIDEBAR_SECTIONS.map((section) => {
            const items = NAV_ITEMS.filter((i) => i.section === section.id)
            return (
              <div key={section.id} className="space-y-1">
                {!collapsed && (
                  <p
                    className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    {section.title}
                  </p>
                )}

                {items.map((item) => {
                  const Icon = item.icon
                  const active = activeTab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => setActiveTab(item.id)}
                      className={`group relative flex w-full items-center rounded-xl py-2.5 text-left text-xs font-semibold transition-all ${
                        collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
                      }`}
                      style={{
                        color: active
                          ? 'var(--color-emerald-text)'
                          : 'var(--color-text-secondary)',
                        backgroundColor: active
                          ? 'var(--color-emerald-bg)'
                          : 'transparent',
                      }}
                    >
                      {active && (
                        <span
                          className="absolute top-2 bottom-2 left-0 w-1 rounded-r-full"
                          style={{ backgroundColor: 'var(--color-emerald)' }}
                        />
                      )}
                      <Icon
                        className="h-4 w-4 shrink-0 transition-transform group-hover:scale-105"
                        style={{
                          color: active
                            ? 'var(--color-emerald)'
                            : 'var(--color-text-tertiary)',
                        }}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </nav>

        {/* Tarjeta de perfil + Cerrar sesión */}
        <div
          className="border-t p-3"
          style={{ borderColor: 'var(--color-border-primary)' }}
        >
          {!collapsed && (
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="mb-2 flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-colors"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
              }}
            >
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                style={{
                  backgroundColor: 'var(--color-emerald-bg)',
                  color: 'var(--color-emerald-text)',
                }}
              >
                {getInitials(displayName)}
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-xs font-semibold"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  {displayName}
                </p>
                <p
                  className="truncate text-[10px]"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  Moneda: {profile?.currency ?? 'COP'}
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => void signOut()}
            title={collapsed ? 'Cerrar sesión' : undefined}
            className={`flex w-full items-center rounded-xl py-2 text-xs font-medium transition-colors ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            }`}
            style={{
              color: 'var(--color-rose-text)',
              backgroundColor: 'transparent',
            }}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>

      {/* Contenido principal */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Topbar estático */}
        <header
          className="z-30 flex w-full shrink-0 items-center justify-between gap-2 border-b px-3 py-3 backdrop-blur-md md:px-6"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2 md:hidden">
            <Wallet className="h-5 w-5 shrink-0 text-emerald-500" />
            <span
              className="truncate text-sm font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {activeTab === 'dashboard'
                ? 'FinanzasApp'
                : (activeNav?.label ?? 'FinanzasApp')}
            </span>
          </div>

          <div className="hidden items-center gap-2.5 md:flex">
            <span
              className="text-sm font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {activeNav?.label ?? 'FinanzasApp'}
            </span>
            <span
              className="rounded-lg border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-secondary)',
              }}
            >
              {profile?.currency ?? 'COP'}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Botón de recordatorios */}
            {permission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void enableNotifications()}
                title={
                  permission === 'granted'
                    ? `${scheduledCount} recordatorio(s) programados (1 día antes y día del vencimiento)`
                    : permission === 'denied'
                      ? 'Notificaciones bloqueadas en el dispositivo/navegador'
                      : 'Activar recordatorios de pagos y cuotas'
                }
                className="inline-flex items-center gap-1.5 rounded-xl border p-2 text-[11px] font-medium transition-colors sm:px-2.5 sm:py-1.5"
                style={{
                  borderColor:
                    permission === 'granted'
                      ? 'var(--color-emerald-light)'
                      : 'var(--color-border-primary)',
                  backgroundColor:
                    permission === 'granted'
                      ? 'var(--color-emerald-bg)'
                      : 'var(--color-bg-tertiary)',
                  color:
                    permission === 'granted'
                      ? 'var(--color-emerald-text)'
                      : 'var(--color-text-secondary)',
                }}
              >
                {permission === 'denied' ? (
                  <BellOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                ) : (
                  <Bell className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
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

            {/* Indicador Offline-First / Sync */}
            <button
              type="button"
              onClick={() => void triggerSync()}
              disabled={!isOnline || isSyncing}
              title={
                lastError
                  ? `Error sync: ${lastError}`
                  : 'Clic para sincronizar con Supabase'
              }
              className="inline-flex items-center gap-1.5 rounded-xl border p-2 text-[11px] font-medium transition-colors sm:px-2.5 sm:py-1.5"
              style={{
                borderColor: !isOnline
                  ? 'var(--color-amber-light)'
                  : lastError
                    ? 'var(--color-rose-light)'
                    : pendingCount > 0
                      ? 'var(--color-cyan-light)'
                      : 'var(--color-border-primary)',
                backgroundColor: !isOnline
                  ? 'var(--color-amber-bg)'
                  : lastError
                    ? 'var(--color-rose-bg)'
                    : pendingCount > 0
                      ? 'var(--color-cyan-bg)'
                      : 'var(--color-bg-tertiary)',
                color: !isOnline
                  ? 'var(--color-amber-text)'
                  : lastError
                    ? 'var(--color-rose-text)'
                    : pendingCount > 0
                      ? 'var(--color-cyan-text)'
                      : 'var(--color-text-secondary)',
              }}
            >
              {!isOnline ? (
                <>
                  <CloudOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  <span className="hidden sm:inline">
                    Offline{pendingCount > 0 ? ` (${pendingCount})` : ''}
                  </span>
                </>
              ) : isSyncing ? (
                <>
                  <RefreshCw
                    className="h-4 w-4 animate-spin sm:h-3.5 sm:w-3.5"
                    style={{ color: 'var(--color-emerald)' }}
                  />
                  <span className="hidden sm:inline">Sincronizando...</span>
                </>
              ) : (
                <>
                  <Wifi
                    className="h-4 w-4 sm:h-3.5 sm:w-3.5"
                    style={{ color: 'var(--color-emerald)' }}
                  />
                  {pendingCount > 0 && (
                    <span className="text-[10px] font-bold sm:hidden">
                      {pendingCount}
                    </span>
                  )}
                  <span className="hidden sm:inline">
                    {pendingCount > 0 ? `${pendingCount} pendientes` : 'Sincronizado'}
                  </span>
                </>
              )}
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={cycleTheme}
              title={
                theme === 'light'
                  ? 'Modo claro → Cambiar a oscuro'
                  : theme === 'dark'
                    ? 'Modo oscuro → Cambiar a automático'
                    : 'Automático → Cambiar a claro'
              }
              className="inline-flex items-center gap-1.5 rounded-xl border p-2 text-[11px] font-medium transition-colors sm:px-2.5 sm:py-1.5"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-secondary)',
              }}
            >
              {resolvedTheme === 'dark' ? (
                <Moon className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              ) : (
                <Sun className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              )}
              <span
                className="hidden text-[10px] md:inline"
                style={{ color: 'var(--color-text-muted)' }}
              >
                {theme === 'light' ? 'Claro' : theme === 'dark' ? 'Oscuro' : 'Auto'}
              </span>
            </button>
          </div>
        </header>

        {availableUpdate && (
          <div
            className="border-b px-4 py-2 text-xs md:px-6"
            style={{
              borderColor: 'var(--color-cyan-light)',
              backgroundColor: 'var(--color-cyan-bg)',
              color: 'var(--color-cyan-text)',
            }}
          >
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Nueva versión disponible (v{availableUpdate.versionName}):</strong>{' '}
                {availableUpdate.notes}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openApkUpdateUrl(availableUpdate.apkUrl)}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-cyan-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Actualizar APK
                </button>
                <button
                  type="button"
                  onClick={() => setAvailableUpdate(null)}
                  aria-label="Cerrar aviso"
                  className="rounded-lg p-1 opacity-75 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {lastError && (
          <div
            className="border-b px-4 py-2 text-xs md:px-6"
            style={{
              borderColor: 'var(--color-rose-light)',
              backgroundColor: 'var(--color-rose-bg)',
              color: 'var(--color-rose-text)',
            }}
          >
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Error de sincronización:</strong> {lastError}
              </span>
              <button
                type="button"
                onClick={() => void triggerSync()}
                className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                style={{
                  borderColor: 'var(--color-rose-light)',
                  backgroundColor: 'var(--color-bg-secondary)',
                  color: 'var(--color-rose-text)',
                }}
              >
                Reintentar
              </button>
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
          <main className="mx-auto w-full max-w-5xl px-4 py-5 md:px-6 md:pb-8">
            {activeTab === 'dashboard' && <DashboardView />}
            {activeTab === 'transactions' && <TransactionsView />}
            {activeTab === 'debts' && <DebtsView />}
            {activeTab === 'budgets' && <BudgetsView />}
            {activeTab === 'grocery' && <GroceryCalculatorView />}
            {activeTab === 'prima' && <PrimaAndScheduledView />}
            {activeTab === 'advisor' && <AiAdvisorView />}
            {activeTab === 'household' && <SharedHouseholdPanel />}
            {activeTab === 'categories' && <CategoriesAndHouseholdView />}
            {activeTab === 'settings' && <SettingsView />}
          </main>
        </div>

        {/* Bottom Navigation Bar Móvil (estático al fondo, 5 botones amplios) */}
        <nav
          className="z-40 grid w-full shrink-0 grid-cols-5 border-t px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          {MOBILE_BOTTOM_ITEMS.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id && !mobileMoreOpen
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className="flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-medium"
                style={{
                  color: active ? 'var(--color-emerald)' : 'var(--color-text-muted)',
                }}
              >
                <Icon className="h-5 w-5" />
                <span className="max-w-full truncate px-0.5">{item.shortLabel}</span>
              </button>
            )
          })}

          <button
            type="button"
            onClick={() => setMobileMoreOpen((prev) => !prev)}
            className="flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-medium"
            style={{
              color:
                mobileMoreOpen || isMoreTabActive
                  ? 'var(--color-emerald)'
                  : 'var(--color-text-muted)',
            }}
          >
            <LayoutGrid className="h-5 w-5" />
            <span className="max-w-full truncate px-0.5">Más</span>
          </button>
        </nav>
      </div>

      {/* Menú desplegable "Más" para móvil (Bottom Sheet) */}
      {mobileMoreOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-xs md:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl border-t px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--color-emerald-bg)',
                    color: 'var(--color-emerald-text)',
                  }}
                >
                  {getInitials(displayName)}
                </div>
                <div className="min-w-0">
                  <p
                    className="truncate text-sm font-bold"
                    style={{ color: 'var(--color-text-primary)' }}
                  >
                    {displayName}
                  </p>
                  <p
                    className="text-[11px]"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    Moneda: {profile?.currency ?? 'COP'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Cerrar menú"
                className="rounded-xl p-2"
                style={{ color: 'var(--color-text-muted)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {MOBILE_MORE_ITEMS.map((item) => {
                const Icon = item.icon
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className="flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-xs font-semibold transition-colors"
                    style={{
                      borderColor: active
                        ? 'var(--color-emerald)'
                        : 'var(--color-border-primary)',
                      backgroundColor: active
                        ? 'var(--color-emerald-bg)'
                        : 'var(--color-bg-tertiary)',
                      color: active
                        ? 'var(--color-emerald-text)'
                        : 'var(--color-text-primary)',
                    }}
                  >
                    <Icon
                      className="h-4 w-4 shrink-0"
                      style={{
                        color: active
                          ? 'var(--color-emerald)'
                          : 'var(--color-text-tertiary)',
                      }}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setMobileMoreOpen(false)
                void signOut()
              }}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold"
              style={{
                borderColor: 'var(--color-rose-light)',
                backgroundColor: 'var(--color-rose-bg)',
                color: 'var(--color-rose-text)',
              }}
            >
              <LogOut className="h-4 w-4" />
              Cerrar sesión
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
