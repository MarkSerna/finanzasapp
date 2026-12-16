import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coffee,
  CreditCard,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { db } from '../../lib/db'
import type { CurrencyCode } from '../../types/database'
import { formatCurrency } from '../../utils/currency'
import {
  formatShortDate,
  getCurrentPrimaPeriod,
  getTodayIso,
  MONTH_NAMES_ES,
} from '../../utils/dates'

const SHORT_MONTHS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
]

export function DashboardView() {
  const { profile, householdId } = useAuth()
  const { resolvedTheme } = useTheme()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [onlySalaryFund, setOnlySalaryFund] = useState(true)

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

  const debts =
    useLiveQuery(
      () =>
        householdId
          ? db.debts.where('household_id').equals(householdId).toArray()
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

  const scheduledPayments =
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

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`
  const currentPrimaPeriod = getCurrentPrimaPeriod(new Date(year, month - 1, 1))

  const changeMonth = (delta: number) => {
    const next = new Date(year, month - 1 + delta, 1)
    setYear(next.getFullYear())
    setMonth(next.getMonth() + 1)
  }

  // Transacciones del mes seleccionado (respetando filtro Solo Salarios vs Todos)
  const monthTxs = useMemo(
    () =>
      transactions.filter((tx) => {
        if (!tx.transaction_date.startsWith(monthPrefix)) return false
        if (onlySalaryFund && tx.fund_type === 'prima') return false
        return true
      }),
    [transactions, monthPrefix, onlySalaryFund],
  )

  // KPIs del mes
  const kpis = useMemo(() => {
    let income = 0
    let expense = 0
    let antExpense = 0
    for (const tx of monthTxs) {
      if (tx.type === 'income') {
        income += tx.amount
      } else {
        expense += tx.amount
        if (tx.is_ant_expense) antExpense += tx.amount
      }
    }
    const netBalance = income - expense
    const consumedPct = income > 0 ? (expense / income) * 100 : 0

    const totalDebtInitial = debts.reduce((acc, d) => acc + d.total_amount, 0)
    const totalDebtRemaining = debts.reduce(
      (acc, d) => acc + d.remaining_balance,
      0,
    )
    const debtPaidPct =
      totalDebtInitial > 0
        ? ((totalDebtInitial - totalDebtRemaining) / totalDebtInitial) * 100
        : 0

    // Prima independiente del semestre
    let primaReceived = 0
    let primaSpent = 0
    for (const tx of transactions) {
      if (tx.fund_type !== 'prima') continue
      if (tx.prima_period && tx.prima_period !== currentPrimaPeriod) continue
      if (tx.type === 'income') primaReceived += tx.amount
      else primaSpent += tx.amount
    }
    const primaAvailable = Math.max(0, primaReceived - primaSpent)

    return {
      income,
      expense,
      netBalance,
      antExpense,
      consumedPct,
      totalDebtRemaining,
      debtPaidPct,
      primaAvailable,
    }
  }, [monthTxs, debts, transactions, currentPrimaPeriod])

  // Desglose por titular (Pámela, Marco, Compartido)
  const memberBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; color: string; income: number; expense: number }
    >()

    for (const m of members) {
      map.set(m.id, {
        id: m.id,
        name: m.name,
        color: m.color,
        income: 0,
        expense: 0,
      })
    }

    let hasShared = false
    const shared = {
      id: 'shared',
      name: 'Compartido',
      color: '#64748b',
      income: 0,
      expense: 0,
    }

    for (const tx of monthTxs) {
      if (tx.member_id && map.has(tx.member_id)) {
        const entry = map.get(tx.member_id)!
        if (tx.type === 'income') entry.income += tx.amount
        else entry.expense += tx.amount
      } else {
        hasShared = true
        if (tx.type === 'income') shared.income += tx.amount
        else shared.expense += tx.amount
      }
    }

    const list = Array.from(map.values())
    if (hasShared || list.length === 0) {
      list.push(shared)
    }
    return list
  }, [members, monthTxs])

  // Gráfico 1: Evolución mensual últimos 6 meses (Ingresos vs Gastos)
  const sixMonthData = useMemo(() => {
    const slots: {
      key: string
      label: string
      ingresos: number
      gastos: number
    }[] = []

    for (let i = 5; i >= 0; i--) {
      const d = new Date(year, month - 1 - i, 1)
      const y = d.getFullYear()
      const m = d.getMonth() + 1
      const key = `${y}-${String(m).padStart(2, '0')}`
      slots.push({
        key,
        label: `${SHORT_MONTHS[m - 1]} ${String(y).slice(2)}`,
        ingresos: 0,
        gastos: 0,
      })
    }

    const slotMap = new Map(slots.map((s) => [s.key, s]))
    for (const tx of transactions) {
      if (onlySalaryFund && tx.fund_type === 'prima') continue
      const key = tx.transaction_date.slice(0, 7)
      const slot = slotMap.get(key)
      if (!slot) continue
      if (tx.type === 'income') slot.ingresos += tx.amount
      else slot.gastos += tx.amount
    }

    // Mostrar desde el primer mes con actividad (sin meses vacíos a la izquierda),
    // conservando siempre al menos el mes seleccionado.
    const firstActiveIndex = slots.findIndex(
      (s) => s.ingresos > 0 || s.gastos > 0,
    )
    if (firstActiveIndex === -1) {
      return [slots[slots.length - 1]]
    }
    return slots.slice(firstActiveIndex)
  }, [transactions, year, month, onlySalaryFund])

  // Gráfico 2: Distribución de gastos por categoría (Dona)
  const expenseByCategoryData = useMemo(() => {
    const totals = new Map<string, { name: string; value: number; color: string }>()
    for (const tx of monthTxs) {
      if (tx.type === 'income') continue
      const cat = tx.category_id ? categoryMap.get(tx.category_id) : undefined
      const key = cat?.id ?? (tx.type === 'debt_payment' ? 'debt' : 'uncategorized')
      const name =
        cat?.name ?? (tx.type === 'debt_payment' ? 'Abonos a deuda' : 'Sin categoría')
      const color =
        cat?.color ?? (tx.type === 'debt_payment' ? '#f43f5e' : '#64748b')

      const existing = totals.get(key)
      if (existing) {
        existing.value += tx.amount
      } else {
        totals.set(key, { name, value: tx.amount, color })
      }
    }

    return Array.from(totals.values()).sort((a, b) => b.value - a.value)
  }, [monthTxs, categoryMap])

  // Gráfico 3: Progreso de liquidación por deuda
  const debtProgressData = useMemo(() => {
    return debts
      .map((d) => {
        const abonado = Math.max(0, d.total_amount - d.remaining_balance)
        const pct = d.total_amount > 0 ? (abonado / d.total_amount) * 100 : 0
        return {
          name: d.name.length > 18 ? `${d.name.slice(0, 18)}…` : d.name,
          fullName: d.name,
          abonado,
          restante: d.remaining_balance,
          pct: Number(pct.toFixed(1)),
        }
      })
      .sort((a, b) => b.restante - a.restante)
  }, [debts])

  // Próximos vencimientos (vencidos o próximos 7 días: pagos recurrentes + cuotas de deudas)
  const upcomingReminders = useMemo(() => {
    const todayIso = getTodayIso()
    const [ty, tm, td] = todayIso.split('-').map(Number)
    const limitDate = new Date(ty, tm - 1, td + 7)
    const limitIso = `${limitDate.getFullYear()}-${String(limitDate.getMonth() + 1).padStart(2, '0')}-${String(limitDate.getDate()).padStart(2, '0')}`

    const list: {
      id: string
      title: string
      dueDate: string
      amount: number
      isOverdue: boolean
      kind: 'fixed' | 'debt'
    }[] = []

    for (const p of scheduledPayments) {
      if (p.status !== 'pending') continue
      if (p.due_date <= limitIso) {
        list.push({
          id: `sched-${p.id}`,
          title: p.title,
          dueDate: p.due_date,
          amount: p.amount,
          isOverdue: p.due_date < todayIso,
          kind: 'fixed',
        })
      }
    }

    for (const d of debts) {
      if (d.status !== 'active' || d.remaining_balance <= 0) continue
      const daysInMonth = new Date(ty, tm, 0).getDate()
      const clampedDay = Math.min(Math.max(1, d.due_day), daysInMonth)
      let due = new Date(ty, tm - 1, clampedDay)
      if (due < new Date(ty, tm - 1, td)) {
        const nextMonthDays = new Date(ty, tm + 1, 0).getDate()
        due = new Date(ty, tm, Math.min(Math.max(1, d.due_day), nextMonthDays))
      }
      const dueIso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`
      if (dueIso <= limitIso) {
        list.push({
          id: `debt-${d.id}`,
          title: `Cuota ${d.name}`,
          dueDate: dueIso,
          amount:
            d.minimum_payment > 0
              ? Math.min(d.minimum_payment, d.remaining_balance)
              : d.remaining_balance,
          isOverdue: false,
          kind: 'debt',
        })
      }
    }

    return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  }, [scheduledPayments, debts])

  const semaphoreStatus =
    kpis.income === 0
      ? 'empty'
      : kpis.expense > kpis.income
        ? 'danger'
        : kpis.consumedPct >= 80
          ? 'warning'
          : 'healthy'

  // Theme-aware chart colors
  const chartColors = useMemo(() => {
    const isDark = resolvedTheme === 'dark'
    return {
      grid: isDark ? '#1e293b' : '#e2e8f0',
      axisLine: isDark ? '#334155' : '#cbd5e1',
      axisTick: isDark ? '#94a3b8' : '#64748b',
      tooltipBg: isDark ? '#0f172a' : '#ffffff',
      tooltipBorder: isDark ? '#334155' : '#e2e8f0',
      tooltipText: isDark ? '#f8fafc' : '#0f172a',
      incomeBar: '#10b981',
      expenseBar: '#f43f5e',
      debtPaidBar: '#10b981',
      debtRemainingBar: '#f43f5e',
    }
  }, [resolvedTheme])

  return (
    <div className="space-y-5">
      {/* Encabezado + Selector de mes/año + Toggle Salario/Todos */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: 'var(--color-text-primary)' }}>Dashboard Financiero</h2>
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Resumen analítico de {MONTH_NAMES_ES[month - 1]} {year}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border p-1 text-[11px]" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-tertiary)' }}>
            <button
              type="button"
              onClick={() => setOnlySalaryFund(true)}
              className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                onlySalaryFund
                  ? 'bg-emerald-500 text-slate-950'
                  : 'hover:text-white'
              }`}
              style={{ color: onlySalaryFund ? 'var(--color-emerald-text)' : 'var(--color-text-tertiary)' }}
            >
              Solo salarios
            </button>
            <button
              type="button"
              onClick={() => setOnlySalaryFund(false)}
              className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                !onlySalaryFund
                  ? 'bg-emerald-500 text-slate-950'
                  : 'hover:text-white'
              }`}
              style={{ color: !onlySalaryFund ? 'var(--color-emerald-text)' : 'var(--color-text-tertiary)' }}
            >
              Con prima
            </button>
          </div>

          <div className="flex items-center rounded-xl border p-1" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-tertiary)' }}>
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              aria-label="Mes anterior"
              className="rounded-lg p-1.5 hover:text-white"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-28 text-center text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              {MONTH_NAMES_ES[month - 1]} {year}
            </span>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              aria-label="Mes siguiente"
              className="rounded-lg p-1.5 hover:text-white"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 4 Tarjetas KPI principales */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>
              Balance neto
            </span>
            <Wallet className="h-4 w-4" style={{ color: 'var(--color-emerald)' }} />
          </div>
          <p
            className="mt-2 text-lg font-bold tabular-nums sm:text-xl"
            style={{ color: kpis.netBalance >= 0 ? 'var(--color-text-primary)' : 'var(--color-rose)' }}
          >
            {formatCurrency(kpis.netBalance, currency)}
          </p>
          <p className="mt-1 text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
            Prima libre ({currentPrimaPeriod}):{' '}
            <span className="font-semibold" style={{ color: 'var(--color-amber)' }}>
              {formatCurrency(kpis.primaAvailable, currency)}
            </span>
          </p>
        </div>

        <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>
              Ingresos del mes
            </span>
            <ArrowDownLeft className="h-4 w-4" style={{ color: 'var(--color-emerald)' }} />
          </div>
          <p className="mt-2 text-lg font-bold tabular-nums sm:text-xl" style={{ color: 'var(--color-emerald)' }}>
            {formatCurrency(kpis.income, currency)}
          </p>
          <p className="mt-1 text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
            {onlySalaryFund ? 'Salarios y extras (sin prima)' : 'Todos los fondos'}
          </p>
        </div>

        <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>
              Gastos del mes
            </span>
            <ArrowUpRight className="h-4 w-4" style={{ color: 'var(--color-rose)' }} />
          </div>
          <p className="mt-2 text-lg font-bold tabular-nums sm:text-xl" style={{ color: 'var(--color-rose)' }}>
            {formatCurrency(kpis.expense, currency)}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[10px]" style={{ color: 'var(--color-amber)' }}>
            <Coffee className="h-3 w-3" />
            Hormiga: {formatCurrency(kpis.antExpense, currency)} (
            {formatCurrency(kpis.antExpense * 12, currency, { compact: true })}/año)
          </p>
        </div>

        <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>
              Deuda total restante
            </span>
            <CreditCard className="h-4 w-4" style={{ color: 'var(--color-indigo)' }} />
          </div>
          <p className="mt-2 text-lg font-bold tabular-nums sm:text-xl" style={{ color: 'var(--color-text-primary)' }}>
            {formatCurrency(kpis.totalDebtRemaining, currency)}
          </p>
          <p className="mt-1 text-[10px]" style={{ color: 'var(--color-emerald)' }}>
            Avance liquidación: {kpis.debtPaidPct.toFixed(1)}%
          </p>
        </div>
      </div>

      {/* Semáforo Financiero + Desglose por Titular */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>
              Semáforo de Consumo Mensual
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                semaphoreStatus === 'danger'
                  ? 'bg-rose-500/20 text-rose-300'
                  : semaphoreStatus === 'warning'
                    ? 'bg-amber-500/20 text-amber-300'
                    : semaphoreStatus === 'healthy'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
              }`}
              style={{
                backgroundColor: semaphoreStatus === 'danger' ? 'var(--color-rose-bg)' :
                  semaphoreStatus === 'warning' ? 'var(--color-amber-bg)' :
                    semaphoreStatus === 'healthy' ? 'var(--color-emerald-bg)' : 'var(--color-bg-tertiary)',
                color: semaphoreStatus === 'danger' ? 'var(--color-rose-text)' :
                  semaphoreStatus === 'warning' ? 'var(--color-amber-text)' :
                    semaphoreStatus === 'healthy' ? 'var(--color-emerald-text)' : 'var(--color-text-muted)',
                borderColor: semaphoreStatus === 'danger' ? 'var(--color-rose-light)' :
                  semaphoreStatus === 'warning' ? 'var(--color-amber-light)' :
                    semaphoreStatus === 'healthy' ? 'var(--color-emerald-light)' : 'transparent',
              }}
            >
              {semaphoreStatus === 'danger' || semaphoreStatus === 'warning' ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {semaphoreStatus === 'empty'
                ? 'Sin ingresos aún'
                : semaphoreStatus === 'danger'
                  ? 'Alerta Roja'
                  : semaphoreStatus === 'warning'
                    ? 'Precaución'
                    : 'Saludable'}
            </span>
          </div>

          <p className="mt-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            {semaphoreStatus === 'empty'
              ? 'Registra tus salarios del mes en Transacciones para activar el semáforo.'
              : semaphoreStatus === 'danger'
                ? `Los gastos superan los ingresos por ${formatCurrency(kpis.expense - kpis.income, currency)}.`
                : `Has consumido ${kpis.consumedPct.toFixed(1)}% — Queda ${formatCurrency(Math.max(0, kpis.netBalance), currency)} disponible (${Math.max(0, 100 - kpis.consumedPct).toFixed(1)}%).`}
          </p>

          <div className="mt-3.5 h-3 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-bg-tertiary)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.min(100, kpis.consumedPct)}%`,
                backgroundColor: semaphoreStatus === 'danger' ? 'var(--color-rose)' :
                  semaphoreStatus === 'warning' ? 'var(--color-amber-light)' : 'var(--color-emerald)',
              }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
            <span>Consumido: {kpis.consumedPct.toFixed(1)}%</span>
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--color-amber)' }}>
              <Sparkles className="h-3 w-3" />
              Prima aparte: {formatCurrency(kpis.primaAvailable, currency)}
            </span>
          </div>
        </section>

        <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <div className="mb-3 flex items-center gap-2">
            <Users className="h-4 w-4" style={{ color: 'var(--color-cyan)' }} />
            <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>
              Resumen por Titular ({MONTH_NAMES_ES[month - 1]})
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-[11px] font-medium" style={{ borderColor: 'var(--color-border-primary)', color: 'var(--color-text-tertiary)' }}>
                  <th className="pb-2">Titular</th>
                  <th className="pb-2 text-right">Ingresos</th>
                  <th className="pb-2 text-right">Gastos</th>
                  <th className="pb-2 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--color-border-primary)' }}>
                {memberBreakdown.map((m) => {
                  const saldo = m.income - m.expense
                  return (
                    <tr key={m.id}>
                      <td className="py-2 font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: m.color }}
                          />
                          {m.name}
                        </span>
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: 'var(--color-emerald)' }}>
                        {formatCurrency(m.income, currency)}
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: 'var(--color-rose)' }}>
                        {formatCurrency(m.expense, currency)}
                      </td>
                      <td
                        className="py-2 text-right font-semibold tabular-nums"
                        style={{ color: saldo >= 0 ? 'var(--color-text-primary)' : 'var(--color-rose)' }}
                      >
                        {formatCurrency(saldo, currency)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Tarjeta de Próximos vencimientos (7 días) */}
      {upcomingReminders.length > 0 && (
        <section
          className="rounded-2xl border p-4"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-card)',
          }}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock
                className="h-4 w-4"
                style={{ color: 'var(--color-amber)' }}
              />
              <h3
                className="text-sm font-bold"
                style={{ color: 'var(--color-text-primary)' }}
              >
                Próximos vencimientos (7 días)
              </h3>
            </div>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--color-amber-bg)',
                color: 'var(--color-amber-text)',
              }}
            >
              {upcomingReminders.length}{' '}
              {upcomingReminders.length === 1 ? 'pendiente' : 'pendientes'}
            </span>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {upcomingReminders.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                style={{
                  borderColor: item.isOverdue
                    ? 'var(--color-rose-light)'
                    : 'var(--color-border-primary)',
                  backgroundColor: item.isOverdue
                    ? 'var(--color-rose-bg)'
                    : 'var(--color-bg-tertiary)',
                }}
              >
                <div className="min-w-0">
                  <p
                    className="truncate font-semibold"
                    style={{ color: 'var(--color-text-primary)' }}
                  >
                    {item.title}
                  </p>
                  <p
                    className="text-[10px]"
                    style={{
                      color: item.isOverdue
                        ? 'var(--color-rose-text)'
                        : 'var(--color-text-tertiary)',
                    }}
                  >
                    {item.isOverdue ? 'Vencido · ' : ''}
                    {formatShortDate(item.dueDate)}
                  </p>
                </div>
                <span
                  className="shrink-0 font-bold tabular-nums"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  {item.amount > 0
                    ? formatCurrency(item.amount, currency)
                    : 'Por definir'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Gráfico 1: Evolución mensual (últimos 6 meses) */}
      <section className="rounded-2xl border bg-slate-900/80 p-4 sm:p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4" style={{ color: 'var(--color-emerald)' }} />
            <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>
              Evolución Mensual: Ingresos vs. Gastos (
              {sixMonthData.length === 1
                ? sixMonthData[0].label
                : sixMonthData.length < 6
                  ? `Desde ${sixMonthData[0].label} · ${sixMonthData.length} meses`
                  : 'Últimos 6 meses'}
              )
            </h3>
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={sixMonthData}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
              <XAxis
                dataKey="label"
                tick={{ fill: chartColors.axisTick, fontSize: 11 }}
                axisLine={{ stroke: chartColors.axisLine }}
              />
              <YAxis
                tick={{ fill: chartColors.axisTick, fontSize: 11 }}
                axisLine={{ stroke: chartColors.axisLine }}
                tickFormatter={(v) =>
                  formatCurrency(Number(v), currency, { compact: true })
                }
              />
              <Tooltip
                cursor={{
                  fill:
                    resolvedTheme === 'dark'
                      ? 'rgba(148, 163, 184, 0.08)'
                      : 'rgba(15, 23, 42, 0.04)',
                  radius: 8,
                }}
                position={{ y: 2 }}
                wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
                contentStyle={{
                  backgroundColor:
                    resolvedTheme === 'dark'
                      ? 'rgba(15, 23, 42, 0.88)'
                      : 'rgba(255, 255, 255, 0.92)',
                  borderColor: chartColors.tooltipBorder,
                  borderRadius: '0.625rem',
                  padding: '6px 10px',
                  fontSize: '11px',
                  lineHeight: '1.35',
                  color: chartColors.tooltipText,
                  backdropFilter: 'blur(8px)',
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
                }}
                labelStyle={{
                  fontWeight: 700,
                  marginBottom: '2px',
                  fontSize: '11px',
                }}
                itemStyle={{ padding: '1px 0', fontSize: '11px' }}
                formatter={(value) => formatCurrency(Number(value ?? 0), currency)}
              />
              <Legend wrapperStyle={{ fontSize: '12px', color: chartColors.axisTick }} />
              <Bar
                dataKey="ingresos"
                name="Ingresos"
                fill={chartColors.incomeBar}
                maxBarSize={68}
                radius={[6, 6, 0, 0]}
              />
              <Bar
                dataKey="gastos"
                name="Gastos"
                fill={chartColors.expenseBar}
                maxBarSize={68}
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Gráficos 2 y 3: Dona por categoría + Liquidación por deuda */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Distribución de gastos por categoría (Dona) */}
        <section className="rounded-2xl border bg-slate-900/80 p-4 sm:p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <h3 className="mb-3 text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>
            Distribución de Gastos por Categoría
          </h3>

          {expenseByCategoryData.length === 0 ? (
            <div className="flex h-60 items-center justify-center text-xs" style={{ color: 'var(--color-text-muted)' }}>
              No hay gastos registrados en {MONTH_NAMES_ES[month - 1]} {year}.
            </div>
          ) : (
            <div className="grid items-center gap-4 sm:grid-cols-2">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseByCategoryData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {expenseByCategoryData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
                      contentStyle={{
                        backgroundColor:
                          resolvedTheme === 'dark'
                            ? 'rgba(15, 23, 42, 0.88)'
                            : 'rgba(255, 255, 255, 0.92)',
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: '0.625rem',
                        padding: '6px 10px',
                        fontSize: '11px',
                        color: chartColors.tooltipText,
                        backdropFilter: 'blur(8px)',
                        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
                      }}
                      itemStyle={{ padding: '1px 0', fontSize: '11px' }}
                      formatter={(value) =>
                        formatCurrency(Number(value ?? 0), currency)
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {expenseByCategoryData.map((item) => {
                  const pct =
                    kpis.expense > 0 ? (item.value / kpis.expense) * 100 : 0
                  return (
                    <div
                      key={item.name}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span style={{ color: 'var(--color-text-tertiary)' }}>
                          {item.name}
                        </span>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                          {formatCurrency(item.value, currency)}
                        </span>
                        <span className="ml-1.5 text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                          {pct.toFixed(0)}%
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        {/* Progreso de liquidación por deuda */}
        <section className="rounded-2xl border bg-slate-900/80 p-4 sm:p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <h3 className="mb-3 text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>
            Progreso de Liquidación por Deuda
          </h3>

          {debtProgressData.length === 0 ? (
            <div className="flex h-60 items-center justify-center text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Registra tus créditos en la pestaña Deudas para ver tu avance.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={debtProgressData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                  <XAxis
                    type="number"
                    tick={{ fill: chartColors.axisTick, fontSize: 11 }}
                    axisLine={{ stroke: chartColors.axisLine }}
                    tickFormatter={(v) =>
                      formatCurrency(Number(v), currency, { compact: true })
                    }
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={96}
                    tick={{ fill: chartColors.axisTick, fontSize: 11 }}
                    axisLine={{ stroke: chartColors.axisLine }}
                  />
                  <Tooltip
                    cursor={{
                      fill:
                        resolvedTheme === 'dark'
                          ? 'rgba(148, 163, 184, 0.08)'
                          : 'rgba(15, 23, 42, 0.04)',
                    }}
                    wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
                    contentStyle={{
                      backgroundColor:
                        resolvedTheme === 'dark'
                          ? 'rgba(15, 23, 42, 0.88)'
                          : 'rgba(255, 255, 255, 0.92)',
                      borderColor: chartColors.tooltipBorder,
                      borderRadius: '0.625rem',
                      padding: '6px 10px',
                      fontSize: '11px',
                      color: chartColors.tooltipText,
                      backdropFilter: 'blur(8px)',
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
                    }}
                    itemStyle={{ padding: '1px 0', fontSize: '11px' }}
                    formatter={(value) =>
                      formatCurrency(Number(value ?? 0), currency)
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: chartColors.axisTick }} />
                  <Bar
                    dataKey="abonado"
                    name="Abonado"
                    stackId="a"
                    fill={chartColors.debtPaidBar}
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="restante"
                    name="Restante"
                    stackId="a"
                    fill={chartColors.debtRemainingBar}
                    radius={[0, 6, 6, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
