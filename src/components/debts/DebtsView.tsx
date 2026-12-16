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
  DebtStatus,
  FundType,
  RateType,
} from '../../types/database'
import { confirmDialog, notifySuccess } from '../../utils/alerts'
import { formatCurrency } from '../../utils/currency'
import { getCurrentPrimaPeriod, getTodayIso } from '../../utils/dates'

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

  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  )

  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<DebtFormState>(emptyDebtForm)
  const [error, setError] = useState<string | null>(null)

  // Modal de abono rápido
  const [payDebt, setPayDebt] = useState<Debt | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payFund, setPayFund] = useState<FundType>('salary')
  const [payDate, setPayDate] = useState(getTodayIso())

  const summary = useMemo(() => {
    const totalInitial = debts.reduce((acc, d) => acc + d.total_amount, 0)
    const totalRemaining = debts.reduce((acc, d) => acc + d.remaining_balance, 0)
    const totalPaid = Math.max(0, totalInitial - totalRemaining)
    const progress = totalInitial > 0 ? (totalPaid / totalInitial) * 100 : 0
    const monthlyMinimum = debts
      .filter((d) => d.status === 'active')
      .reduce((acc, d) => acc + d.minimum_payment, 0)
    return { totalInitial, totalRemaining, totalPaid, progress, monthlyMinimum }
  }, [debts])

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
        term_months: termMonths && termMonths > 0 ? termMonths : null,
        start_date: form.start_date || null,
        status: form.status,
        notes: form.notes,
      },
    )

    setModalOpen(false)
  }

  const openQuickPayment = (debt: Debt) => {
    setPayDebt(debt)
    setPayAmount(
      String(
        debt.minimum_payment > 0
          ? Math.min(debt.minimum_payment, debt.remaining_balance)
          : debt.remaining_balance,
      ),
    )
    setPayFund('salary')
    setPayDate(getTodayIso())
  }

  const handleQuickPayment = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !payDebt) return
    const amount = Number(payAmount)
    if (!Number.isFinite(amount) || amount <= 0) return

    const debtCategory = categories.find(
      (c) => c.type === 'expense' && c.name.toLowerCase().includes('deuda'),
    )

    await saveTransaction(
      { householdId, userId: user.id },
      {
        member_id: payDebt.member_id,
        category_id: debtCategory?.id ?? null,
        debt_id: payDebt.id,
        type: 'debt_payment',
        fund_type: payFund,
        prima_period: payFund === 'prima' ? getCurrentPrimaPeriod() : null,
        amount,
        description: `Abono a ${payDebt.name}`,
        transaction_date: payDate || getTodayIso(),
      },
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
          <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Cuotas mínimas / mes</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-amber)' }}>
            {formatCurrency(summary.monthlyMinimum, currency)}
          </p>
          <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
            Avance global: {summary.progress.toFixed(1)}%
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
                      <span className="text-xs text-slate-400">Saldo restante</span>
                      <span className="text-base font-bold text-white tabular-nums">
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
      {payDebt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border p-5 shadow-2xl" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}> 
                Abonar a {payDebt.name}
              </h3>
              <button
                type="button"
                onClick={() => setPayDebt(null)}
                className="rounded-lg p-1 hover:bg-slate-800" style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-4 text-xs text-slate-400">
              Saldo actual:{' '}
              <span className="font-semibold text-white">
                {formatCurrency(payDebt.remaining_balance, currency)}
              </span>
            </p>
            <form onSubmit={handleQuickPayment} className="space-y-3">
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
                  className="rounded-xl border px-4 py-2 text-xs" style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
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
      )}
    </div>
  )
}
