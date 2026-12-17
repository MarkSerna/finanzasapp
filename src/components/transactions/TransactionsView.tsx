import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Coffee,
  CreditCard,
  Download,
  FileJson,
  Filter,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { db } from '../../lib/db'
import {
  deleteTransaction,
  saveTransaction,
} from '../../services/financeService'
import type {
  CurrencyCode,
  DebtPaymentType,
  FundType,
  Transaction,
  TransactionType,
} from '../../types/database'
import { alertDialog, confirmDialog, notifySuccess } from '../../utils/alerts'
import { validateSufficientBalance } from '../../utils/balanceGuard'
import { formatCurrency } from '../../utils/currency'
import {
  formatShortDate,
  getCurrentPrimaPeriod,
  getTodayIso,
} from '../../utils/dates'
import {
  exportTransactionsToCsv,
  exportTransactionsToJson,
} from '../../utils/exportData'
import { getCategoryIcon } from '../../utils/icons'

const ANT_PRESETS = [
  { label: 'Café / Tinto', amount: 6000 },
  { label: 'Snack / Panadería', amount: 8000 },
  { label: 'Domicilio', amount: 15000 },
  { label: 'Transporte corto', amount: 12000 },
  { label: 'Antojo / Otros', amount: 10000 },
]

const TX_FUNDS_STORAGE_KEY = 'finanzas-tx-selected-funds-v1'

const DEFAULT_SELECTED_FUNDS: Record<FundType, boolean> = {
  salary: true,
  extra: true,
  prima: false,
}

function loadSelectedFunds(): Record<FundType, boolean> {
  try {
    const raw = window.localStorage.getItem(TX_FUNDS_STORAGE_KEY)
    if (!raw) return DEFAULT_SELECTED_FUNDS
    const parsed = JSON.parse(raw) as Partial<Record<FundType, boolean>>
    return {
      salary: typeof parsed.salary === 'boolean' ? parsed.salary : true,
      extra: typeof parsed.extra === 'boolean' ? parsed.extra : true,
      prima: typeof parsed.prima === 'boolean' ? parsed.prima : false,
    }
  } catch {
    return DEFAULT_SELECTED_FUNDS
  }
}

const FUND_OPTIONS: { id: FundType; label: string }[] = [
  { id: 'salary', label: 'Salario' },
  { id: 'extra', label: 'Extra' },
  { id: 'prima', label: 'Prima' },
]

interface TxFormState {
  id?: string
  type: TransactionType
  fund_type: FundType
  prima_period: string
  member_id: string
  category_id: string
  debt_id: string
  debt_payment_type: DebtPaymentType
  is_ant_expense: boolean
  amount: string
  description: string
  transaction_date: string
}

function createInitialForm(): TxFormState {
  return {
    type: 'expense',
    fund_type: 'salary',
    prima_period: getCurrentPrimaPeriod(),
    member_id: '',
    category_id: '',
    debt_id: '',
    debt_payment_type: 'installment',
    is_ant_expense: false,
    amount: '',
    description: '',
    transaction_date: getTodayIso(),
  }
}

export function TransactionsView() {
  const { user, profile, householdId } = useAuth()
  const { resolvedTheme: _resolvedTheme } = useTheme()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const transactions =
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

  const categories =
    useLiveQuery(
      () =>
        householdId
          ? db.categories.where('household_id').equals(householdId).sortBy('name')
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

  const debts =
    useLiveQuery(
      () =>
        householdId
          ? db.debts.where('household_id').equals(householdId).sortBy('name')
          : [],
      [householdId],
      [],
    ) ?? []

  // Filtros
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState<'all' | TransactionType>('all')
  const [selectedFunds, setSelectedFunds] = useState<Record<FundType, boolean>>(
    () => loadSelectedFunds(),
  )
  const [filterMember, setFilterMember] = useState<string>('all')
  const [onlyAnt, setOnlyAnt] = useState(false)

  useEffect(() => {
    try {
      window.localStorage.setItem(
        TX_FUNDS_STORAGE_KEY,
        JSON.stringify(selectedFunds),
      )
    } catch {
      // ignorar
    }
  }, [selectedFunds])

  const toggleFund = (fund: FundType) => {
    setSelectedFunds((prev) => ({ ...prev, [fund]: !prev[fund] }))
  }

  // Modal principal
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<TxFormState>(createInitialForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Modal rápido de gasto hormiga
  const [antModalOpen, setAntModalOpen] = useState(false)
  const [antDesc, setAntDesc] = useState('Café / Tinto')
  const [antAmount, setAntAmount] = useState('6000')
  const [antMember, setAntMember] = useState('')

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )
  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  )
  const debtMap = useMemo(() => new Map(debts.map((d) => [d.id, d])), [debts])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return transactions.filter((tx) => {
      if (filterType !== 'all' && tx.type !== filterType) return false
      if (!selectedFunds[tx.fund_type]) return false
      if (filterMember !== 'all') {
        if (filterMember === 'shared' && tx.member_id !== null) return false
        if (filterMember !== 'shared' && tx.member_id !== filterMember) return false
      }
      if (onlyAnt && !tx.is_ant_expense) return false
      if (q) {
        const catName = tx.category_id
          ? (categoryMap.get(tx.category_id)?.name ?? '')
          : ''
        const debtName = tx.debt_id ? (debtMap.get(tx.debt_id)?.name ?? '') : ''
        const haystack = `${tx.description} ${catName} ${debtName}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [
    transactions,
    filterType,
    selectedFunds,
    filterMember,
    onlyAnt,
    search,
    categoryMap,
    debtMap,
  ])

  const totals = useMemo(() => {
    let income = 0
    let expense = 0
    let ant = 0
    for (const tx of filtered) {
      if (tx.type === 'income') {
        income += tx.amount
      } else {
        expense += tx.amount
        if (tx.is_ant_expense) ant += tx.amount
      }
    }
    return { income, expense, net: income - expense, ant }
  }, [filtered])

  const availableCategories = useMemo(() => {
    const targetType = form.type === 'income' ? 'income' : 'expense'
    return categories.filter((c) => c.type === targetType)
  }, [categories, form.type])

  const openCreateModal = () => {
    setForm(createInitialForm())
    setFormError(null)
    setModalOpen(true)
  }

  const openEditModal = (tx: Transaction) => {
    setForm({
      id: tx.id,
      type: tx.type,
      fund_type: tx.fund_type,
      prima_period: tx.prima_period ?? getCurrentPrimaPeriod(),
      member_id: tx.member_id ?? '',
      category_id: tx.category_id ?? '',
      debt_id: tx.debt_id ?? '',
      debt_payment_type: tx.debt_payment_type ?? 'installment',
      is_ant_expense: tx.is_ant_expense,
      amount: String(tx.amount),
      description: tx.description,
      transaction_date: tx.transaction_date,
    })
    setFormError(null)
    setModalOpen(true)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId) return
    setFormError(null)

    const parsedAmount = Number(form.amount)
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Ingresa un monto válido mayor a 0.')
      return
    }
    if (form.type === 'debt_payment' && !form.debt_id) {
      setFormError('Selecciona la deuda a la que deseas abonar.')
      return
    }

    if (form.type !== 'income') {
      const balanceCheck = validateSufficientBalance({
        transactions,
        fundType: form.fund_type,
        transactionDate: form.transaction_date || getTodayIso(),
        primaPeriod: form.fund_type === 'prima' ? form.prima_period : null,
        excludeTransactionId: form.id,
        amount: parsedAmount,
        currency,
        actionLabel:
          form.type === 'debt_payment'
            ? form.debt_payment_type === 'capital'
              ? 'abono a capital'
              : 'abono a la cuota'
            : 'gasto',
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

    setSaving(true)
    try {
      await saveTransaction(
        { householdId, userId: user.id },
        {
          id: form.id,
          type: form.type,
          fund_type: form.fund_type,
          prima_period: form.fund_type === 'prima' ? form.prima_period : null,
          member_id: form.member_id || null,
          category_id: form.category_id || null,
          debt_id: form.type === 'debt_payment' ? form.debt_id || null : null,
          debt_payment_type:
            form.type === 'debt_payment' ? form.debt_payment_type : null,
          is_ant_expense: form.type === 'expense' ? form.is_ant_expense : false,
          amount: parsedAmount,
          description:
            form.description.trim() ||
            (form.type === 'debt_payment' && form.debt_id
              ? `Abono a ${debtMap.get(form.debt_id)?.name ?? 'deuda'}`
              : 'Movimiento'),
          transaction_date: form.transaction_date || getTodayIso(),
        },
      )
      setModalOpen(false)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar.')
    } finally {
      setSaving(false)
    }
  }

  const handleQuickAntSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId) return
    const parsedAmount = Number(antAmount)
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return

    const balanceCheck = validateSufficientBalance({
      transactions,
      fundType: 'salary',
      transactionDate: getTodayIso(),
      amount: parsedAmount,
      currency,
      actionLabel: 'gasto hormiga',
    })
    if (!balanceCheck.allowed) {
      await alertDialog({
        title: balanceCheck.title,
        text: balanceCheck.message,
        icon: 'error',
      })
      return
    }

    const antCategory = categories.find(
      (c) =>
        c.type === 'expense' && c.name.toLowerCase().includes('hormiga'),
    )

    await saveTransaction(
      { householdId, userId: user.id },
      {
        type: 'expense',
        fund_type: 'salary',
        member_id: antMember || null,
        category_id: antCategory?.id ?? null,
        debt_id: null,
        is_ant_expense: true,
        amount: parsedAmount,
        description: antDesc.trim() || 'Gasto hormiga',
        transaction_date: getTodayIso(),
      },
    )
    setAntModalOpen(false)
  }

  const handleDelete = async (tx: Transaction) => {
    if (!user || !householdId) return
    const ok = await confirmDialog({
      title: '¿Eliminar transacción?',
      text: `Se eliminará "${tx.description}" por ${formatCurrency(tx.amount, currency)}. Esta acción no se puede deshacer.`,
      confirmText: 'Sí, eliminar',
      icon: 'warning',
    })
    if (!ok) return
    await deleteTransaction({ householdId, userId: user.id }, tx.id)
    notifySuccess('Transacción eliminada', tx.description)
  }

  return (
    <div className="space-y-5">
      {/* Encabezado y acciones */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: 'var(--color-text-primary)' }}>Transacciones</h2>
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Ingresos, gastos, abonos a deudas y gastos hormiga (offline-first)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAntModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors hover:bg-rose-500/25"
            style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}
          >
            <Coffee className="h-4 w-4" />+ Hormiga
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            Nueva transacción
          </button>
        </div>
      </div>

      {/* Resumen rápido */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>Ingresos</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-emerald)' }}>
            {formatCurrency(totals.income, currency)}
          </p>
        </div>
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>Gastos y abonos</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-rose)' }}>
            {formatCurrency(totals.expense, currency)}
          </p>
        </div>
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>Balance filtro</p>
          <p
            className="mt-1 text-lg font-bold"
            style={{ color: totals.net >= 0 ? 'var(--color-text-primary)' : 'var(--color-rose)' }}
          >
            {formatCurrency(totals.net, currency)}
          </p>
        </div>
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
          <p className="text-[11px] font-medium" style={{ color: 'var(--color-text-tertiary)' }}>Fuga hormiga</p>
          <p className="mt-1 text-lg font-bold" style={{ color: 'var(--color-amber)' }}>
            {formatCurrency(totals.ant, currency)}
          </p>
        </div>
      </div>

      {/* Barra de filtros + Exportar */}
      <div className="rounded-2xl border p-3.5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--color-text-muted)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por descripción, categoría o deuda..."
              className="w-full rounded-xl border py-2 pr-3 pl-10 text-xs placeholder-slate-500 focus:border-emerald-500 focus:outline-none input"
              style={{ paddingLeft: '2.4rem' }}
            />
          </div>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | TransactionType)}
            className="w-full rounded-xl border px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none select"
          >
            <option value="all">Todos los tipos</option>
            <option value="income">Ingresos</option>
            <option value="expense">Gastos</option>
            <option value="debt_payment">Abonos a deuda</option>
          </select>

          <select
            value={filterMember}
            onChange={(e) => setFilterMember(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none select"
          >
            <option value="all">Todos los titulares</option>
            <option value="shared">Compartido</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t pt-3" style={{ borderColor: 'var(--color-border-primary)' }}>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="text-[11px] font-semibold"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              Fondos:
            </span>
            {FUND_OPTIONS.map((fund) => {
              const checked = selectedFunds[fund.id]
              return (
                <label
                  key={fund.id}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors select-none"
                  style={{
                    borderColor: checked
                      ? fund.id === 'prima'
                        ? 'var(--color-amber-light)'
                        : 'var(--color-emerald-light)'
                      : 'var(--color-border-primary)',
                    backgroundColor: checked
                      ? fund.id === 'prima'
                        ? 'var(--color-amber-bg)'
                        : 'var(--color-emerald-bg)'
                      : 'var(--color-bg-tertiary)',
                    color: checked
                      ? fund.id === 'prima'
                        ? 'var(--color-amber-text)'
                        : 'var(--color-emerald-text)'
                      : 'var(--color-text-tertiary)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleFund(fund.id)}
                    className={`h-3.5 w-3.5 rounded ${
                      fund.id === 'prima' ? 'accent-amber-500' : 'accent-emerald-500'
                    }`}
                  />
                  <span>{fund.label}</span>
                </label>
              )
            })}

            <button
              type="button"
              onClick={() => setOnlyAnt((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors"
              style={{
                borderColor: onlyAnt ? 'var(--color-amber-light)' : 'var(--color-border-primary)',
                backgroundColor: onlyAnt ? 'var(--color-amber-bg)' : 'var(--color-bg-secondary)',
                color: onlyAnt ? 'var(--color-amber-text)' : 'var(--color-text-tertiary)',
              }}
            >
              <Filter className="h-3.5 w-3.5" />
              Solo gastos hormiga
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() =>
                exportTransactionsToCsv({
                  transactions: filtered,
                  categories,
                  members,
                  debts,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40"
              style={{ borderColor: 'var(--color-border-secondary)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-tertiary)' }}
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() =>
                exportTransactionsToJson({
                  transactions: filtered,
                  categories,
                  members,
                  debts,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40"
              style={{ borderColor: 'var(--color-border-secondary)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-tertiary)' }}
            >
              <FileJson className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>
        </div>
      </div>

      {/* Lista de transacciones */}
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed p-8 text-center" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}>
            <p className="text-sm font-medium" style={{ color: 'var(--color-text-secondary)' }}>
              No hay transacciones con los filtros actuales
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Registra tu primer ingreso, gasto o abono a deuda con el botón superior.
            </p>
          </div>
        ) : (
          filtered.map((tx) => {
            const cat = tx.category_id ? categoryMap.get(tx.category_id) : undefined
            const member = tx.member_id ? memberMap.get(tx.member_id) : undefined
            const debt = tx.debt_id ? debtMap.get(tx.debt_id) : undefined
            const Icon = cat
              ? getCategoryIcon(cat.icon)
              : tx.type === 'debt_payment'
                ? CreditCard
                : tx.type === 'income'
                  ? ArrowDownLeft
                  : ArrowUpRight

            return (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-card)',
                }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: `${cat?.color ?? (tx.type === 'income' ? '#10b981' : '#f43f5e')}20`,
                      color: cat?.color ?? (tx.type === 'income' ? '#34d399' : '#fb7185'),
                    }}
                  >
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                        {tx.description || cat?.name || 'Movimiento'}
                      </p>
                      {tx.fund_type === 'prima' && (
                        <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: 'var(--color-amber-bg)', color: 'var(--color-amber-text)' }}>
                          <Sparkles className="h-2.5 w-2.5" />
                          Prima
                        </span>
                      )}
                      {tx.is_ant_expense && (
                        <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}>
                          <Coffee className="h-2.5 w-2.5" />
                          Hormiga
                        </span>
                      )}
                      {debt && (
                        <span className="rounded-md px-1.5 py-0.5 text-[10px] font-medium" style={{ backgroundColor: 'var(--color-indigo-bg)', color: 'var(--color-indigo-text)' }}>
                          Deuda: {debt.name} ·{' '}
                          {tx.debt_payment_type === 'capital' ? 'Capital' : 'Cuota'}
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                      <span>{formatShortDate(tx.transaction_date)}</span>
                      {cat && <span>• {cat.name}</span>}
                      <span>• {member ? member.name : 'Compartido'}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className="text-sm font-bold tabular-nums"
                    style={{ color: tx.type === 'income' ? 'var(--color-emerald)' : 'var(--color-rose)' }}
                  >
                    {tx.type === 'income' ? '+' : '-'}
                    {formatCurrency(tx.amount, currency)}
                  </span>

                  <button
                    type="button"
                    onClick={() => openEditModal(tx)}
                    aria-label="Editar"
                    className="rounded-lg p-1.5 hover:bg-slate-800 hover:text-white"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(tx)}
                    aria-label="Eliminar"
                    className="rounded-lg p-1.5 hover:bg-rose-500/15"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Modal Crear / Editar Transacción */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-5 shadow-2xl" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
                {form.id ? 'Editar transacción' : 'Nueva transacción'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 hover:bg-slate-800 hover:text-white"
                style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              {/* Tipo */}
              <div className="grid grid-cols-3 gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--color-bg-secondary)' }}>
                {(
                  [
                    { id: 'expense', label: 'Gasto' },
                    { id: 'income', label: 'Ingreso' },
                    { id: 'debt_payment', label: 'Abono deuda' },
                  ] as const
                ).map((item) => {
                  const typeColors = {
                    income: { active: 'bg-emerald-500 text-slate-950', inactive: 'text-slate-400 hover:text-white' },
                    expense: { active: 'bg-rose-500 text-white', inactive: 'text-slate-400 hover:text-white' },
                    debt_payment: { active: 'bg-indigo-500 text-white', inactive: 'text-slate-400 hover:text-white' },
                  };
                  const colors = typeColors[item.id as keyof typeof typeColors];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          type: item.id,
                          category_id: '',
                          debt_id: item.id === 'debt_payment' ? prev.debt_id : '',
                        }))
                      }
                      className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                        form.type === item.id ? colors.active : colors.inactive
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Monto ({currency})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={form.amount}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, amount: e.target.value }))
                    }
                    placeholder="Ej. 150000"
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Fecha</label>
                  <input
                    type="date"
                    required
                    value={form.transaction_date}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        transaction_date: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Descripción
                </label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Ej. Pago arriendo, Quincena, Abono NuBank..."
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Fondo</label>
                  <select
                    value={form.fund_type}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        fund_type: e.target.value as FundType,
                      }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none select"
                  >
                    <option value="salary">Salario mensual</option>
                    <option value="prima">Prima de servicios</option>
                    <option value="extra">Ingreso / Fondo extra</option>
                  </select>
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
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none select"
                  >
                    <option value="">Compartido / General</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {form.fund_type === 'prima' && (
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Periodo de prima (ej. 2026-S2)
                  </label>
                  <input
                    type="text"
                    value={form.prima_period}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, prima_period: e.target.value }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  />
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Categoría
                  </label>
                  <select
                    value={form.category_id}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, category_id: e.target.value }))
                    }
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none select"
                  >
                    <option value="">Sin categoría</option>
                    {availableCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {form.type === 'debt_payment' && (
                  <div>
                    <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                      Deuda a abonar
                    </label>
                    <select
                      required
                      value={form.debt_id}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, debt_id: e.target.value }))
                      }
                      className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none select"
                    >
                      <option value="">Selecciona una deuda</option>
                      {debts
                        .filter((d) => d.status !== 'paid' || d.id === form.debt_id)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({formatCurrency(d.remaining_balance, currency)})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              {form.type === 'debt_payment' && (
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Destino del abono
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, debt_payment_type: 'installment' }))
                      }
                      className="rounded-xl border px-3 py-2 text-left text-xs transition-colors"
                      style={{
                        borderColor:
                          form.debt_payment_type === 'installment'
                            ? 'var(--color-emerald)'
                            : 'var(--color-border-primary)',
                        backgroundColor:
                          form.debt_payment_type === 'installment'
                            ? 'var(--color-emerald-bg)'
                            : 'var(--color-bg-tertiary)',
                        color:
                          form.debt_payment_type === 'installment'
                            ? 'var(--color-emerald-text)'
                            : 'var(--color-text-secondary)',
                      }}
                    >
                      <span className="block font-semibold">Abono a la cuota</span>
                      <span className="text-[10px] opacity-80">
                        Descuenta la cuota mínima del mes
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, debt_payment_type: 'capital' }))
                      }
                      className="rounded-xl border px-3 py-2 text-left text-xs transition-colors"
                      style={{
                        borderColor:
                          form.debt_payment_type === 'capital'
                            ? 'var(--color-cyan)'
                            : 'var(--color-border-primary)',
                        backgroundColor:
                          form.debt_payment_type === 'capital'
                            ? 'var(--color-cyan-bg)'
                            : 'var(--color-bg-tertiary)',
                        color:
                          form.debt_payment_type === 'capital'
                            ? 'var(--color-cyan-text)'
                            : 'var(--color-text-secondary)',
                      }}
                    >
                      <span className="block font-semibold">Abono a capital</span>
                      <span className="text-[10px] opacity-80">
                        Baja saldo sin afectar la cuota del mes
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {form.type === 'expense' && (
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-tertiary)' }}>
                  <input
                    type="checkbox"
                    checked={form.is_ant_expense}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        is_ant_expense: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded accent-rose-500"
                  />
                  Marcar como gasto hormiga (pequeño gasto recurrente no esencial)
                </label>
              )}

              {formError && (
                <p className="rounded-xl border px-3 py-2 text-xs" style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}>
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border px-4 py-2 text-xs font-medium hover:bg-slate-800"
                  style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {saving ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal ultra-rápido de Gasto Hormiga */}
      {antModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border p-5 shadow-2xl" style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Coffee className="h-5 w-5" style={{ color: 'var(--color-rose)' }} />
                <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
                  Registro rápido: Gasto Hormiga
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAntModalOpen(false)}
                className="rounded-lg p-1 hover:bg-slate-800"
                style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 flex flex-wrap gap-1.5">
              {ANT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setAntDesc(preset.label)
                    setAntAmount(String(preset.amount))
                  }}
                  className="rounded-lg border px-2.5 py-1 text-xs hover:text-white"
                  style={{ borderColor: 'var(--color-border-secondary)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  {preset.label} ({formatCurrency(preset.amount, currency)})
                </button>
              ))}
            </div>

            <form onSubmit={handleQuickAntSave} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Concepto
                </label>
                <input
                  type="text"
                  required
                  value={antDesc}
                  onChange={(e) => setAntDesc(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Monto ({currency})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={antAmount}
                    onChange={(e) => setAntAmount(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Titular
                  </label>
                  <select
                    value={antMember}
                    onChange={(e) => setAntMember(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-rose-500 focus:outline-none select"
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

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAntModalOpen(false)}
                  className="rounded-xl border px-4 py-2 text-xs"
                  style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400"
                >
                  Registrar gasto hormiga
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
