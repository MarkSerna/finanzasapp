import { useMemo, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  CalendarClock,
  Check,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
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
import { formatCurrency } from '../../utils/currency'
import {
  formatShortDate,
  getCurrentPrimaPeriod,
  getTodayIso,
} from '../../utils/dates'

export function PrimaAndScheduledView() {
  const { user, profile, householdId } = useAuth()
  const { resolvedTheme: _resolvedTheme } = useTheme()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const [primaPeriod, setPrimaPeriod] = useState(getCurrentPrimaPeriod())

  const transactions =
    useLiveQuery(
      () =>
        householdId
          ? db.transactions
              .where('household_id')
              .equals(householdId)
              .filter((t) => t.fund_type === 'prima')
              .reverse()
              .sortBy('transaction_date')
          : [],
      [householdId],
      [],
    ) ?? []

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

  // Modal movimiento de prima
  const [primaModal, setPrimaModal] = useState<'income' | 'expense' | null>(null)
  const [primaAmount, setPrimaAmount] = useState('')
  const [primaDesc, setPrimaDesc] = useState('')
  const [primaMember, setPrimaMember] = useState('')

  // Modal nuevo pago programado
  const [schedModalOpen, setSchedModalOpen] = useState(false)
  const [schedTitle, setSchedTitle] = useState('')
  const [schedAmount, setSchedAmount] = useState('')
  const [schedDate, setSchedDate] = useState(getTodayIso())
  const [schedRecurrence, setSchedRecurrence] = useState<RecurrenceType>('monthly')
  const [schedFund, setSchedFund] = useState<FundType>('salary')
  const [schedMember, setSchedMember] = useState('')
  const [schedCategory, setSchedCategory] = useState('')
  const [schedDebt, setSchedDebt] = useState('')

  // Modal confirmar pago programado
  const [payingItem, setPayingItem] = useState<ScheduledPayment | null>(null)
  const [payingAmount, setPayingAmount] = useState('')

  const handleSavePrima = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !primaModal) return
    const parsed = Number(primaAmount)
    if (!Number.isFinite(parsed) || parsed <= 0) return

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
  }

  const handleSaveScheduled = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !schedTitle.trim()) return

    await saveScheduledPayment(
      { householdId, userId: user.id },
      {
        title: schedTitle,
        amount: Number(schedAmount || 0),
        due_date: schedDate || getTodayIso(),
        recurrence: schedRecurrence,
        fund_type: schedFund,
        member_id: schedMember || null,
        category_id: schedCategory || null,
        debt_id: schedDebt || null,
      },
    )

    setSchedTitle('')
    setSchedAmount('')
    setSchedDebt('')
    setSchedModalOpen(false)
  }

  const handleConfirmPaid = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !payingItem) return
    const parsed = Number(payingAmount)
    if (!Number.isFinite(parsed) || parsed <= 0) return

    await markScheduledPaymentAsPaid(
      { householdId, userId: user.id },
      payingItem,
      parsed,
      primaPeriod,
    )
    setPayingItem(null)
  }

  const pendingScheduled = scheduled.filter((s) => s.status !== 'paid' && s.status !== 'cancelled')

  return (
    <div className="space-y-6">
      {/* SECCIÓN 1: CONTROL INDEPENDIENTE DE PRIMA */}
      <section className="rounded-2xl border p-5" style={{ borderColor: 'var(--color-violet-light)', background: 'linear-gradient(to bottom right, var(--color-violet-bg), var(--color-bg-primary))' }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5" style={{ color: 'var(--color-violet)' }} />
              <h2 className="text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>
                Control Independiente de Prima
              </h2>
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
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
              style={{ borderColor: 'var(--color-violet-light)', backgroundColor: 'var(--color-bg-input)', color: 'var(--color-violet-text)' }}
            />
            <button
              type="button"
              onClick={() => setPrimaModal('income')}
              className="rounded-xl bg-violet-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-violet-400"
            >
              + Recibir prima
            </button>
            <button
              type="button"
              onClick={() => setPrimaModal('expense')}
              className="rounded-xl border px-3 py-1.5 text-xs font-semibold hover:bg-violet-500/20"
              style={{ borderColor: 'var(--color-violet-light)', backgroundColor: 'var(--color-violet-bg)', color: 'var(--color-violet-text)' }}
            >
              + Gasto con prima
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
            <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Prima recibida</p>
            <p className="mt-1 text-base font-bold" style={{ color: 'var(--color-violet)' }}>
              {formatCurrency(primaSummary.received, currency)}
            </p>
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
            <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Gastado prima</p>
            <p className="mt-1 text-base font-bold" style={{ color: 'var(--color-rose)' }}>
              {formatCurrency(primaSummary.spent, currency)}
            </p>
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
            <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Saldo disponible</p>
            <p className="mt-1 text-base font-bold" style={{ color: 'var(--color-emerald)' }}>
              {formatCurrency(primaSummary.remaining, currency)}
            </p>
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
            <span>Uso de la prima ({primaPeriod})</span>
            <span>{primaSummary.pct.toFixed(1)}% consumido</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-bg-tertiary)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.min(100, primaSummary.pct)}%`, backgroundColor: 'var(--color-violet-light)' }}
            />
          </div>
        </div>

        {primaPeriodTxs.length > 0 && (
          <div className="mt-4 space-y-1.5">
            {primaPeriodTxs.slice(0, 6).map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between rounded-lg px-3 py-2 text-xs"
                style={{ backgroundColor: 'var(--color-bg-secondary)' }}
              >
                <div className="min-w-0">
                  <span className="font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                    {tx.description}
                  </span>
                  <span className="ml-2" style={{ color: 'var(--color-text-muted)' }}>
                    {formatShortDate(tx.transaction_date)}
                    {tx.member_id ? ` • ${memberMap.get(tx.member_id)?.name ?? ''}` : ''}
                  </span>
                </div>
                <span
                  className="font-bold tabular-nums"
                  style={{ color: tx.type === 'income' ? 'var(--color-emerald)' : 'var(--color-rose)' }}
                >
                  {tx.type === 'income' ? '+' : '-'}
                  {formatCurrency(tx.amount, currency)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECCIÓN 2: PAGOS PROGRAMADOS Y PENDIENTES DEL MES */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5" style={{ color: 'var(--color-cyan)' }} />
              <h2 className="text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>
                Pagos Programados y Pendientes
              </h2>
            </div>
            <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              Agenda compromisos (incluso con monto por confirmar) y márcalos pagados en 1 clic
            </p>
          </div>

          <button
            type="button"
            onClick={() => setSchedModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            <Plus className="h-4 w-4" />
            Nuevo pendiente
          </button>
        </div>

        {pendingScheduled.length === 0 ? (
          <div className="rounded-2xl border border-dashed p-7 text-center" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
            <p className="text-sm font-medium" style={{ color: 'var(--color-text-secondary)' }}>
              No tienes pagos pendientes agendados
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Agrega compromisos como Sistecrédito, Daviplata, Terapia, Mercado o Gasolina.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {pendingScheduled.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}
              >
                <div>
                  <p className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{item.title}</p>
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                    Vence: {formatShortDate(item.due_date)} •{' '}
                    {item.member_id
                      ? memberMap.get(item.member_id)?.name ?? 'Titular'
                      : 'Compartido'}{' '}
                    • {item.recurrence === 'once' ? 'Único' : item.recurrence}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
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
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-500/25"
                    style={{ backgroundColor: 'var(--color-emerald-bg)', color: 'var(--color-emerald-text)' }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Pagar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      user &&
                      householdId &&
                      deleteScheduledPayment(
                        { householdId, userId: user.id },
                        item.id,
                      )
                    }
                    className="rounded-lg p-1.5 hover:bg-rose-500/15"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal Prima */}
      {primaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
                {primaModal === 'income'
                  ? `Registrar Prima (${primaPeriod})`
                  : `Gasto con Prima (${primaPeriod})`}
              </h3>
              <button
                type="button"
                onClick={() => setPrimaModal(null)}
                className="rounded-lg p-1 hover:bg-slate-800"
                style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSavePrima} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Monto ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={primaAmount}
                  onChange={(e) => setPrimaAmount(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-amber-400 focus:outline-none input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Descripción
                </label>
                <input
                  type="text"
                  value={primaDesc}
                  onChange={(e) => setPrimaDesc(e.target.value)}
                  placeholder={
                    primaModal === 'income'
                      ? 'Ej. Prima diciembre Pámela'
                      : 'Ej. Viaje, regalo, abono deuda...'
                  }
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-amber-400 focus:outline-none input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Titular
                </label>
                <select
                  value={primaMember}
                  onChange={(e) => setPrimaMember(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-amber-400 focus:outline-none select"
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
                  style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-violet-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-violet-400"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nuevo Pendiente */}
      {schedModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
                Nuevo pago programado / pendiente
              </h3>
              <button
                type="button"
                onClick={() => setSchedModalOpen(false)}
                className="rounded-lg p-1 hover:bg-slate-800"
                style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveScheduled} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Concepto
                </label>
                <input
                  type="text"
                  required
                  value={schedTitle}
                  onChange={(e) => setSchedTitle(e.target.value)}
                  placeholder="Ej. Sistecrédito, Terapia, Mercado..."
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none input"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Monto estimado (0 si aún no sabes)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={schedAmount}
                    onChange={(e) => setSchedAmount(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Fecha vencimiento
                  </label>
                  <input
                    type="date"
                    required
                    value={schedDate}
                    onChange={(e) => setSchedDate(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Recurrencia
                  </label>
                  <select
                    value={schedRecurrence}
                    onChange={(e) =>
                      setSchedRecurrence(e.target.value as RecurrenceType)
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none select"
                  >
                    <option value="once">Una vez</option>
                    <option value="monthly">Mensual</option>
                    <option value="biweekly">Quincenal</option>
                    <option value="weekly">Semanal</option>
                    <option value="yearly">Anual</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Titular
                  </label>
                  <select
                    value={schedMember}
                    onChange={(e) => setSchedMember(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none select"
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
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Fondo
                  </label>
                  <select
                    value={schedFund}
                    onChange={(e) => setSchedFund(e.target.value as FundType)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none select"
                  >
                    <option value="salary">Salario</option>
                    <option value="prima">Prima</option>
                    <option value="extra">Extra</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Categoría
                  </label>
                  <select
                    value={schedCategory}
                    onChange={(e) => setSchedCategory(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none select"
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
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Vincular a deuda (opcional)
                </label>
                <select
                  value={schedDebt}
                  onChange={(e) => setSchedDebt(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none select"
                >
                  <option value="">Ninguna</option>
                  {debts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSchedModalOpen(false)}
                  className="rounded-xl border px-4 py-2 text-xs"
                  style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                >
                  Guardar pendiente
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirmar Pago */}
      {payingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
              Confirmar pago: {payingItem.title}
            </h3>
            <p className="mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              Se creará la transacción automáticamente (y se descontará de la deuda si está vinculada).
            </p>
            <form onSubmit={handleConfirmPaid} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Monto real pagado ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={payingAmount}
                  onChange={(e) => setPayingAmount(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingItem(null)}
                  className="rounded-xl border px-4 py-2 text-xs"
                  style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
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