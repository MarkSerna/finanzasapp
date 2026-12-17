import { useMemo, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Bell,
  BellOff,
  CalendarClock,
  Check,
  Pencil,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { db } from '../../lib/db'
import {
  deleteScheduledPayment,
  markScheduledPaymentAsPaid,
  saveScheduledPayment,
  saveTransaction,
} from '../../services/financeService'
import type {
  CurrencyCode,
  FundType,
  RecurrenceType,
  ScheduledPayment,
} from '../../types/database'
import { alertDialog, confirmDialog, notifySuccess } from '../../utils/alerts'
import { validateSufficientBalance } from '../../utils/balanceGuard'
import { formatCurrency } from '../../utils/currency'
import {
  formatShortDate,
  getCurrentPrimaPeriod,
  getTodayIso,
} from '../../utils/dates'

type ViewSection = 'recurring' | 'prima'
type ScheduleFilter = 'all' | 'recurring' | 'once' | 'overdue'

const RECURRENCE_LABELS: Record<RecurrenceType, string> = {
  once: 'Único',
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
  yearly: 'Anual',
}

function monthlyEquivalent(amount: number, recurrence: RecurrenceType): number {
  if (amount <= 0) return 0
  if (recurrence === 'weekly') return amount * 4.33
  if (recurrence === 'biweekly') return amount * 2
  if (recurrence === 'monthly') return amount
  if (recurrence === 'yearly') return amount / 12
  return 0
}

function getDueBadge(dueDate: string, todayIso: string): {
  label: string
  tone: 'rose' | 'amber' | 'cyan' | 'neutral'
} {
  if (dueDate < todayIso) {
    return { label: 'Vencido', tone: 'rose' }
  }
  if (dueDate === todayIso) {
    return { label: 'Vence hoy', tone: 'amber' }
  }
  const [y, m, d] = todayIso.split('-').map(Number)
  const tomorrow = new Date(y, m - 1, d + 1)
  const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
  if (dueDate === tomorrowIso) {
    return { label: 'Vence mañana', tone: 'cyan' }
  }
  return { label: formatShortDate(dueDate), tone: 'neutral' }
}

export function PrimaAndScheduledView() {
  const { user, profile, householdId } = useAuth()
  const currency: CurrencyCode = profile?.currency ?? 'COP'
  const todayIso = getTodayIso()
  const currentMonthPrefix = todayIso.slice(0, 7)

  const [section, setSection] = useState<ViewSection>('recurring')
  const [filter, setFilter] = useState<ScheduleFilter>('all')
  const [primaPeriod, setPrimaPeriod] = useState(getCurrentPrimaPeriod())

  const allTransactions =
    useLiveQuery(
      () =>
        householdId
          ? db.transactions
              .where('household_id')
              .equals(householdId)
              .reverse()
              .sortBy('transaction_date')
          : [],
      [householdId],
      [],
    ) ?? []

  const transactions = useMemo(
    () => allTransactions.filter((t) => t.fund_type === 'prima'),
    [allTransactions],
  )

  const scheduled =
    useLiveQuery(
      () =>
        householdId
          ? db.scheduled_payments
              .where('household_id')
              .equals(householdId)
              .sortBy('due_date')
          : [],
      [householdId],
      [],
    ) ?? []

  const members =
    useLiveQuery(
      () =>
        householdId
          ? db.household_members
              .where('household_id')
              .equals(householdId)
              .sortBy('name')
          : [],
      [householdId],
      [],
    ) ?? []

  const categories =
    useLiveQuery(
      () =>
        householdId
          ? db.categories.where('household_id').equals(householdId).sortBy('name')
          : [],
      [householdId],
      [],
    ) ?? []

  const debts =
    useLiveQuery(
      () =>
        householdId
          ? db.debts
              .where('household_id')
              .equals(householdId)
              .filter((d) => d.status !== 'paid')
              .sortBy('name')
          : [],
      [householdId],
      [],
    ) ?? []

  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  )
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )

  // Resumen de Prima del periodo seleccionado
  const primaPeriodTxs = useMemo(
    () =>
      transactions.filter(
        (t) => !t.prima_period || t.prima_period === primaPeriod,
      ),
    [transactions, primaPeriod],
  )

  const primaSummary = useMemo(() => {
    let received = 0
    let spent = 0
    for (const tx of primaPeriodTxs) {
      if (tx.type === 'income') received += tx.amount
      else spent += tx.amount
    }
    const remaining = Math.max(0, received - spent)
    const pct = received > 0 ? (spent / received) * 100 : 0
    return { received, spent, remaining, pct }
  }, [primaPeriodTxs])

  // Pagos pendientes y métricas de compromisos fijos
  const pendingScheduled = useMemo(
    () =>
      scheduled.filter(
        (s) => s.status !== 'paid' && s.status !== 'cancelled',
      ),
    [scheduled],
  )

  const scheduleStats = useMemo(() => {
    let monthlyFixedTotal = 0
    let dueThisMonthTotal = 0
    let overdueCount = 0

    for (const item of pendingScheduled) {
      if (item.recurrence !== 'once') {
        monthlyFixedTotal += monthlyEquivalent(item.amount, item.recurrence)
      }
      if (
        item.due_date <= `${currentMonthPrefix}-31` ||
        item.due_date < todayIso
      ) {
        dueThisMonthTotal += item.amount
      }
      if (item.due_date < todayIso) {
        overdueCount += 1
      }
    }

    return {
      monthlyFixedTotal: Math.round(monthlyFixedTotal),
      dueThisMonthTotal: Math.round(dueThisMonthTotal),
      overdueCount,
      nextDue: pendingScheduled[0] ?? null,
    }
  }, [pendingScheduled, currentMonthPrefix, todayIso])

  const filteredScheduled = useMemo(() => {
    return pendingScheduled.filter((item) => {
      if (filter === 'recurring') return item.recurrence !== 'once'
      if (filter === 'once') return item.recurrence === 'once'
      if (filter === 'overdue') return item.due_date < todayIso
      return true
    })
  }, [pendingScheduled, filter, todayIso])

  // Modal movimiento de prima
  const [primaModal, setPrimaModal] = useState<'income' | 'expense' | null>(null)
  const [primaAmount, setPrimaAmount] = useState('')
  const [primaDesc, setPrimaDesc] = useState('')
  const [primaMember, setPrimaMember] = useState('')

  // Modal crear / editar pago recurrente o pendiente
  const [schedModalOpen, setSchedModalOpen] = useState(false)
  const [editingSchedId, setEditingSchedId] = useState<string | undefined>()
  const [schedTitle, setSchedTitle] = useState('')
  const [schedAmount, setSchedAmount] = useState('')
  const [schedDate, setSchedDate] = useState(todayIso)
  const [schedRecurrence, setSchedRecurrence] = useState<RecurrenceType>('monthly')
  const [schedFund, setSchedFund] = useState<FundType>('salary')
  const [schedMember, setSchedMember] = useState('')
  const [schedCategory, setSchedCategory] = useState('')
  const [schedDebt, setSchedDebt] = useState('')
  const [schedReminder, setSchedReminder] = useState(true)

  // Modal confirmar pago programado
  const [payingItem, setPayingItem] = useState<ScheduledPayment | null>(null)
  const [payingAmount, setPayingAmount] = useState('')

  const openCreateScheduled = () => {
    setEditingSchedId(undefined)
    setSchedTitle('')
    setSchedAmount('')
    setSchedDate(todayIso)
    setSchedRecurrence('monthly')
    setSchedFund('salary')
    setSchedMember('')
    setSchedCategory('')
    setSchedDebt('')
    setSchedReminder(true)
    setSchedModalOpen(true)
  }

  const openEditScheduled = (item: ScheduledPayment) => {
    setEditingSchedId(item.id)
    setSchedTitle(item.title)
    setSchedAmount(item.amount > 0 ? String(item.amount) : '')
    setSchedDate(item.due_date)
    setSchedRecurrence(item.recurrence)
    setSchedFund(item.fund_type)
    setSchedMember(item.member_id ?? '')
    setSchedCategory(item.category_id ?? '')
    setSchedDebt(item.debt_id ?? '')
    setSchedReminder(item.reminder_enabled)
    setSchedModalOpen(true)
  }

  const handleSavePrima = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !primaModal) return
    const parsed = Number(primaAmount)
    if (!Number.isFinite(parsed) || parsed <= 0) return

    if (primaModal === 'expense') {
      const balanceCheck = validateSufficientBalance({
        transactions,
        fundType: 'prima',
        transactionDate: getTodayIso(),
        primaPeriod,
        amount: parsed,
        currency,
        actionLabel: 'gasto con prima',
      })
      if (!balanceCheck.allowed) {
        await alertDialog({
          title: balanceCheck.title,
          text: balanceCheck.message,
          icon: 'error',
        })
        return
      }
    }

    const primaCat = categories.find(
      (c) => c.type === primaModal && c.name.toLowerCase().includes('prima'),
    )

    await saveTransaction(
      { householdId, userId: user.id },
      {
        member_id: primaMember || null,
        category_id: primaCat?.id ?? null,
        type: primaModal,
        fund_type: 'prima',
        prima_period: primaPeriod,
        amount: parsed,
        description:
          primaDesc.trim() ||
          (primaModal === 'income' ? `Prima ${primaPeriod}` : 'Gasto con prima'),
        transaction_date: getTodayIso(),
      },
    )

    setPrimaAmount('')
    setPrimaDesc('')
    setPrimaModal(null)
    notifySuccess(
      primaModal === 'income' ? 'Prima registrada' : 'Gasto con prima registrado',
    )
  }

  const handleSaveScheduled = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !schedTitle.trim()) return

    await saveScheduledPayment(
      { householdId, userId: user.id },
      {
        id: editingSchedId,
        title: schedTitle,
        amount: Number(schedAmount || 0),
        due_date: schedDate || getTodayIso(),
        recurrence: schedRecurrence,
        fund_type: schedFund,
        member_id: schedMember || null,
        category_id: schedCategory || null,
        debt_id: schedDebt || null,
        reminder_enabled: schedReminder,
      },
    )

    setSchedModalOpen(false)
    notifySuccess(
      editingSchedId ? 'Pago actualizado' : 'Pago programado guardado',
      schedTitle.trim(),
    )
  }

  const handleConfirmPaid = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !payingItem) return
    const parsed = Number(payingAmount)
    if (!Number.isFinite(parsed) || parsed <= 0) return

    const balanceCheck = validateSufficientBalance({
      transactions: allTransactions,
      fundType: payingItem.fund_type,
      transactionDate: getTodayIso(),
      primaPeriod: payingItem.fund_type === 'prima' ? primaPeriod : null,
      amount: parsed,
      currency,
      actionLabel: `pago de "${payingItem.title}"`,
    })
    if (!balanceCheck.allowed) {
      await alertDialog({
        title: balanceCheck.title,
        text: balanceCheck.message,
        icon: 'error',
      })
      return
    }

    await markScheduledPaymentAsPaid(
      { householdId, userId: user.id },
      payingItem,
      parsed,
      primaPeriod,
    )
    notifySuccess(
      'Pago registrado',
      payingItem.recurrence !== 'once'
        ? `${payingItem.title} pasó a Transacciones y se agendó el próximo mes.`
        : `${payingItem.title} pasó a Transacciones.`,
    )
    setPayingItem(null)
  }

  const handleDeleteScheduled = async (item: ScheduledPayment) => {
    if (!user || !householdId) return
    const ok = await confirmDialog({
      title: '¿Eliminar pago programado?',
      text: `Se eliminará "${item.title}" de tus pagos fijos/pendientes.`,
      confirmText: 'Sí, eliminar',
      icon: 'warning',
    })
    if (!ok) return
    await deleteScheduledPayment({ householdId, userId: user.id }, item.id)
    notifySuccess('Pago eliminado', item.title)
  }

  return (
    <div className="space-y-5">
      {/* Encabezado y selector de sub-sección */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            className="text-xl font-bold"
            style={{ color: 'var(--color-text-primary)' }}
          >
            Pagos Fijos y Prima
          </h2>
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Controla gastos recurrentes mensuales (EMI, Vital, Arriendo, Internet) y tu Prima por separado
          </p>
        </div>

        <div
          className="flex rounded-xl border p-1 text-xs"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          <button
            type="button"
            onClick={() => setSection('recurring')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors"
            style={{
              backgroundColor:
                section === 'recurring' ? 'var(--color-emerald-bg)' : 'transparent',
              color:
                section === 'recurring'
                  ? 'var(--color-emerald-text)'
                  : 'var(--color-text-tertiary)',
            }}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span>Fijos y Pendientes ({pendingScheduled.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('prima')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors"
            style={{
              backgroundColor:
                section === 'prima' ? 'var(--color-amber-bg)' : 'transparent',
              color:
                section === 'prima'
                  ? 'var(--color-amber-text)'
                  : 'var(--color-text-tertiary)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Prima ({primaPeriod})</span>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* SECCIÓN 1: PAGOS RECURRENTES / FIJOS Y PENDIENTES                    */}
      {/* ==================================================================== */}
      {section === 'recurring' && (
        <section className="space-y-4">
          {/* 3 KPIs de compromisos fijos */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div
              className="rounded-2xl border p-4"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
              }}
            >
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Compromiso fijo mensual
              </p>
              <p
                className="mt-1 text-lg font-bold tabular-nums"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {formatCurrency(scheduleStats.monthlyFixedTotal, currency)}
              </p>
              <p className="mt-0.5 text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                Suscripciones, salud (EMI/Vital), servicios...
              </p>
            </div>

            <div
              className="rounded-2xl border p-4"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
              }}
            >
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Falta por pagar este mes
              </p>
              <p
                className="mt-1 text-lg font-bold tabular-nums"
                style={{
                  color:
                    scheduleStats.overdueCount > 0
                      ? 'var(--color-rose)'
                      : 'var(--color-amber)',
                }}
              >
                {formatCurrency(scheduleStats.dueThisMonthTotal, currency)}
              </p>
              <p className="mt-0.5 text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                {scheduleStats.overdueCount > 0
                  ? `${scheduleStats.overdueCount} vencido(s) por regularizar`
                  : 'Todos al día'}
              </p>
            </div>

            <div
              className="rounded-2xl border p-4"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
              }}
            >
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Próximo vencimiento
              </p>
              <p
                className="mt-1 truncate text-base font-bold"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {scheduleStats.nextDue ? scheduleStats.nextDue.title : 'Sin pendientes'}
              </p>
              <p className="mt-0.5 text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                {scheduleStats.nextDue
                  ? `${formatShortDate(scheduleStats.nextDue.due_date)} · ${
                      scheduleStats.nextDue.amount > 0
                        ? formatCurrency(scheduleStats.nextDue.amount, currency)
                        : 'Monto por definir'
                    }`
                  : 'Agrega tus pagos mensuales abajo'}
              </p>
            </div>
          </div>

          {/* Filtros + Botón Nuevo */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'recurring', label: 'Recurrentes / Fijos' },
                  { id: 'once', label: 'Únicos' },
                  {
                    id: 'overdue',
                    label:
                      scheduleStats.overdueCount > 0
                        ? `Vencidos (${scheduleStats.overdueCount})`
                        : 'Vencidos',
                  },
                ] as const
              ).map((f) => {
                const active = filter === f.id
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className="rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
                    style={{
                      borderColor: active
                        ? 'var(--color-emerald)'
                        : 'var(--color-border-primary)',
                      backgroundColor: active
                        ? 'var(--color-emerald-bg)'
                        : 'var(--color-bg-secondary)',
                      color: active
                        ? 'var(--color-emerald-text)'
                        : 'var(--color-text-tertiary)',
                    }}
                  >
                    {f.label}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={openCreateScheduled}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Nuevo pago fijo / pendiente
            </button>
          </div>

          {/* Lista de pagos programados */}
          {filteredScheduled.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed p-8 text-center"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
              }}
            >
              <CalendarClock
                className="mx-auto mb-2 h-8 w-8 opacity-40"
                style={{ color: 'var(--color-text-tertiary)' }}
              />
              <p
                className="text-sm font-semibold"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                No hay pagos en esta vista
              </p>
              <p
                className="mt-1 text-xs"
                style={{ color: 'var(--color-text-muted)' }}
              >
                Registra tus pagos mensuales recurrentes (EMI, Afiliación Vital, Arriendo, Internet, Netflix) para recibir alertas automáticas y marcarlos pagados en 1 clic.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredScheduled.map((item) => {
                const badge = getDueBadge(item.due_date, todayIso)
                const cat = item.category_id
                  ? categoryMap.get(item.category_id)
                  : undefined
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-secondary)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p
                          className="truncate text-sm font-bold"
                          style={{ color: 'var(--color-text-primary)' }}
                        >
                          {item.title}
                        </p>
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor:
                              item.recurrence !== 'once'
                                ? 'var(--color-cyan-bg)'
                                : 'var(--color-bg-tertiary)',
                            color:
                              item.recurrence !== 'once'
                                ? 'var(--color-cyan-text)'
                                : 'var(--color-text-tertiary)',
                          }}
                        >
                          {item.recurrence !== 'once' && (
                            <Repeat className="h-2.5 w-2.5" />
                          )}
                          {RECURRENCE_LABELS[item.recurrence]}
                        </span>

                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor:
                              badge.tone === 'rose'
                                ? 'var(--color-rose-bg)'
                                : badge.tone === 'amber'
                                  ? 'var(--color-amber-bg)'
                                  : badge.tone === 'cyan'
                                    ? 'var(--color-cyan-bg)'
                                    : 'var(--color-bg-tertiary)',
                            color:
                              badge.tone === 'rose'
                                ? 'var(--color-rose-text)'
                                : badge.tone === 'amber'
                                  ? 'var(--color-amber-text)'
                                  : badge.tone === 'cyan'
                                    ? 'var(--color-cyan-text)'
                                    : 'var(--color-text-tertiary)',
                          }}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <div
                        className="mt-1 flex flex-wrap items-center gap-2 text-[11px]"
                        style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        <span>
                          {item.member_id
                            ? memberMap.get(item.member_id)?.name ?? 'Titular'
                            : 'Compartido'}
                        </span>
                        {cat && <span>• {cat.name}</span>}
                        <span className="inline-flex items-center gap-1">
                          •{' '}
                          {item.reminder_enabled ? (
                            <Bell className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <BellOff className="h-3 w-3 opacity-50" />
                          )}
                          {item.reminder_enabled ? 'Alerta activa' : 'Sin alerta'}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className="mr-1 text-sm font-bold tabular-nums"
                        style={{ color: 'var(--color-text-primary)' }}
                      >
                        {item.amount > 0
                          ? formatCurrency(item.amount, currency)
                          : 'Por definir'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPayingItem(item)
                          setPayingAmount(item.amount > 0 ? String(item.amount) : '')
                        }}
                        className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                        style={{
                          backgroundColor: 'var(--color-emerald-bg)',
                          color: 'var(--color-emerald-text)',
                        }}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Pagar
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditScheduled(item)}
                        aria-label="Editar pago"
                        className="rounded-lg p-1.5"
                        style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteScheduled(item)}
                        aria-label="Eliminar pago"
                        className="rounded-lg p-1.5"
                        style={{ color: 'var(--color-rose-text)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================================================================== */}
      {/* SECCIÓN 2: CONTROL INDEPENDIENTE DE PRIMA                            */}
      {/* ==================================================================== */}
      {section === 'prima' && (
        <section
          className="rounded-2xl border p-5"
          style={{
            borderColor: 'var(--color-amber-light)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-amber-500" />
                <h3
                  className="text-lg font-bold"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  Control Independiente de Prima
                </h3>
              </div>
              <p
                className="mt-0.5 text-xs"
                style={{ color: 'var(--color-text-tertiary)' }}
              >
                Separado de los salarios mensuales para evitar mezclar el presupuesto
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={primaPeriod}
                onChange={(e) => setPrimaPeriod(e.target.value)}
                aria-label="Periodo de prima"
                className="w-24 rounded-xl border px-2.5 py-1.5 text-center text-xs font-semibold focus:outline-none"
                style={{
                  borderColor: 'var(--color-amber-light)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-amber-text)',
                }}
              />
              <button
                type="button"
                onClick={() => setPrimaModal('income')}
                className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300"
              >
                + Recibir prima
              </button>
              <button
                type="button"
                onClick={() => setPrimaModal('expense')}
                className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{
                  borderColor: 'var(--color-amber-light)',
                  backgroundColor: 'var(--color-amber-bg)',
                  color: 'var(--color-amber-text)',
                }}
              >
                + Gasto con prima
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <div
              className="rounded-xl border p-3"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
              }}
            >
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Prima recibida
              </p>
              <p
                className="mt-1 text-base font-bold tabular-nums"
                style={{ color: 'var(--color-amber)' }}
              >
                {formatCurrency(primaSummary.received, currency)}
              </p>
            </div>
            <div
              className="rounded-xl border p-3"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
              }}
            >
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Gastado prima
              </p>
              <p
                className="mt-1 text-base font-bold tabular-nums"
                style={{ color: 'var(--color-rose)' }}
              >
                {formatCurrency(primaSummary.spent, currency)}
              </p>
            </div>
            <div
              className="rounded-xl border p-3"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-tertiary)',
              }}
            >
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                Saldo disponible
              </p>
              <p
                className="mt-1 text-base font-bold tabular-nums"
                style={{ color: 'var(--color-emerald)' }}
              >
                {formatCurrency(primaSummary.remaining, currency)}
              </p>
            </div>
          </div>

          <div className="mt-3">
            <div
              className="mb-1 flex justify-between text-[11px]"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <span>Uso de la prima ({primaPeriod})</span>
              <span>{primaSummary.pct.toFixed(1)}% consumido</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-500/20">
              <div
                className="h-full rounded-full bg-amber-400 transition-all"
                style={{ width: `${Math.min(100, primaSummary.pct)}%` }}
              />
            </div>
          </div>

          {primaPeriodTxs.length > 0 && (
            <div className="mt-4 space-y-1.5">
              {primaPeriodTxs.slice(0, 10).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-xs"
                  style={{ backgroundColor: 'var(--color-bg-tertiary)' }}
                >
                  <div className="min-w-0">
                    <span
                      className="font-medium"
                      style={{ color: 'var(--color-text-primary)' }}
                    >
                      {tx.description}
                    </span>
                    <span
                      className="ml-2 text-[11px]"
                      style={{ color: 'var(--color-text-muted)' }}
                    >
                      {formatShortDate(tx.transaction_date)}
                      {tx.member_id
                        ? ` • ${memberMap.get(tx.member_id)?.name ?? ''}`
                        : ''}
                    </span>
                  </div>
                  <span
                    className="font-bold tabular-nums"
                    style={{
                      color:
                        tx.type === 'income'
                          ? 'var(--color-emerald)'
                          : 'var(--color-rose)',
                    }}
                  >
                    {tx.type === 'income' ? '+' : '-'}
                    {formatCurrency(tx.amount, currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Modal Prima */}
      {primaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div
            className="w-full max-w-md rounded-2xl border p-5"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3
                className="text-base font-bold"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {primaModal === 'income'
                  ? `Registrar Prima (${primaPeriod})`
                  : `Gasto con Prima (${primaPeriod})`}
              </h3>
              <button
                type="button"
                onClick={() => setPrimaModal(null)}
                className="rounded-lg p-1"
                style={{ color: 'var(--color-text-muted)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSavePrima} className="space-y-3">
              <div>
                <label
                  className="mb-1 block text-xs"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Monto ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={primaAmount}
                  onChange={(e) => setPrimaAmount(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-amber-400 focus:outline-none"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-primary)',
                  }}
                />
              </div>
              <div>
                <label
                  className="mb-1 block text-xs"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Descripción
                </label>
                <input
                  type="text"
                  value={primaDesc}
                  onChange={(e) => setPrimaDesc(e.target.value)}
                  placeholder={
                    primaModal === 'income'
                      ? 'Ej. Prima diciembre'
                      : 'Ej. Viaje, regalo, abono deuda...'
                  }
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-amber-400 focus:outline-none"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-primary)',
                  }}
                />
              </div>
              <div>
                <label
                  className="mb-1 block text-xs"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Titular
                </label>
                <select
                  value={primaMember}
                  onChange={(e) => setPrimaMember(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-amber-400 focus:outline-none"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-primary)',
                  }}
                >
                  <option value="">Compartido</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPrimaModal(null)}
                  className="rounded-xl border px-4 py-2 text-xs"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Crear / Editar Pago Recurrente o Pendiente */}
      {schedModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border p-5"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3
                className="text-base font-bold"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {editingSchedId
                  ? 'Editar pago programado'
                  : 'Nuevo pago fijo / pendiente'}
              </h3>
              <button
                type="button"
                onClick={() => setSchedModalOpen(false)}
                className="rounded-lg p-1"
                style={{ color: 'var(--color-text-muted)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveScheduled} className="space-y-3">
              <div>
                <label
                  className="mb-1 block text-xs"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Concepto
                </label>
                <input
                  type="text"
                  required
                  value={schedTitle}
                  onChange={(e) => setSchedTitle(e.target.value)}
                  placeholder="Ej. EMI, Afiliación Vital, Arriendo, Internet..."
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-primary)',
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    className="mb-1 block text-xs"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Monto ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={schedAmount}
                    onChange={(e) => setSchedAmount(e.target.value)}
                    placeholder="0 si varía"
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
                    className="mb-1 block text-xs"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Próximo vencimiento
                  </label>
                  <input
                    type="date"
                    required
                    value={schedDate}
                    onChange={(e) => setSchedDate(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    className="mb-1 block text-xs"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Recurrencia
                  </label>
                  <select
                    value={schedRecurrence}
                    onChange={(e) =>
                      setSchedRecurrence(e.target.value as RecurrenceType)
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <option value="monthly">Mensual (Fijo)</option>
                    <option value="biweekly">Quincenal</option>
                    <option value="weekly">Semanal</option>
                    <option value="yearly">Anual</option>
                    <option value="once">Una sola vez</option>
                  </select>
                </div>
                <div>
                  <label
                    className="mb-1 block text-xs"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Titular
                  </label>
                  <select
                    value={schedMember}
                    onChange={(e) => setSchedMember(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <option value="">Compartido</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    className="mb-1 block text-xs"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Fondo
                  </label>
                  <select
                    value={schedFund}
                    onChange={(e) => setSchedFund(e.target.value as FundType)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <option value="salary">Salario</option>
                    <option value="prima">Prima</option>
                    <option value="extra">Extra</option>
                  </select>
                </div>
                <div>
                  <label
                    className="mb-1 block text-xs"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Categoría
                  </label>
                  <select
                    value={schedCategory}
                    onChange={(e) => setSchedCategory(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <option value="">Sin categoría</option>
                    {categories
                      .filter((c) => c.type === 'expense')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div>
                <label
                  className="mb-1 block text-xs"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Vincular a deuda (opcional)
                </label>
                <select
                  value={schedDebt}
                  onChange={(e) => setSchedDebt(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-primary)',
                  }}
                >
                  <option value="">Ninguna (pago recurrente/gasto fijo)</option>
                  {debts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <label
                className="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-xs"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={schedReminder}
                  onChange={(e) => setSchedReminder(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-500"
                />
                Recordatorio automático (1 día antes y el día del vencimiento)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSchedModalOpen(false)}
                  className="rounded-xl border px-4 py-2 text-xs"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  {editingSchedId ? 'Guardar cambios' : 'Guardar pago'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirmar Pago */}
      {payingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div
            className="w-full max-w-sm rounded-2xl border p-5"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <h3
              className="text-base font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              Confirmar pago: {payingItem.title}
            </h3>
            <p
              className="mt-1 text-xs"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              Se registrará el gasto en Transacciones
              {payingItem.recurrence !== 'once'
                ? ' y se programará automáticamente el siguiente periodo.'
                : '.'}
            </p>
            <form onSubmit={handleConfirmPaid} className="mt-4 space-y-3">
              <div>
                <label
                  className="mb-1 block text-xs"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Monto real pagado ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={payingAmount}
                  onChange={(e) => setPayingAmount(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-primary)',
                  }}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingItem(null)}
                  className="rounded-xl border px-4 py-2 text-xs"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Registrar pago
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
