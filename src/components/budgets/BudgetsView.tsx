import { useMemo, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Pencil,
  PieChart,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { db } from '../../lib/db'
import { deleteBudget, saveBudget } from '../../services/financeService'
import type { Budget, CurrencyCode, RecurrenceType } from '../../types/database'
import { confirmDialog, notifySuccess } from '../../utils/alerts'
import { formatCurrency } from '../../utils/currency'
import { MONTH_NAMES_ES } from '../../utils/dates'
import { getCategoryIcon } from '../../utils/icons'

function monthlyEquivalent(amount: number, recurrence: RecurrenceType): number {
  switch (recurrence) {
    case 'weekly':
      return amount * 4.33
    case 'biweekly':
      return amount * 2
    case 'monthly':
      return amount
    case 'yearly':
      return amount / 12
    default:
      return amount
  }
}

export function BudgetsView() {
  const { user, profile, householdId } = useAuth()
  const { resolvedTheme: _resolvedTheme } = useTheme()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)

  const budgets =
    useLiveQuery(
      () =>
        householdId
          ? db.budgets
              .where('[household_id+year+month]')
              .equals([householdId, year, month])
              .toArray()
          : [],
      [householdId, year, month],
      [],
    ) ?? []

  const categories =
    useLiveQuery(
      () =>
        householdId
          ? db.categories
              .where('household_id')
              .equals(householdId)
              .filter((c) => c.type === 'expense')
              .sortBy('name')
          : [],
      [householdId],
      [],
    ) ?? []

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`
  const monthTransactions =
    useLiveQuery(
      () =>
        householdId
          ? db.transactions
              .where('household_id')
              .equals(householdId)
              .filter((t) => t.transaction_date.startsWith(monthPrefix))
              .toArray()
          : [],
      [householdId, monthPrefix],
      [],
    ) ?? []

  const scheduledPayments =
    useLiveQuery(
      () =>
        householdId
          ? db.scheduled_payments
              .where('household_id')
              .equals(householdId)
              .toArray()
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

  const monthExpenses = useMemo(
    () => monthTransactions.filter((t) => t.type !== 'income'),
    [monthTransactions],
  )

  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | undefined>()
  const [categoryId, setCategoryId] = useState('')
  const [limitAmount, setLimitAmount] = useState('')

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )

  const spentByCategory = useMemo(() => {
    const map = new Map<string, number>()
    for (const tx of monthExpenses) {
      if (!tx.category_id) continue
      map.set(tx.category_id, (map.get(tx.category_id) ?? 0) + tx.amount)
    }
    return map
  }, [monthExpenses])

  const totals = useMemo(() => {
    let totalLimit = 0
    let totalSpent = 0
    for (const b of budgets) {
      totalLimit += b.limit_amount
      totalSpent += spentByCategory.get(b.category_id) ?? 0
    }
    const pct = totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0
    return { totalLimit, totalSpent, remaining: totalLimit - totalSpent, pct }
  }, [budgets, spentByCategory])

  // Cascada integral del presupuesto: Ingresos - Gastos fijos - Cuotas deudas = Libre para presupuestar
  const unifiedBudget = useMemo(() => {
    const monthlyIncomeActual = monthTransactions
      .filter((t) => t.type === 'income' && t.fund_type !== 'prima')
      .reduce((acc, t) => acc + t.amount, 0)

    const usingGoalFallback =
      monthlyIncomeActual === 0 && (profile?.monthly_income_goal ?? 0) > 0
    const baseIncome = usingGoalFallback
      ? (profile?.monthly_income_goal ?? 0)
      : monthlyIncomeActual

    const fixedByCategory = new Map<string, number>()
    let fixedTotal = 0
    let fixedCount = 0

    for (const item of scheduledPayments) {
      if (item.status === 'cancelled' || item.fund_type === 'prima') continue
      // Evitar doble conteo si el pago programado está vinculado a una deuda activa
      if (item.debt_id) continue
      const isRecurring = item.recurrence !== 'once'
      const isOnceThisMonth =
        item.recurrence === 'once' &&
        item.status !== 'paid' &&
        item.due_date.startsWith(monthPrefix)

      if (!isRecurring && !isOnceThisMonth) continue

      const monthlyAmt = Math.round(
        isRecurring ? monthlyEquivalent(item.amount, item.recurrence) : item.amount,
      )
      fixedTotal += monthlyAmt
      fixedCount += 1
      if (item.category_id) {
        fixedByCategory.set(
          item.category_id,
          (fixedByCategory.get(item.category_id) ?? 0) + monthlyAmt,
        )
      }
    }

    const activeDebts = debts.filter(
      (d) => d.status === 'active' && d.remaining_balance > 0,
    )
    const debtMinimumsTotal = activeDebts.reduce(
      (acc, d) => acc + Math.min(d.minimum_payment, d.remaining_balance),
      0,
    )

    const freeToBudget = baseIncome - fixedTotal - debtMinimumsTotal
    const unassigned = freeToBudget - totals.totalLimit

    const fixedPct = baseIncome > 0 ? Math.min(100, (fixedTotal / baseIncome) * 100) : 0
    const debtPct =
      baseIncome > 0
        ? Math.min(Math.max(0, 100 - fixedPct), (debtMinimumsTotal / baseIncome) * 100)
        : 0
    const variableLimitPct =
      baseIncome > 0
        ? Math.min(
            Math.max(0, 100 - fixedPct - debtPct),
            (totals.totalLimit / baseIncome) * 100,
          )
        : 0

    return {
      baseIncome,
      usingGoalFallback,
      fixedTotal,
      fixedCount,
      fixedByCategory,
      debtMinimumsTotal,
      activeDebtsCount: activeDebts.length,
      freeToBudget,
      unassigned,
      fixedPct,
      debtPct,
      variableLimitPct,
    }
  }, [
    monthTransactions,
    profile?.monthly_income_goal,
    scheduledPayments,
    debts,
    monthPrefix,
    totals.totalLimit,
  ])

  const changeMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth() + 1)
  }

  const openCreate = () => {
    setEditingId(undefined)
    setCategoryId(categories[0]?.id ?? '')
    setLimitAmount('')
    setModalOpen(true)
  }

  const openEdit = (budget: Budget) => {
    setEditingId(budget.id)
    setCategoryId(budget.category_id)
    setLimitAmount(String(budget.limit_amount))
    setModalOpen(true)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !categoryId) return
    const parsed = Number(limitAmount)
    if (!Number.isFinite(parsed) || parsed <= 0) return

    await saveBudget(
      { householdId, userId: user.id },
      {
        id: editingId,
        category_id: categoryId,
        month,
        year,
        limit_amount: parsed,
      },
    )
    setModalOpen(false)
  }

  const handleDelete = async (budget: Budget) => {
    if (!user || !householdId) return
    const catName = categoryMap.get(budget.category_id)?.name ?? 'categoría'
    const ok = await confirmDialog({
      title: '¿Eliminar presupuesto?',
      text: `Se quitará el límite mensual asignado a "${catName}".`,
      confirmText: 'Sí, eliminar',
      icon: 'warning',
    })
    if (!ok) return
    await deleteBudget({ householdId, userId: user.id }, budget.id)
    notifySuccess('Presupuesto eliminado', catName)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: 'var(--color-text-primary)' }}>Presupuestos Mensuales</h2>
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Define límites por categoría y monitorea el consumo con alertas visuales
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-xl border p-1" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-tertiary)' }}>
            <button
              type="button"
              onClick={() => changeMonth(-1)}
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
              className="rounded-lg p-1.5 hover:text-white"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={openCreate}
            disabled={categories.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            Asignar límite
          </button>
        </div>
      </div>

      {/* Resumen Integral: Ingresos - Fijos - Deudas = Disponible para presupuestar */}
      <div
        className="rounded-2xl border p-4 sm:p-5"
        style={{
          borderColor: 'var(--color-border-primary)',
          backgroundColor: 'var(--color-bg-card)',
        }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3
              className="text-sm font-bold"
              style={{ color: 'var(--color-text-primary)' }}
            >
              Presupuesto Integral de {MONTH_NAMES_ES[month - 1]}
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
              Conecta tus ingresos con tus gastos fijos y cuotas de deudas para saber cuánto te queda libre
            </p>
          </div>
          {unifiedBudget.usingGoalFallback && (
            <span
              className="rounded-full border px-2.5 py-0.5 text-[10px] font-medium"
              style={{
                borderColor: 'var(--color-amber-light)',
                backgroundColor: 'var(--color-amber-bg)',
                color: 'var(--color-amber-text)',
              }}
            >
              Usando meta de ingresos (sin ingresos registrados aún)
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div
            className="rounded-xl border p-3"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <span
              className="flex items-center gap-1 text-[11px]"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <Wallet className="h-3.5 w-3.5 text-emerald-500" />
              Ingresos del mes
            </span>
            <p
              className="mt-1 text-base font-bold tabular-nums"
              style={{ color: 'var(--color-emerald)' }}
            >
              {formatCurrency(unifiedBudget.baseIncome, currency)}
            </p>
            <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
              Salarios y extras (sin prima)
            </p>
          </div>

          <div
            className="rounded-xl border p-3"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <span
              className="flex items-center gap-1 text-[11px]"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <CalendarClock className="h-3.5 w-3.5 text-cyan-500" />
              − Gastos fijos
            </span>
            <p
              className="mt-1 text-base font-bold tabular-nums"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {formatCurrency(unifiedBudget.fixedTotal, currency)}
            </p>
            <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
              {unifiedBudget.fixedCount} compromiso(s) de Fijos y Prima
            </p>
          </div>

          <div
            className="rounded-xl border p-3"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <span
              className="flex items-center gap-1 text-[11px]"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <CreditCard className="h-3.5 w-3.5 text-amber-500" />
              − Cuotas deudas
            </span>
            <p
              className="mt-1 text-base font-bold tabular-nums"
              style={{ color: 'var(--color-amber)' }}
            >
              {formatCurrency(unifiedBudget.debtMinimumsTotal, currency)}
            </p>
            <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
              {unifiedBudget.activeDebtsCount} deuda(s) activa(s)
            </p>
          </div>

          <div
            className="rounded-xl border p-3"
            style={{
              borderColor:
                unifiedBudget.freeToBudget < 0
                  ? 'var(--color-rose-light)'
                  : 'var(--color-emerald-light)',
              backgroundColor:
                unifiedBudget.freeToBudget < 0
                  ? 'var(--color-rose-bg)'
                  : 'var(--color-emerald-bg)',
            }}
          >
            <span
              className="text-[11px] font-medium"
              style={{
                color:
                  unifiedBudget.freeToBudget < 0
                    ? 'var(--color-rose-text)'
                    : 'var(--color-emerald-text)',
              }}
            >
              = Disponible para presupuestar
            </span>
            <p
              className="mt-1 text-base font-bold tabular-nums"
              style={{
                color:
                  unifiedBudget.freeToBudget < 0
                    ? 'var(--color-rose-text)'
                    : 'var(--color-emerald-text)',
              }}
            >
              {formatCurrency(unifiedBudget.freeToBudget, currency)}
            </p>
            <p
              className="text-[10px] opacity-85"
              style={{
                color:
                  unifiedBudget.freeToBudget < 0
                    ? 'var(--color-rose-text)'
                    : 'var(--color-emerald-text)',
              }}
            >
              {unifiedBudget.unassigned >= 0
                ? `Sin asignar / ahorro: ${formatCurrency(unifiedBudget.unassigned, currency)}`
                : `Te excedes por ${formatCurrency(Math.abs(unifiedBudget.unassigned), currency)}`}
            </p>
          </div>
        </div>

        {/* Barra de distribución del ingreso mensual */}
        {unifiedBudget.baseIncome > 0 && (
          <div className="mt-3.5">
            <div
              className="flex h-2.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--color-bg-tertiary)' }}
            >
              {unifiedBudget.fixedPct > 0 && (
                <div
                  className="h-full bg-cyan-500 transition-all"
                  style={{ width: `${unifiedBudget.fixedPct}%` }}
                  title={`Gastos fijos: ${unifiedBudget.fixedPct.toFixed(0)}%`}
                />
              )}
              {unifiedBudget.debtPct > 0 && (
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{ width: `${unifiedBudget.debtPct}%` }}
                  title={`Cuotas deudas: ${unifiedBudget.debtPct.toFixed(0)}%`}
                />
              )}
              {unifiedBudget.variableLimitPct > 0 && (
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${unifiedBudget.variableLimitPct}%` }}
                  title={`Límites variables: ${unifiedBudget.variableLimitPct.toFixed(0)}%`}
                />
              )}
            </div>
            <div
              className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px]"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-500" />
                Fijos ({unifiedBudget.fixedPct.toFixed(0)}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Deudas ({unifiedBudget.debtPct.toFixed(0)}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Límites por categoría ({unifiedBudget.variableLimitPct.toFixed(0)}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: 'var(--color-border-secondary)' }}
                />
                Libre / Ahorro
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Semáforo global del presupuesto */}
      <div className="rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              Consumido en {MONTH_NAMES_ES[month - 1]} {year}
            </p>
            <p className="mt-1 text-2xl font-bold" style={{ color: 'var(--color-text-primary)' }}>
              {formatCurrency(totals.totalSpent, currency)}{' '}
              <span className="text-sm font-normal" style={{ color: 'var(--color-text-tertiary)' }}>
                / {formatCurrency(totals.totalLimit, currency)}
              </span>
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
            style={{
              borderColor: totals.pct > 100 ? 'var(--color-rose-light)' :
                totals.pct >= 80 ? 'var(--color-amber-light)' : 'var(--color-emerald-light)',
              backgroundColor: totals.pct > 100 ? 'var(--color-rose-bg)' :
                totals.pct >= 80 ? 'var(--color-amber-bg)' : 'var(--color-emerald-bg)',
              color: totals.pct > 100 ? 'var(--color-rose-text)' :
                totals.pct >= 80 ? 'var(--color-amber-text)' : 'var(--color-emerald-text)',
            }}
          >
            {totals.pct > 100 ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {totals.totalLimit === 0
              ? 'Sin límites asignados'
              : totals.pct > 100
                ? `Excedido (${totals.pct.toFixed(0)}%)`
                : totals.pct >= 80
                  ? `Precaución (${totals.pct.toFixed(0)}%)`
                  : `Saludable (${totals.pct.toFixed(0)}%)`}
          </div>
        </div>

        <div className="mt-4 h-3 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-bg-tertiary)' }}>
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${Math.min(100, totals.pct)}%`,
              backgroundColor: totals.pct > 100 ? 'var(--color-rose)' :
                totals.pct >= 80 ? 'var(--color-amber-light)' : 'var(--color-emerald)',
            }}
          />
        </div>
      </div>

      {/* Lista de presupuestos por categoría */}
      {budgets.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-8 text-center" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
          <PieChart className="mx-auto mb-2 h-8 w-8" style={{ color: 'var(--color-text-muted)' }} />
          <p className="text-sm font-medium" style={{ color: 'var(--color-text-secondary)' }}>
            No hay presupuestos configurados para {MONTH_NAMES_ES[month - 1]}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
            Asigna un tope mensual a categorías como Mercado, Arriendo o Gastos Hormiga.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {budgets.map((budget) => {
            const cat = categoryMap.get(budget.category_id)
            const spent = spentByCategory.get(budget.category_id) ?? 0
            const fixedInCategory =
              unifiedBudget.fixedByCategory.get(budget.category_id) ?? 0
            const pct =
              budget.limit_amount > 0 ? (spent / budget.limit_amount) * 100 : 0
            const remaining = budget.limit_amount - spent
            const Icon = getCategoryIcon(cat?.icon ?? 'tag')

            return (
              <div
                key={budget.id}
                className="rounded-2xl border p-4"
                style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="flex h-9 w-9 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: `${cat?.color ?? '#10b981'}20`,
                        color: cat?.color ?? '#10b981',
                      }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                        {cat?.name ?? 'Categoría'}
                      </p>
                      <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                        {remaining >= 0
                          ? `Disponible: ${formatCurrency(remaining, currency)}`
                          : `Excedido por: ${formatCurrency(Math.abs(remaining), currency)}`}
                        {fixedInCategory > 0 && (
                          <span style={{ color: 'var(--color-cyan)' }}>
                            {' '}
                            · Fijos: {formatCurrency(fixedInCategory, currency)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(budget)}
                      className="rounded-lg p-1.5 hover:bg-slate-800 hover:text-white"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(budget)}
                      className="rounded-lg p-1.5 hover:bg-rose-500/15"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3.5">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-semibold tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                      {formatCurrency(spent, currency)}
                    </span>
                    <span className="tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                      Límite: {formatCurrency(budget.limit_amount, currency)} (
                      {pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-bg-tertiary)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, pct)}%`,
                        backgroundColor: pct > 100 ? 'var(--color-rose)' :
                          pct >= 80 ? 'var(--color-amber-light)' : 'var(--color-emerald)',
                      }}
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal asignar límite */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border p-5 shadow-2xl" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
                {editingId ? 'Editar presupuesto' : 'Nuevo presupuesto mensual'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 hover:bg-slate-800"
                style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Categoría de gasto
                </label>
                <select
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Límite para {MONTH_NAMES_ES[month - 1]} {year} ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={limitAmount}
                  onChange={(e) => setLimitAmount(e.target.value)}
                  placeholder="Ej. 600000"
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border px-4 py-2 text-xs"
                  style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Guardar límite
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
