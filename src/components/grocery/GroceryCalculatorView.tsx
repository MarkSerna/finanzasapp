import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Store,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { db } from '../../lib/db'
import {
  buildPriceComparisons,
  deleteGroceryTrip,
  finalizeGroceryAccount,
  normalizeProductName,
  type DraftCartItem,
} from '../../services/groceryService'
import type { CurrencyCode, FundType } from '../../types/database'
import { confirmDialog, notifySuccess } from '../../utils/alerts'
import { formatCurrency } from '../../utils/currency'
import { formatShortDate, getTodayIso } from '../../utils/dates'

type SubTab = 'calculator' | 'comparator' | 'history'

const STORE_PRESETS = ['D1', 'Ara', 'Éxito', 'Olímpica', 'Jumbo', 'Plaza']
const DRAFT_STORAGE_KEY = 'finanzas-grocery-draft-v1'
const CUSTOM_STORES_STORAGE_KEY = 'finanzas-grocery-custom-stores-v1'

interface StoredDraft {
  storeName: string
  items: DraftCartItem[]
}

function loadCustomStores(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_STORES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : []
  } catch {
    return []
  }
}

function loadDraft(): StoredDraft {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return { storeName: 'D1', items: [] }
    const parsed = JSON.parse(raw) as Partial<StoredDraft>
    return {
      storeName: typeof parsed.storeName === 'string' ? parsed.storeName : 'D1',
      items: Array.isArray(parsed.items) ? parsed.items : [],
    }
  } catch {
    return { storeName: 'D1', items: [] }
  }
}

export function GroceryCalculatorView() {
  const { user, profile, householdId } = useAuth()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const [subTab, setSubTab] = useState<SubTab>('calculator')

  // Borrador persistente del carrito
  const initialDraft = useMemo(() => loadDraft(), [])
  const [storeName, setStoreName] = useState(initialDraft.storeName)
  const [cart, setCart] = useState<DraftCartItem[]>(initialDraft.items)
  const [customStores, setCustomStores] = useState<string[]>(() =>
    loadCustomStores(),
  )
  const [addingStore, setAddingStore] = useState(false)
  const [newStoreInput, setNewStoreInput] = useState('')

  // Entrada rápida de producto
  const [productInput, setProductInput] = useState('')
  const [qtyInput, setQtyInput] = useState('1')
  const [priceInput, setPriceInput] = useState('')

  // Modal de cierre de cuenta
  const [finishOpen, setFinishOpen] = useState(false)
  const [saveHistory, setSaveHistory] = useState(true)
  const [registerAsExpense, setRegisterAsExpense] = useState(true)
  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [selectedFund, setSelectedFund] = useState<FundType>('salary')
  const [finishing, setFinishing] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  // Filtros del comparador e historial
  const [compareSearch, setCompareSearch] = useState('')
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null)
  const [expandedTripId, setExpandedTripId] = useState<string | null>(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ storeName, items: cart }),
      )
    } catch {
      // ignorar si localStorage no está disponible
    }
  }, [storeName, cart])

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CUSTOM_STORES_STORAGE_KEY,
        JSON.stringify(customStores),
      )
    } catch {
      // ignorar
    }
  }, [customStores])

  const trips =
    useLiveQuery(
      () =>
        householdId
          ? db.grocery_trips
              .where('household_id')
              .equals(householdId)
              .reverse()
              .sortBy('trip_date')
          : [],
      [householdId],
      [],
    ) ?? []

  const items =
    useLiveQuery(
      () =>
        householdId
          ? db.grocery_items.where('household_id').equals(householdId).toArray()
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
          ? db.household_members
              .where('household_id')
              .equals(householdId)
              .sortBy('name')
          : [],
      [householdId],
      [],
    ) ?? []

  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1
  const currentMonthPrefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}`

  const budgets =
    useLiveQuery(
      () =>
        householdId
          ? db.budgets
              .where('[household_id+year+month]')
              .equals([householdId, currentYear, currentMonth])
              .toArray()
          : [],
      [householdId, currentYear, currentMonth],
      [],
    ) ?? []

  const monthExpenses =
    useLiveQuery(
      () =>
        householdId
          ? db.transactions
              .where('household_id')
              .equals(householdId)
              .filter(
                (t) =>
                  t.type !== 'income' &&
                  t.transaction_date.startsWith(currentMonthPrefix),
              )
              .toArray()
          : [],
      [householdId, currentMonthPrefix],
      [],
    ) ?? []

  const mercadoCategory = useMemo(
    () =>
      categories.find(
        (c) =>
          c.type === 'expense' && c.name.toLowerCase().includes('mercado'),
      ),
    [categories],
  )

  const mercadoBudgetInfo = useMemo(() => {
    if (!mercadoCategory) return null
    const budget = budgets.find((b) => b.category_id === mercadoCategory.id)
    if (!budget) return null
    const spentBeforeCart = monthExpenses
      .filter((tx) => tx.category_id === mercadoCategory.id)
      .reduce((acc, tx) => acc + tx.amount, 0)
    return {
      limit: budget.limit_amount,
      spentBeforeCart,
    }
  }, [mercadoCategory, budgets, monthExpenses])

  const comparisons = useMemo(
    () => buildPriceComparisons(trips, items),
    [trips, items],
  )

  const comparisonByNormalized = useMemo(
    () => new Map(comparisons.map((c) => [c.normalizedName, c])),
    [comparisons],
  )

  // Sugerencia en vivo mientras escribe el nombre del producto
  const liveProductMatch = useMemo(() => {
    const norm = normalizeProductName(productInput)
    if (!norm) return null
    const exact = comparisonByNormalized.get(norm)
    if (exact) return exact
    return comparisons.find((c) => c.normalizedName.includes(norm)) ?? null
  }, [productInput, comparisonByNormalized, comparisons])

  const cartTotal = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity * item.unit_price, 0),
    [cart],
  )

  const totalUnits = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart],
  )

  const filteredComparisons = useMemo(() => {
    const q = normalizeProductName(compareSearch)
    if (!q) return comparisons
    return comparisons.filter(
      (c) =>
        c.normalizedName.includes(q) ||
        normalizeProductName(c.bestStore).includes(q) ||
        normalizeProductName(c.latestStore).includes(q),
    )
  }, [comparisons, compareSearch])

  const itemsByTrip = useMemo(() => {
    const map = new Map<string, typeof items>()
    for (const item of items) {
      const list = map.get(item.trip_id)
      if (list) list.push(item)
      else map.set(item.trip_id, [item])
    }
    return map
  }, [items])

  const allStores = useMemo(() => {
    const seen = new Set<string>()
    const list: string[] = []
    const addUnique = (name: string) => {
      const clean = name.trim()
      if (!clean) return
      const key = normalizeProductName(clean)
      if (!seen.has(key)) {
        seen.add(key)
        list.push(clean)
      }
    }
    for (const s of STORE_PRESETS) addUnique(s)
    for (const s of customStores) addUnique(s)
    for (const t of trips) addUnique(t.store_name)
    return list
  }, [customStores, trips])

  const handleAddCustomStore = () => {
    const clean = newStoreInput.trim()
    if (!clean) return
    const exists = allStores.some(
      (s) => normalizeProductName(s) === normalizeProductName(clean),
    )
    if (!exists) {
      setCustomStores((prev) => [...prev, clean])
    }
    setStoreName(clean)
    setNewStoreInput('')
    setAddingStore(false)
  }

  const handleRemoveCustomStore = (name: string) => {
    setCustomStores((prev) =>
      prev.filter((s) => normalizeProductName(s) !== normalizeProductName(name)),
    )
    if (normalizeProductName(storeName) === normalizeProductName(name)) {
      setStoreName(STORE_PRESETS[0])
    }
  }

  const handleAddItem = (e: FormEvent) => {
    e.preventDefault()
    const cleanName = productInput.trim()
    const qty = Number(qtyInput || 1)
    const unitPrice = Number(priceInput)

    if (!cleanName || !Number.isFinite(qty) || qty <= 0) return
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return

    setCart((prev) => [
      {
        id: crypto.randomUUID(),
        product_name: cleanName,
        quantity: qty,
        unit_price: unitPrice,
      },
      ...prev,
    ])
    setProductInput('')
    setQtyInput('1')
    setPriceInput('')
  }

  const adjustQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.id === id
            ? { ...item, quantity: Math.max(0, Number((item.quantity + delta).toFixed(2))) }
            : item,
        )
        .filter((item) => item.quantity > 0),
    )
  }

  const removeItem = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id))
  }

  const handleDiscardCart = () => {
    setCart([])
    setFinishOpen(false)
    setToast('Cuenta descartada sin guardar.')
    window.setTimeout(() => setToast(null), 3000)
  }

  const handleConfirmFinish = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId) return

    if (!saveHistory && !registerAsExpense) {
      handleDiscardCart()
      return
    }

    setFinishing(true)
    try {
      await finalizeGroceryAccount(
        { householdId, userId: user.id },
        {
          storeName,
          tripDate: getTodayIso(),
          items: cart,
          saveHistory,
          registerAsExpense,
          memberId: selectedMemberId || null,
          categoryId: mercadoCategory?.id ?? null,
          fundType: selectedFund,
        },
      )
      setCart([])
      setFinishOpen(false)
      setToast(
        saveHistory && registerAsExpense
          ? 'Mercado guardado para comparar precios y registrado en Transacciones.'
          : saveHistory
            ? 'Cuenta guardada en el historial para comparar precios.'
            : 'Gasto total registrado en Transacciones.',
      )
      window.setTimeout(() => setToast(null), 4000)
    } finally {
      setFinishing(false)
    }
  }

  const typedPriceNum = Number(priceInput)
  const liveDiffPct =
    liveProductMatch &&
    priceInput !== '' &&
    Number.isFinite(typedPriceNum) &&
    typedPriceNum > 0 &&
    liveProductMatch.latestPrice > 0
      ? ((typedPriceNum - liveProductMatch.latestPrice) /
          liveProductMatch.latestPrice) *
        100
      : null

  return (
    <div className="space-y-5">
      {/* Encabezado y sub-pestañas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            className="text-xl font-bold"
            style={{ color: 'var(--color-text-primary)' }}
          >
            Calculadora de Mercado
          </h2>
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Suma productos en el pasillo, decide si guardar la cuenta y compara precios históricos
          </p>
        </div>

        <div
          className="flex rounded-xl border p-1 text-xs"
          style={{
            borderColor: 'var(--color-border-primary)',
            backgroundColor: 'var(--color-bg-secondary)',
          }}
        >
          {(
            [
              { id: 'calculator', label: 'Calculadora', icon: Calculator },
              { id: 'comparator', label: `Comparar (${comparisons.length})`, icon: TrendingDown },
              { id: 'history', label: `Historial (${trips.length})`, icon: History },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon
            const active = subTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors"
                style={{
                  backgroundColor: active
                    ? 'var(--color-emerald-bg)'
                    : 'transparent',
                  color: active
                    ? 'var(--color-emerald-text)'
                    : 'var(--color-text-tertiary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {toast && (
        <div
          className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
          style={{
            borderColor: 'var(--color-emerald-light)',
            backgroundColor: 'var(--color-emerald-bg)',
            color: 'var(--color-emerald-text)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 1: CALCULADORA DE CARRITO EN VIVO                                */}
      {/* ==================================================================== */}
      {subTab === 'calculator' && (
        <div className="space-y-4">
          {/* Tarjeta resumen del carrito + presupuesto de Mercado */}
          <section
            className="rounded-2xl border p-4 sm:p-5"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p
                  className="text-xs font-medium"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Total acumulado en carrito ({totalUnits}{' '}
                  {totalUnits === 1 ? 'unidad' : 'unidades'})
                </p>
                <p
                  className="mt-1 text-3xl font-extrabold tabular-nums"
                  style={{ color: 'var(--color-emerald)' }}
                >
                  {formatCurrency(cartTotal, currency)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setFinishOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                  >
                    <Receipt className="h-4 w-4" />
                    Terminar cuenta
                  </button>
                )}
              </div>
            </div>

            {/* Barra de presupuesto mensual de Mercado en vivo */}
            {mercadoBudgetInfo && (
              <div
                className="mt-4 rounded-xl border p-3"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                }}
              >
                {(() => {
                  const projected = mercadoBudgetInfo.spentBeforeCart + cartTotal
                  const pct =
                    mercadoBudgetInfo.limit > 0
                      ? (projected / mercadoBudgetInfo.limit) * 100
                      : 0
                  const remaining = mercadoBudgetInfo.limit - projected
                  return (
                    <>
                      <div className="mb-1.5 flex flex-wrap justify-between gap-2 text-[11px]">
                        <span style={{ color: 'var(--color-text-secondary)' }}>
                          Presupuesto Mercado del mes:{' '}
                          <strong>
                            {formatCurrency(projected, currency)}
                          </strong>{' '}
                          / {formatCurrency(mercadoBudgetInfo.limit, currency)}
                        </span>
                        <span
                          className="font-semibold"
                          style={{
                            color:
                              remaining < 0
                                ? 'var(--color-rose-text)'
                                : pct >= 80
                                  ? 'var(--color-amber-text)'
                                  : 'var(--color-emerald-text)',
                          }}
                        >
                          {remaining >= 0
                            ? `Te quedan ${formatCurrency(remaining, currency)}`
                            : `Excedido por ${formatCurrency(Math.abs(remaining), currency)}`}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-500/20">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct > 100
                              ? 'bg-rose-500'
                              : pct >= 80
                                ? 'bg-amber-400'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </>
                  )
                })()}
              </div>
            )}

            {/* Selector rápido de tienda + botón Añadir otra tienda */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1 text-xs font-medium"
                style={{ color: 'var(--color-text-tertiary)' }}
              >
                <Store className="h-3.5 w-3.5" />
                Tienda:
              </span>
              {allStores.map((preset) => {
                const isSelected =
                  normalizeProductName(storeName) === normalizeProductName(preset)
                const isCustom = customStores.some(
                  (c) => normalizeProductName(c) === normalizeProductName(preset),
                )
                return (
                  <div
                    key={preset}
                    className="inline-flex items-center rounded-lg border text-[11px] font-semibold transition-colors"
                    style={{
                      borderColor: isSelected
                        ? 'var(--color-emerald)'
                        : 'var(--color-border-primary)',
                      backgroundColor: isSelected
                        ? 'var(--color-emerald-bg)'
                        : 'var(--color-bg-tertiary)',
                      color: isSelected
                        ? 'var(--color-emerald-text)'
                        : 'var(--color-text-secondary)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setStoreName(preset)}
                      className="px-2.5 py-1"
                    >
                      {preset}
                    </button>
                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomStore(preset)}
                        aria-label={`Quitar ${preset}`}
                        className="pr-1.5 opacity-60 hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )
              })}

              {addingStore ? (
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    value={newStoreInput}
                    onChange={(e) => setNewStoreInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleAddCustomStore()
                      } else if (e.key === 'Escape') {
                        setAddingStore(false)
                        setNewStoreInput('')
                      }
                    }}
                    placeholder="Nombre de la tienda..."
                    className="w-36 rounded-lg border px-2.5 py-1 text-xs focus:border-emerald-500 focus:outline-none"
                    style={{
                      borderColor: 'var(--color-emerald)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomStore}
                    disabled={!newStoreInput.trim()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    Añadir
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingStore(false)
                      setNewStoreInput('')
                    }}
                    aria-label="Cancelar"
                    className="rounded-lg p-1"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingStore(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed px-2.5 py-1 text-[11px] font-semibold transition-colors"
                  style={{
                    borderColor: 'var(--color-emerald)',
                    color: 'var(--color-emerald-text)',
                    backgroundColor: 'var(--color-emerald-bg)',
                  }}
                >
                  <Plus className="h-3 w-3" />
                  Otra tienda
                </button>
              )}
            </div>
          </section>

          {/* Formulario rápido de agregar producto */}
          <section
            className="rounded-2xl border p-4"
            style={{
              borderColor: 'var(--color-border-primary)',
              backgroundColor: 'var(--color-bg-secondary)',
            }}
          >
            <form onSubmit={handleAddItem} className="space-y-3">
              <div className="grid gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label
                    className="mb-1 block text-[11px] font-medium"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Producto
                  </label>
                  <input
                    type="text"
                    required
                    list="grocery-product-suggestions"
                    value={productInput}
                    onChange={(e) => setProductInput(e.target.value)}
                    placeholder="Ej. Arroz 1kg, Huevos x30, Leche..."
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-tertiary)',
                      color: 'var(--color-text-primary)',
                    }}
                  />
                  <datalist id="grocery-product-suggestions">
                    {comparisons.map((c) => (
                      <option key={c.normalizedName} value={c.displayName} />
                    ))}
                  </datalist>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:col-span-4">
                  <div>
                    <label
                      className="mb-1 block text-[11px] font-medium"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      Cant.
                    </label>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      required
                      value={qtyInput}
                      onChange={(e) => setQtyInput(e.target.value)}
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
                      className="mb-1 block text-[11px] font-medium"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      Valor ({currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      placeholder="Ej. 4500"
                      className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                      style={{
                        borderColor: 'var(--color-border-primary)',
                        backgroundColor: 'var(--color-bg-tertiary)',
                        color: 'var(--color-text-primary)',
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-end sm:col-span-2">
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                  >
                    <Plus className="h-4 w-4" />
                    Sumar
                  </button>
                </div>
              </div>

              {/* Referencia histórica en vivo del producto */}
              {liveProductMatch && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                  style={{
                    borderColor: 'var(--color-cyan-light)',
                    backgroundColor: 'var(--color-cyan-bg)',
                    color: 'var(--color-cyan-text)',
                  }}
                >
                  <span>
                    <strong>{liveProductMatch.displayName}:</strong> Último{' '}
                    <strong>
                      {formatCurrency(liveProductMatch.latestPrice, currency)}
                    </strong>{' '}
                    ({liveProductMatch.latestStore}) · Mejor precio:{' '}
                    <strong>
                      {formatCurrency(liveProductMatch.bestPrice, currency)}
                    </strong>{' '}
                    ({liveProductMatch.bestStore})
                  </span>

                  {liveDiffPct !== null && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor:
                          liveDiffPct <= 0
                            ? 'var(--color-emerald-bg)'
                            : 'var(--color-rose-bg)',
                        color:
                          liveDiffPct <= 0
                            ? 'var(--color-emerald-text)'
                            : 'var(--color-rose-text)',
                      }}
                    >
                      {liveDiffPct <= 0
                        ? `↓ ${Math.abs(liveDiffPct).toFixed(0)}% más barato`
                        : `↑ ${liveDiffPct.toFixed(0)}% más caro`}
                    </span>
                  )}
                </div>
              )}
            </form>
          </section>

          {/* Lista del carrito */}
          {cart.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed p-8 text-center"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
              }}
            >
              <ShoppingCart
                className="mx-auto mb-2 h-8 w-8 opacity-40"
                style={{ color: 'var(--color-text-tertiary)' }}
              />
              <p
                className="text-sm font-semibold"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Tu carrito está vacío
              </p>
              <p
                className="mt-1 text-xs"
                style={{ color: 'var(--color-text-muted)' }}
              >
                Agrega productos arriba para ir llevando la cuenta en vivo. Tu borrador se guarda automáticamente aunque cierres la app.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {cart.map((item) => {
                const subtotal = item.quantity * item.unit_price
                const hist = comparisonByNormalized.get(
                  normalizeProductName(item.product_name),
                )
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border p-3"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-secondary)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-sm font-semibold"
                        style={{ color: 'var(--color-text-primary)' }}
                      >
                        {item.product_name}
                      </p>
                      <p
                        className="text-[11px]"
                        style={{ color: 'var(--color-text-tertiary)' }}
                      >
                        {formatCurrency(item.unit_price, currency)} c/u
                        {hist && (
                          <span className="ml-2 opacity-80">
                            · Mejor: {formatCurrency(hist.bestPrice, currency)} (
                            {hist.bestStore})
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <div
                        className="flex items-center rounded-lg border"
                        style={{
                          borderColor: 'var(--color-border-primary)',
                          backgroundColor: 'var(--color-bg-tertiary)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, -1)}
                          className="p-1.5"
                          style={{ color: 'var(--color-text-secondary)' }}
                          aria-label="Restar cantidad"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span
                          className="min-w-7 text-center text-xs font-bold tabular-nums"
                          style={{ color: 'var(--color-text-primary)' }}
                        >
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, 1)}
                          className="p-1.5"
                          style={{ color: 'var(--color-text-secondary)' }}
                          aria-label="Sumar cantidad"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <span
                        className="min-w-20 text-right text-sm font-bold tabular-nums"
                        style={{ color: 'var(--color-text-primary)' }}
                      >
                        {formatCurrency(subtotal, currency)}
                      </span>

                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="rounded-lg p-1.5"
                        style={{ color: 'var(--color-rose-text)' }}
                        aria-label="Quitar producto"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: COMPARADOR DE PRECIOS                                         */}
      {/* ==================================================================== */}
      {subTab === 'comparator' && (
        <div className="space-y-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
              style={{ color: 'var(--color-text-muted)' }}
            />
            <input
              type="text"
              value={compareSearch}
              onChange={(e) => setCompareSearch(e.target.value)}
              placeholder="Buscar producto o tienda (ej. Arroz, Huevos, D1, Ara)..."
              className="w-full rounded-xl border py-2.5 pr-3 pl-10 text-xs focus:border-emerald-500 focus:outline-none"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
                color: 'var(--color-text-primary)',
              }}
            />
          </div>

          {filteredComparisons.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed p-8 text-center text-xs"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
                color: 'var(--color-text-muted)',
              }}
            >
              Aún no hay precios guardados para comparar. Cuando termines una cuenta en la Calculadora, elige <strong>Guardar para comparar precios</strong>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredComparisons.map((prod) => {
                const isExpanded = expandedProduct === prod.normalizedName
                return (
                  <div
                    key={prod.normalizedName}
                    className="rounded-2xl border p-4"
                    style={{
                      borderColor: 'var(--color-border-primary)',
                      backgroundColor: 'var(--color-bg-secondary)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedProduct(isExpanded ? null : prod.normalizedName)
                      }
                      className="flex w-full items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3
                            className="text-sm font-bold"
                            style={{ color: 'var(--color-text-primary)' }}
                          >
                            {prod.displayName}
                          </h3>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: 'var(--color-bg-tertiary)',
                              color: 'var(--color-text-tertiary)',
                            }}
                          >
                            {prod.purchaseCount}{' '}
                            {prod.purchaseCount === 1 ? 'registro' : 'registros'}
                          </span>
                          {prod.variationPct !== null && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor:
                                  prod.variationPct <= 0
                                    ? 'var(--color-emerald-bg)'
                                    : 'var(--color-rose-bg)',
                                color:
                                  prod.variationPct <= 0
                                    ? 'var(--color-emerald-text)'
                                    : 'var(--color-rose-text)',
                              }}
                            >
                              {prod.variationPct <= 0 ? (
                                <TrendingDown className="h-3 w-3" />
                              ) : (
                                <TrendingUp className="h-3 w-3" />
                              )}
                              {prod.variationPct > 0 ? '+' : ''}
                              {prod.variationPct.toFixed(1)}%
                            </span>
                          )}
                        </div>

                        <div
                          className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs"
                          style={{ color: 'var(--color-text-secondary)' }}
                        >
                          <span>
                            Mejor precio:{' '}
                            <strong style={{ color: 'var(--color-emerald)' }}>
                              {formatCurrency(prod.bestPrice, currency)}
                            </strong>{' '}
                            en <strong>{prod.bestStore}</strong>
                          </span>
                          <span>
                            Último:{' '}
                            <strong>
                              {formatCurrency(prod.latestPrice, currency)}
                            </strong>{' '}
                            ({prod.latestStore} · {formatShortDate(prod.latestDate)})
                          </span>
                        </div>
                      </div>

                      {isExpanded ? (
                        <ChevronUp
                          className="h-4 w-4 shrink-0"
                          style={{ color: 'var(--color-text-muted)' }}
                        />
                      ) : (
                        <ChevronDown
                          className="h-4 w-4 shrink-0"
                          style={{ color: 'var(--color-text-muted)' }}
                        />
                      )}
                    </button>

                    {isExpanded && (
                      <div
                        className="mt-3 space-y-1.5 border-t pt-3"
                        style={{ borderColor: 'var(--color-border-primary)' }}
                      >
                        {prod.history.map((entry) => (
                          <div
                            key={entry.itemId}
                            className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs"
                            style={{ backgroundColor: 'var(--color-bg-tertiary)' }}
                          >
                            <span style={{ color: 'var(--color-text-secondary)' }}>
                              {formatShortDate(entry.tripDate)} ·{' '}
                              <strong>{entry.storeName}</strong> (x{entry.quantity})
                            </span>
                            <span
                              className="font-bold tabular-nums"
                              style={{ color: 'var(--color-text-primary)' }}
                            >
                              {formatCurrency(entry.unitPrice, currency)} c/u
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: HISTORIAL DE CUENTAS GUARDADAS                                */}
      {/* ==================================================================== */}
      {subTab === 'history' && (
        <div className="space-y-3">
          {trips.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed p-8 text-center text-xs"
              style={{
                borderColor: 'var(--color-border-primary)',
                backgroundColor: 'var(--color-bg-secondary)',
                color: 'var(--color-text-muted)',
              }}
            >
              No tienes cuentas de mercado guardadas todavía.
            </div>
          ) : (
            trips.map((trip) => {
              const tripItems = itemsByTrip.get(trip.id) ?? []
              const expanded = expandedTripId === trip.id
              return (
                <div
                  key={trip.id}
                  className="rounded-2xl border p-4"
                  style={{
                    borderColor: 'var(--color-border-primary)',
                    backgroundColor: 'var(--color-bg-secondary)',
                  }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTripId(expanded ? null : trip.id)
                      }
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="text-sm font-bold"
                          style={{ color: 'var(--color-text-primary)' }}
                        >
                          {trip.store_name}
                        </span>
                        <span
                          className="text-xs"
                          style={{ color: 'var(--color-text-tertiary)' }}
                        >
                          {formatShortDate(trip.trip_date)} · {tripItems.length}{' '}
                          prod.
                        </span>
                        {trip.transaction_id && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: 'var(--color-emerald-bg)',
                              color: 'var(--color-emerald-text)',
                            }}
                          >
                            En Transacciones
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      <span
                        className="text-sm font-bold tabular-nums"
                        style={{ color: 'var(--color-text-primary)' }}
                      >
                        {formatCurrency(trip.total_amount, currency)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!user || !householdId) return
                          const ok = await confirmDialog({
                            title: '¿Eliminar cuenta de mercado?',
                            text: `Se borrará el registro de ${trip.store_name} (${formatShortDate(trip.trip_date)}) del historial y comparador de precios.`,
                            confirmText: 'Sí, eliminar',
                            icon: 'warning',
                          })
                          if (!ok) return
                          await deleteGroceryTrip(
                            { householdId, userId: user.id },
                            trip.id,
                          )
                          notifySuccess('Cuenta eliminada', trip.store_name)
                        }}
                        className="rounded-lg p-1.5"
                        style={{ color: 'var(--color-rose-text)' }}
                        aria-label="Eliminar cuenta"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {expanded && tripItems.length > 0 && (
                    <div
                      className="mt-3 space-y-1.5 border-t pt-3"
                      style={{ borderColor: 'var(--color-border-primary)' }}
                    >
                      {tripItems.map((it) => (
                        <div
                          key={it.id}
                          className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs"
                          style={{ backgroundColor: 'var(--color-bg-tertiary)' }}
                        >
                          <span style={{ color: 'var(--color-text-secondary)' }}>
                            {it.product_name}{' '}
                            <span className="opacity-70">
                              (x{it.quantity} ·{' '}
                              {formatCurrency(it.unit_price, currency)})
                            </span>
                          </span>
                          <span
                            className="font-semibold tabular-nums"
                            style={{ color: 'var(--color-text-primary)' }}
                          >
                            {formatCurrency(it.total_price, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: TERMINAR CUENTA (DECIDIR SI GUARDAR / REGISTRAR / DESCARTAR)  */}
      {/* ==================================================================== */}
      {finishOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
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
                Terminar cuenta ({storeName || 'Supermercado'})
              </h3>
              <button
                type="button"
                onClick={() => setFinishOpen(false)}
                className="rounded-lg p-1"
                style={{ color: 'var(--color-text-muted)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p
              className="mb-4 text-xs"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              Total de la cuenta ({cart.length} productos):{' '}
              <strong
                className="text-base"
                style={{ color: 'var(--color-emerald)' }}
              >
                {formatCurrency(cartTotal, currency)}
              </strong>
            </p>

            <form onSubmit={handleConfirmFinish} className="space-y-3">
              <label
                className="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-primary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={saveHistory}
                  onChange={(e) => setSaveHistory(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-emerald-500"
                />
                <span>
                  <strong>Guardar cuenta para comparar precios</strong>
                  <span
                    className="mt-0.5 block text-[11px]"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Guarda cada producto y su valor en {storeName} para detectar subidas de precio o mejores ofertas después.
                  </span>
                </span>
              </label>

              <label
                className="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs"
                style={{
                  borderColor: 'var(--color-border-primary)',
                  backgroundColor: 'var(--color-bg-tertiary)',
                  color: 'var(--color-text-primary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={registerAsExpense}
                  onChange={(e) => setRegisterAsExpense(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-emerald-500"
                />
                <span>
                  <strong>Registrar total como gasto en Transacciones</strong>
                  <span
                    className="mt-0.5 block text-[11px]"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Descuenta {formatCurrency(cartTotal, currency)} de tu presupuesto de{' '}
                    {mercadoCategory?.name ?? 'gastos'} del mes.
                  </span>
                </span>
              </label>

              {registerAsExpense && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      className="mb-1 block text-[11px]"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      Titular
                    </label>
                    <select
                      value={selectedMemberId}
                      onChange={(e) => setSelectedMemberId(e.target.value)}
                      className="w-full rounded-xl border px-2.5 py-2 text-xs focus:outline-none"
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
                  <div>
                    <label
                      className="mb-1 block text-[11px]"
                      style={{ color: 'var(--color-text-tertiary)' }}
                    >
                      Fondo
                    </label>
                    <select
                      value={selectedFund}
                      onChange={(e) => setSelectedFund(e.target.value as FundType)}
                      className="w-full rounded-xl border px-2.5 py-2 text-xs focus:outline-none"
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
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                <button
                  type="button"
                  onClick={handleDiscardCart}
                  className="rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{
                    borderColor: 'var(--color-rose-light)',
                    backgroundColor: 'var(--color-rose-bg)',
                    color: 'var(--color-rose-text)',
                  }}
                >
                  Descartar sin guardar
                </button>

                <button
                  type="submit"
                  disabled={finishing}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {finishing
                    ? 'Guardando...'
                    : saveHistory || registerAsExpense
                      ? 'Confirmar y finalizar'
                      : 'Limpiar carrito'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
