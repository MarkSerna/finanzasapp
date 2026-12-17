import { useMemo, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Calendar,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Pencil,
  Percent,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { db } from '../../lib/db'
import {
  deleteDebt,
  saveDebt,
  saveTransaction,
} from '../../services/financeService'
import type {
  CurrencyCode,
  Debt,
  DebtPaymentType,
  DebtStatus,
  FundType,
  RateType,
} from '../../types/database'
import { alertDialog, confirmDialog, notifySuccess } from '../../utils/alerts'
import {
  getAvailableFundBalance,
  validateSufficientBalance,
} from '../../utils/balanceGuard'
import { formatCurrency } from '../../utils/currency'
import { getCurrentPrimaPeriod, getTodayIso } from '../../utils/dates'
import { getDebtCycleStatus, type DebtCycleStatus } from '../../utils/debtCycle'

interface DebtFormState {
  id?: string
  member_id: string
  name: string
  total_amount: string
  remaining_balance: string
  interest_rate: string
  rate_type: RateType
  minimum_payment: string
  due_day: string
  allows_partial_installment: boolean
  term_months: string
  start_date: string
  status: DebtStatus
  notes: string
}

function emptyDebtForm(): DebtFormState {
  return {
    member_id: '',
    name: '',
    total_amount: '',
    remaining_balance: '',
    interest_rate: '0',
    rate_type: 'EA',
    minimum_payment: '',
    due_day: '15',
    allows_partial_installment: true,
    term_months: '',
    start_date: '',
    status: 'active',
    notes: '',
  }
}

export function DebtsView() {
  const { user, profile, householdId } = useAuth()
  const { resolvedTheme: _resolvedTheme } = useTheme()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const debts =
    useLiveQuery(
      () =>
        householdId
          ? db.debts.where('household_id').equals(householdId).sortBy('name')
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
          ? db.categories.where('household_id').equals(householdId).toArray()
          : [],
      [householdId],
      [],
    ) ?? []

  const transactions =
    useLiveQuery(
      () =>
        householdId
          ? db.transactions.where('household_id').equals(householdId).toArray()
          : [],
      [householdId],
      [],
    ) ?? []

  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  )

  const cycleStatusMap = useMemo(() => {
    const map = new Map<string, DebtCycleStatus>()
    for (const d of debts) {
      map.set(d.id, getDebtCycleStatus(d, transactions))
    }
    return map
  }, [debts, transactions])

  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<DebtFormState>(emptyDebtForm)
  const [error, setError] = useState<string | null>(null)

  // Modal de abono rápido
  const [payDebt, setPayDebt] = useState<Debt | null>(null)
  const [payType, setPayType] = useState<DebtPaymentType>('installment')
  const [payAmount, setPayAmount] = useState('')
  const [payFund, setPayFund] = useState<FundType>('salary')
  const [payDate, setPayDate] = useState(getTodayIso())

  const summary = useMemo(() => {
    const totalInitial = debts.reduce((acc, d) => acc + d.total_amount, 0)
    const totalRemaining = debts.reduce((acc, d) => acc + d.remaining_balance, 0)
    const totalPaid = Math.max(0, totalInitial - totalRemaining)
    const progress = totalInitial > 0 ? (totalPaid / totalInitial) * 100 : 0
    const activeDebts = debts.filter((d) => d.status === 'active')
    const monthlyMinimum = activeDebts.reduce((acc, d) => acc + d.minimum_payment, 0)
    const pendingCycleMinimum = activeDebts.reduce(
      (acc, d) => acc + (cycleStatusMap.get(d.id)?.remainingInstallment ?? d.minimum_payment),
      0,
    )
    return {
      totalInitial,
      totalRemaining,
      totalPaid,
      progress,
      monthlyMinimum,
      pendingCycleMinimum,
    }
  }, [debts, cycleStatusMap])

  const openCreate = () => {
    setForm(emptyDebtForm())
    setError(null)
    setModalOpen(true)
  }

  const openEdit = (debt: Debt) => {
    setForm({
      id: debt.id,
      member_id: debt.member_id ?? '',
      name: debt.name,
      total_amount: String(debt.total_amount),
      remaining_balance: String(debt.remaining_balance),
      interest_rate: String(debt.interest_rate),
      rate_type: debt.rate_type,
      minimum_payment: String(debt.minimum_payment),
      due_day: String(debt.due_day),
      allows_partial_installment: debt.allows_partial_installment !== false,
      term_months: debt.term_months ? String(debt.term_months) : '',
      start_date: debt.start_date ?? '',
      status: debt.status,
      notes: debt.notes,
    })
    setError(null)
    setModalOpen(true)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId) return
    setError(null)

    const total = Number(form.total_amount)
    const remaining =
      form.remaining_balance === '' ? total : Number(form.remaining_balance)
    const rate = Number(form.interest_rate || 0)
    const minPay = Number(form.minimum_payment || 0)
    const dueDay = Number(form.due_day || 15)
    const termMonths = form.term_months ? Number(form.term_months) : null

    if (!form.name.trim()) {
      setError('Ingresa el nombre de la deuda o entidad.')
      return
    }
    if (!Number.isFinite(total) || total <= 0) {
      setError('El monto total debe ser mayor a 0.')
      return
    }
    if (!Number.isFinite(remaining) || remaining < 0) {
      setError('El saldo restante no puede ser negativo.')
      return
    }

    await saveDebt(
      { householdId, userId: user.id },
      {
        id: form.id,
        member_id: form.member_id || null,
        name: form.name,
        total_amount: total,
        remaining_balance: remaining,
        interest_rate: Math.max(0, rate),
        rate_type: form.rate_type,
        minimum_payment: Math.max(0, minPay),
        due_day: dueDay,
        allows_partial_installment: form.allows_partial_installment,
        term_months: termMonths && termMonths > 0 ? termMonths : null,
        start_date: form.start_date || null,
        status: form.status,
        notes: form.notes,
      },
    )

    setModalOpen(false)
  }

  const openQuickPayment = (debt: Debt) => {
    const cycle = cycleStatusMap.get(debt.id)
    const defaultType: DebtPaymentType =
      cycle && cycle.isInstallmentCovered ? 'capital' : 'installment'
    const suggestedAmount =
      defaultType === 'installment' && cycle && cycle.remainingInstallment > 0
        ? cycle.remainingInstallment
        : debt.minimum_payment > 0
          ? Math.min(debt.minimum_payment, debt.remaining_balance)
          : debt.remaining_balance

    setPayDebt(debt)
    setPayType(defaultType)
    setPayAmount(String(suggestedAmount))
    setPayFund('salary')
    setPayDate(getTodayIso())
  }

  const handlePayTypeChange = (nextType: DebtPaymentType) => {
    setPayType(nextType)
    if (!payDebt) return
    const cycle = cycleStatusMap.get(payDebt.id)
    if (nextType === 'installment' && cycle && cycle.remainingInstallment > 0) {
      setPayAmount(String(cycle.remainingInstallment))
    }
  }

  const handleQuickPayment = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !payDebt) return
    const amount = Number(payAmount)
    if (!Number.isFinite(amount) || amount <= 0) return

    const effectiveDate = payDate || getTodayIso()
    const primaPeriod = payFund === 'prima' ? getCurrentPrimaPeriod() : null
    const balanceCheck = validateSufficientBalance({
      transactions,
      fundType: payFund,
      transactionDate: effectiveDate,
      primaPeriod,
      amount,
      currency,
      actionLabel: payType === 'capital' ? 'abono a capital' : 'abono a la cuota',
    })

    if (!balanceCheck.allowed) {
      await alertDialog({
        title: balanceCheck.title,
        text: balanceCheck.message,
        icon: 'error',
      })
      return
    }

    const debtCategory = categories.find(
      (c) => c.type === 'expense' && c.name.toLowerCase().includes('deuda'),
    )

    const labelPrefix =
      payType === 'capital' ? 'Abono a capital' : 'Abono a cuota'

    await saveTransaction(
      { householdId, userId: user.id },
      {
        member_id: payDebt.member_id,
        category_id: debtCategory?.id ?? null,
        debt_id: payDebt.id,
        debt_payment_type: payType,
        type: 'debt_payment',
        fund_type: payFund,
        prima_period: primaPeriod,
        amount,
        description: `${labelPrefix} — ${payDebt.name}`,
        transaction_date: effectiveDate,
      },
    )
    notifySuccess(
      payType === 'capital' ? 'Abono a capital registrado' : 'Abono a cuota registrado',
      `${payDebt.name}: ${formatCurrency(amount, currency)}`,
    )
    setPayDebt(null)
  }

  const handleDelete = async (debt: Debt) => {
    if (!user || !householdId) return
    const ok = await confirmDialog({
      title: '¿Eliminar deuda?',
      text: `Se eliminará "${debt.name}" de tu lista de créditos. Esta acción no se puede deshacer.`,
      confirmText: 'Sí, eliminar',
      icon: 'warning',
    })
    if (!ok) return
    await deleteDebt({ householdId, userId: user.id }, debt.id)
    notifySuccess('Deuda eliminada', debt.name)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: 'var(--color-text-primary)' }}>Control de Deudas</h2>
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Créditos, tarjetas y progreso de amortización automática al registrar abonos
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
        >
          <Plus className="h-4 w-4" />
          Nueva deuda
        </button>
      </div>

      {/* KPIs globales */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Deuda inicial</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>
            {formatCurrency(summary.totalInitial, currency)}
          </p>
        </div>
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Total abonado</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-emerald)' }}>
            {formatCurrency(summary.totalPaid, currency)}
          </p>
        </div>
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Saldo restante</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-rose)' }}>
            {formatCurrency(summary.totalRemaining, currency)}
          </p>
        </div>
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Pendiente cuotas del mes</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-amber)' }}>
            {formatCurrency(summary.pendingCycleMinimum, currency)}
          </p>
          <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
            Base: {formatCurrency(summary.monthlyMinimum, currency)} · Avance {summary.progress.toFixed(1)}%
          </p>
        </div>
      </div>

      {/* Tarjetas de deudas */}
      {debts.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-8 text-center" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
          <CreditCard className="mx-auto mb-2 h-8 w-8" style={{ color: 'var(--color-text-muted)' }} />
          <p className="text-sm font-medium" style={{ color: 'var(--color-text-secondary)' }}>
            Aún no has registrado créditos o tarjetas
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
            Agrega tus deudas (NuBank, Banco Caja Social, Addi, Sistecrédito...) para seguir su amortización.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {debts.map((debt) => {
            const paid = Math.max(0, debt.total_amount - debt.remaining_balance)
            const pct =
              debt.total_amount > 0
                ? Math.min(100, (paid / debt.total_amount) * 100)
                : 0
            const member = debt.member_id ? memberMap.get(debt.member_id) : undefined
            const cycle = cycleStatusMap.get(debt.id)

            return (
              <div
                key={debt.id}
                className="flex flex-col justify-between rounded-2xl border p-4"
                style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold" style={{
          color: 'var(--color-text-primary)'
        }}>
                          {debt.name}
                        </h3>
                        {debt.status === 'paid' ? (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{
            backgroundColor: 'var(--color-emerald-bg)',
            color: 'var(--color-emerald-text)'
          }}>
                            <CheckCircle2 className="h-3 w-3" />
                            Liquidada
                          </span>
                        ) : debt.status === 'paused' ? (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{
            backgroundColor: 'var(--color-bg-tertiary)',
            color: 'var(--color-text-tertiary)'
          }}> 
                            Pausada
                          </span>
                        ) : (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{
            backgroundColor: 'var(--color-rose-bg)',
            color: 'var(--color-rose-text)'
          }}> 
                            Activa
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px]" style={{
          color: 'var(--color-text-tertiary)'
        }}> 
                        Titular: {member ? member.name : 'Compartido'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(debt)}
                        className="rounded-lg p-1.5 hover:bg-slate-800 hover:text-white" style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(debt)}
                        className="rounded-lg p-1.5 hover:bg-rose-500/15" style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progreso de amortización */}
                  <div className="mt-4">
                    <div className="mb-1.5 flex items-baseline justify-between">
                      <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Saldo restante</span>
                      <span className="text-base font-bold tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                        {formatCurrency(debt.remaining_balance, currency)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-bg-tertiary)' }}> 
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex justify-between text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}> 
                      <span>
                        Abonado: {formatCurrency(paid, currency)} ({pct.toFixed(1)}%)
                      </span>
                      <span>Total: {formatCurrency(debt.total_amount, currency)}</span>
                    </div>
                  </div>

                  {/* Estado de la cuota del ciclo vigente */}
                  {debt.status === 'active' && debt.minimum_payment > 0 && cycle && (
                    <div
                      className="mt-3 rounded-xl border p-2.5 text-[11px]"
                      style={{
                        borderColor: cycle.isInstallmentCovered
                          ? 'var(--color-emerald-light)'
                          : cycle.paidTowardInstallment > 0
                            ? 'var(--color-cyan-light)'
                            : 'var(--color-border-primary)',
                        backgroundColor: cycle.isInstallmentCovered
                          ? 'var(--color-emerald-bg)'
                          : cycle.paidTowardInstallment > 0
                            ? 'var(--color-cyan-bg)'
                            : 'var(--color-bg-secondary)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="font-semibold"
                          style={{
                            color: cycle.isInstallmentCovered
                              ? 'var(--color-emerald-text)'
                              : cycle.paidTowardInstallment > 0
                                ? 'var(--color-cyan-text)'
                                : 'var(--color-text-secondary)',
                          }}
                        >
                          {cycle.isInstallmentCovered
                            ? '✓ Cuota del mes cubierta'
                            : cycle.paidTowardInstallment > 0
                              ? `Falta cuota (día ${debt.due_day})`
                              : `Cuota del mes (día ${debt.due_day})`}
                        </span>
                        <span
                          className="font-bold tabular-nums"
                          style={{
                            color: cycle.isInstallmentCovered
                              ? 'var(--color-emerald-text)'
                              : 'var(--color-text-primary)',
                          }}
                        >
                          {formatCurrency(cycle.remainingInstallment, currency)}
                        </span>
                      </div>

                      {!cycle.isInstallmentCovered && cycle.paidTowardInstallment > 0 && (
                        <>
                          <div
                            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--color-bg-tertiary)' }}
                          >
                            <div
                              className="h-full rounded-full bg-cyan-500 transition-all"
                              style={{ width: `${cycle.installmentProgressPct}%` }}
                            />
                          </div>
                          <p
                            className="mt-1 text-[10px]"
                            style={{ color: 'var(--color-text-secondary)' }}
                          >
                            Abonado a cuota: {formatCurrency(cycle.paidTowardInstallment, currency)} de{' '}
                            {formatCurrency(cycle.minimumPayment, currency)}
                          </p>
                        </>
                      )}

                      {cycle.paidTowardCapital > 0 && (
                        <p
                          className="mt-1 text-[10px]"
                          style={{ color: 'var(--color-text-tertiary)' }}
                        >
                          Abono extra a capital este ciclo:{' '}
                          <strong>{formatCurrency(cycle.paidTowardCapital, currency)}</strong>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Detalles */}
                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-xl p-2.5 text-[11px]" style={{ backgroundColor: 'var(--color-bg-secondary)' }}> 
                    <div>
                      <span className="flex items-center gap-1" style={{ color: 'var(--color-text-muted)' }}> 
                        <Percent className="h-3 w-3" /> Tasa
                      </span>
                      <p className="mt-0.5 font-semibold" style={{ color: 'var(--color-text-secondary)' }}> 
                        {debt.interest_rate}% {debt.rate_type}
                      </p>
                    </div>
                    <div>
                      <span className="flex items-center gap-1" style={{ color: 'var(--color-text-muted)' }}> 
                        <DollarSign className="h-3 w-3" /> Mínima
                      </span>
                      <p className="mt-0.5 font-semibold" style={{ color: 'var(--color-text-secondary)' }}> 
                        {formatCurrency(debt.minimum_payment, currency)}
                      </p>
                    </div>
                    <div>
                      <span className="flex items-center gap-1" style={{ color: 'var(--color-text-muted)' }}> 
                        <Calendar className="h-3 w-3" /> Vence
                      </span>
                      <p className="mt-0.5 font-semibold" style={{ color: 'var(--color-text-secondary)' }}> 
                        Día {debt.due_day}
                      </p>
                    </div>
                  </div>
                </div>

                {debt.status !== 'paid' && (
                  <button
                    type="button"
                    onClick={() => openQuickPayment(debt)}
                    className="mt-4 w-full rounded-xl border py-2 text-xs font-semibold transition-colors hover:bg-emerald-500/20" style={{ borderColor: 'var(--color-emerald-light)', backgroundColor: 'var(--color-emerald-bg)', color: 'var(--color-emerald-text)' }}
                  >
                    Registrar abono a esta deuda
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Modal Crear / Editar Deuda */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-5 shadow-2xl" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}> 
                {form.id ? 'Editar deuda' : 'Nueva deuda / crédito'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 hover:bg-slate-800" style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Nombre / Entidad
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="Ej. Crédito NuBank, Addi..."
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Titular
                  </label>
                  <select
                    value={form.member_id}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, member_id: e.target.value }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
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

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Monto total inicial ({currency})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={form.total_amount}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        total_amount: e.target.value,
                        remaining_balance: prev.id
                          ? prev.remaining_balance
                          : e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Saldo restante actual ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={form.remaining_balance}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        remaining_balance: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Tasa (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.interest_rate}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        interest_rate: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Tipo tasa
                  </label>
                  <select
                    value={form.rate_type}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        rate_type: e.target.value as RateType,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  >
                    <option value="EA">EA (Anual)</option>
                    <option value="MV">MV (Mensual)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Día pago
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={form.due_day}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, due_day: e.target.value }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Cuota mínima ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={form.minimum_payment}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        minimum_payment: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Plazo (meses)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={form.term_months}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, term_months: e.target.value }))
                    }
                    placeholder="Opcional"
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Estado
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        status: e.target.value as DebtStatus,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  >
                    <option value="active">Activa</option>
                    <option value="paused">Pausada</option>
                    <option value="paid">Liquidada</option>
                  </select>
                </div>
              </div>

              <label
                className="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-secondary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={form.allows_partial_installment}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      allows_partial_installment: e.target.checked,
                    }))
                  }
                  className="mt-0.5 h-4 w-4 rounded accent-emerald-500"
                />
                <div>
                  <p className="text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                    Permite abonos parciales a la cuota del mes
                  </p>
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                    Ej. Tarjeta Éxito o tarjetas de crédito: si haces un abono a la cuota antes del vencimiento, la cuota mínima pendiente de ese mes se reduce automáticamente.
                  </p>
                </div>
              </label>

              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Observaciones
                </label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder="Ej. Cuota fija, sin seguro..."
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                />
              </div>

              {error && (
                <p className="rounded-xl border px-3 py-2 text-xs" style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}>
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border px-4 py-2 text-xs" style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Guardar deuda
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Abono Rápido */}
      {payDebt && (() => {
        const payCycle = cycleStatusMap.get(payDebt.id)
        const parsedAmt = Math.max(0, Number(payAmount) || 0)
        const projectedRemainingBalance = Math.max(0, payDebt.remaining_balance - parsedAmt)
        const projectedRemainingInstallment = payCycle
          ? payType === 'installment' && payCycle.allowsPartialInstallment
            ? Math.max(0, payCycle.remainingInstallment - parsedAmt)
            : payCycle.remainingInstallment
          : 0
        const fundBalance = getAvailableFundBalance({
          transactions,
          fundType: payFund,
          transactionDate: payDate || getTodayIso(),
          primaPeriod: payFund === 'prima' ? getCurrentPrimaPeriod() : null,
        })
        const exceedsBalance = parsedAmt > fundBalance.available + 0.0001

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border p-5 shadow-2xl" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
                  Abonar a {payDebt.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setPayDebt(null)}
                  className="rounded-lg p-1 hover:opacity-80"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                <span>
                  Saldo total:{' '}
                  <strong style={{ color: 'var(--color-text-primary)' }}>
                    {formatCurrency(payDebt.remaining_balance, currency)}
                  </strong>
                </span>
                {payCycle && payCycle.minimumPayment > 0 && (
                  <span>
                    Falta cuota (día {payDebt.due_day}):{' '}
                    <strong style={{ color: payCycle.isInstallmentCovered ? 'var(--color-emerald)' : 'var(--color-amber)' }}>
                      {formatCurrency(payCycle.remainingInstallment, currency)}
                    </strong>
                  </span>
                )}
              </div>

              <form onSubmit={handleQuickPayment} className="space-y-3">
                {/* Selector tipo de abono: Cuota vs Capital */}
                <div>
                  <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--color-text-tertiary)' }}>
                    Tipo de abono
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handlePayTypeChange('installment')}
                      className="rounded-xl border p-2.5 text-left transition-colors"
                      style={{
                        borderColor:
                          payType === 'installment'
                            ? 'var(--color-emerald)'
                            : 'var(--color-border-primary)',
                        backgroundColor:
                          payType === 'installment'
                            ? 'var(--color-emerald-bg)'
                            : 'var(--color-bg-tertiary)',
                      }}
                    >
                      <p
                        className="text-xs font-bold"
                        style={{
                          color:
                            payType === 'installment'
                              ? 'var(--color-emerald-text)'
                              : 'var(--color-text-primary)',
                        }}
                      >
                        Abono a la cuota
                      </p>
                      <p className="mt-0.5 text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                        Baja lo que debes pagar este mes (día {payDebt.due_day})
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePayTypeChange('capital')}
                      className="rounded-xl border p-2.5 text-left transition-colors"
                      style={{
                        borderColor:
                          payType === 'capital'
                            ? 'var(--color-cyan)'
                            : 'var(--color-border-primary)',
                        backgroundColor:
                          payType === 'capital'
                            ? 'var(--color-cyan-bg)'
                            : 'var(--color-bg-tertiary)',
                      }}
                    >
                      <p
                        className="text-xs font-bold"
                        style={{
                          color:
                            payType === 'capital'
                              ? 'var(--color-cyan-text)'
                              : 'var(--color-text-primary)',
                        }}
                      >
                        Abono a capital
                      </p>
                      <p className="mt-0.5 text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>
                        Reduce saldo total sin descontar la cuota del mes
                      </p>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Monto del abono ({currency})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>

                {/* Vista previa del impacto del abono */}
                {parsedAmt > 0 && (
                  <div
                    className="rounded-xl border px-3 py-2 text-[11px]"
                    style={{
                      borderColor: exceedsBalance
                        ? 'var(--color-rose-light)'
                        : 'var(--color-border-primary)',
                      backgroundColor: exceedsBalance
                        ? 'var(--color-rose-bg)'
                        : 'var(--color-bg-secondary)',
                      color: exceedsBalance
                        ? 'var(--color-rose-text)'
                        : 'var(--color-text-secondary)',
                    }}
                  >
                    {exceedsBalance ? (
                      <p className="font-semibold">
                        Saldo insuficiente en {fundBalance.fundLabel}: solo tienes{' '}
                        {formatCurrency(Math.max(0, fundBalance.available), currency)} disponibles.
                      </p>
                    ) : (
                      <>
                        <p>
                          Disponible en {fundBalance.fundLabel}:{' '}
                          <strong style={{ color: 'var(--color-emerald)' }}>
                            {formatCurrency(fundBalance.available, currency)}
                          </strong>
                        </p>
                        <p className="mt-0.5">
                          Nuevo saldo total:{' '}
                          <strong style={{ color: 'var(--color-text-primary)' }}>
                            {formatCurrency(projectedRemainingBalance, currency)}
                          </strong>
                        </p>
                        {payCycle && payCycle.minimumPayment > 0 && (
                          <p className="mt-0.5">
                            {payType === 'installment' ? (
                              projectedRemainingInstallment <= 0 ? (
                                <span style={{ color: 'var(--color-emerald)' }}>
                                  ✓ Con este abono cubres la cuota del mes por completo.
                                </span>
                              ) : (
                                <>
                                  Al día {payDebt.due_day} solo te faltará pagar:{' '}
                                  <strong style={{ color: 'var(--color-amber)' }}>
                                    {formatCurrency(projectedRemainingInstallment, currency)}
                                  </strong>
                                </>
                              )
                            ) : (
                              <>
                                La cuota mínima del día {payDebt.due_day} se mantiene en{' '}
                                <strong>{formatCurrency(payCycle.remainingInstallment, currency)}</strong>.
                              </>
                            )}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                      Fondo origen
                    </label>
                    <select
                      value={payFund}
                      onChange={(e) => setPayFund(e.target.value as FundType)}
                      className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                    >
                      <option value="salary">Salario</option>
                      <option value="prima">Prima</option>
                      <option value="extra">Extra</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                      Fecha
                    </label>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPayDebt(null)}
                    className="rounded-xl border px-4 py-2 text-xs"
                    style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    Confirmar abono
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
