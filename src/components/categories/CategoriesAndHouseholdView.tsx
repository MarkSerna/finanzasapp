import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Pencil,
  Plus,
  Settings,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { db } from '../../lib/db'
import {
  deleteCategory,
  deleteHouseholdMember,
  saveCategory,
  saveHouseholdMember,
} from '../../services/financeService'
import type {
  Category,
  CategoryType,
  CurrencyCode,
} from '../../types/database'
import { CURRENCY_CONFIGS } from '../../utils/currency'
import {
  CATEGORY_COLOR_PRESETS,
  CATEGORY_ICONS,
  getCategoryIcon,
} from '../../utils/icons'

import { SharedHouseholdPanel } from '../household/SharedHouseholdPanel'

export function CategoriesAndHouseholdView() {
  const { user, profile, householdId, updateCurrency } = useAuth()
  const { resolvedTheme: _resolvedTheme } = useTheme()
  const activeCurrency: CurrencyCode = profile?.currency ?? 'COP'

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

  // Estado categorías
  const [catTab, setCatTab] = useState<CategoryType>('expense')
  const [catModalOpen, setCatModalOpen] = useState(false)
  const [editingCatId, setEditingCatId] = useState<string | undefined>()
  const [catName, setCatName] = useState('')
  const [catColor, setCatColor] = useState('#10b981')
  const [catIcon, setCatIcon] = useState('tag')
  const [catType, setCatType] = useState<CategoryType>('expense')
  const [catEssential, setCatEssential] = useState(false)

  // Estado titulares
  const [memberName, setMemberName] = useState('')
  const [memberColor, setMemberColor] = useState('#10b981')

  const visibleCategories = categories.filter((c) => c.type === catTab)

  const openCreateCategory = () => {
    setEditingCatId(undefined)
    setCatName('')
    setCatColor('#10b981')
    setCatIcon('tag')
    setCatType(catTab)
    setCatEssential(false)
    setCatModalOpen(true)
  }

  const openEditCategory = (cat: Category) => {
    setEditingCatId(cat.id)
    setCatName(cat.name)
    setCatColor(cat.color)
    setCatIcon(cat.icon)
    setCatType(cat.type)
    setCatEssential(cat.is_essential)
    setCatModalOpen(true)
  }

  const handleSaveCategory = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !catName.trim()) return

    await saveCategory(
      { householdId, userId: user.id },
      {
        id: editingCatId,
        name: catName,
        color: catColor,
        icon: catIcon,
        type: catType,
        is_essential: catEssential,
      },
    )
    setCatModalOpen(false)
  }

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !householdId || !memberName.trim()) return

    await saveHouseholdMember(
      { householdId, userId: user.id },
      {
        name: memberName,
        color: memberColor,
      },
    )
    setMemberName('')
  }

  return (
    <div className="space-y-6">
      {/* SECCIÓN 0: HOGAR COMPARTIDO (INVITACIÓN / VINCULACIÓN) */}
      <SharedHouseholdPanel />

      {/* SECCIÓN 1: TITULARES DEL HOGAR */}
      <section className="rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
        <div className="mb-3 flex items-center gap-2">
          <Users className="h-5 w-5" style={{ color: 'var(--color-emerald)' }} />
          <h2 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}> 
            Titulares del Hogar (Presupuesto Familiar)
          </h2>
        </div>
        <p className="mb-4 text-xs" style={{ color: 'var(--color-text-tertiary)' }}> 
          Registra los miembros del hogar (ej. Pámela, Marco) para desglosar salarios, gastos, prima y deudas por titular.
        </p>

        <form onSubmit={handleAddMember} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            placeholder="Nombre del titular (ej. Pámela)"
            className="min-w-48 flex-1 rounded-xl border px-3 py-2 text-xs placeholder-slate-500 focus:border-emerald-500 focus:outline-none input"
          />
          <input
            type="color"
            value={memberColor}
            onChange={(e) => setMemberColor(e.target.value)}
            aria-label="Color del titular"
            className="h-9 w-11 cursor-pointer rounded-xl border p-1" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-input)' }}
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            Agregar titular
          </button>
        </form>

        <div className="mt-4 flex flex-wrap gap-2">
          {members.length === 0 ? (
            <p className="text-xs text-slate-500">
              Sin titulares aún. Todos los movimientos se registrarán como &quot;Compartido&quot;.
            </p>
          ) : (
            members.map((m) => (
              <div
                key={m.id}
                className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--color-border-secondary)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: m.color }}
                />
                <span className="font-medium">{m.name}</span>
                <button
                  type="button"
                  onClick={() =>
                    user &&
                    householdId &&
                    deleteHouseholdMember({ householdId, userId: user.id }, m.id)
                  }
                  className="ml-1 hover:text-rose-400" style={{ color: 'var(--color-text-muted)' }}
                  aria-label={`Eliminar ${m.name}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* SECCIÓN 2: CATEGORÍAS PERSONALIZADAS */}
      <section className="rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Tag className="h-5 w-5" style={{ color: 'var(--color-cyan)' }} />
            <h2 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}> 
              Categorías Personalizadas
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl p-1" style={{ backgroundColor: 'var(--color-bg-secondary)' }}>
              <button
                type="button"
                onClick={() => setCatTab('expense')}
                className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                  catTab === 'expense'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400'
                }`}
              >
                Gastos
              </button>
              <button
                type="button"
                onClick={() => setCatTab('income')}
                className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                  catTab === 'income'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400'
                }`}
              >
                Ingresos
              </button>
            </div>

            <button
              type="button"
              onClick={openCreateCategory}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Nueva
            </button>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {visibleCategories.map((cat) => {
            const Icon = getCategoryIcon(cat.icon)
            return (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-xl border p-3" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: `${cat.color}22`,
                      color: cat.color,
                    }}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}> 
                      {cat.name}
                    </p>
                    <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}> 
                      {cat.is_essential ? 'Esencial' : 'No esencial'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditCategory(cat)}
                    className="rounded-lg p-1.5 hover:bg-slate-800 hover:text-white" style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      user &&
                      householdId &&
                      deleteCategory({ householdId, userId: user.id }, cat.id)
                    }
                    className="rounded-lg p-1.5 hover:bg-rose-500/15" style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* SECCIÓN 3: MONEDA DEL PERFIL */}
      <section className="rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
        <div className="mb-3 flex items-center gap-2">
          <Settings className="h-5 w-5" style={{ color: 'var(--color-text-tertiary)' }} />
          <h2 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}> Moneda principal</h2>
        </div>
        <select
          value={activeCurrency}
          onChange={(e) => updateCurrency(e.target.value as CurrencyCode)}
          className="w-full max-w-xs rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none select"
        >
          {Object.values(CURRENCY_CONFIGS).map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
      </section>

      {/* Modal Crear / Editar Categoría */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-modal)' }}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--color-text-primary)' }}> 
                {editingCatId ? 'Editar categoría' : 'Nueva categoría'}
              </h3>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="rounded-lg p-1 hover:bg-slate-800" style={{ color: 'var(--color-text-tertiary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Nombre
                </label>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Ej. Mascotas, Gimnasio..."
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Tipo
                  </label>
                  <select
                    value={catType}
                    onChange={(e) => setCatType(e.target.value as CategoryType)}
                    className="w-full rounded-xl border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none input"
                  >
                    <option value="expense">Gasto</option>
                    <option value="income">Ingreso</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    Color hex
                  </label>
                  <input
                    type="color"
                    value={catColor}
                    onChange={(e) => setCatColor(e.target.value)}
                    className="h-9.5 w-full cursor-pointer rounded-xl border p-1" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-input)' }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setCatColor(hex)}
                    className={`h-6 w-6 rounded-full border-2 ${
                      catColor === hex ? 'border-white' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={hex}
                  />
                ))}
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-slate-400">
                  Ícono (Lucide React)
                </label>
                <div className="grid grid-cols-7 gap-1.5">
                  {CATEGORY_ICONS.map((opt) => {
                    const Icon = opt.icon
                    return (
                      <button
                        key={opt.name}
                        type="button"
                        title={opt.label}
                        onClick={() => setCatIcon(opt.name)}
                        className={`flex h-9 items-center justify-center rounded-lg border transition-colors ${
                          catIcon === opt.name
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                <input
                  type="checkbox"
                  checked={catEssential}
                  onChange={(e) => setCatEssential(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-500"
                />
                Categoría esencial (usada por el asesor IA para calcular flujo libre real)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="rounded-xl border px-4 py-2 text-xs" style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Guardar categoría
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
