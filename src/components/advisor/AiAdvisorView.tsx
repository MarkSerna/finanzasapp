import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Coffee,
  Cpu,
  Download,
  Flame,
  Loader2,
  Send,
  Snowflake,
  Sparkles,
  TrendingDown,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { db } from '../../lib/db'
import { financeAiClient } from '../../services/financeAiClient'
import type {
  DebtStrategyResult,
  DeterministicAnalysis,
  LocalLlmModelId,
} from '../../types/ai'
import type { CurrencyCode } from '../../types/database'
import { formatCurrency } from '../../utils/currency'

const LOCAL_MODELS: { id: LocalLlmModelId; label: string; hint: string }[] = [
  {
    id: 'HuggingFaceTB/SmolLM2-360M-Instruct',
    label: 'SmolLM2-360M (ONNX q4)',
    hint: 'Más liviano y rápido (~250 MB en caché)',
  },
  {
    id: 'Qwen/Qwen2.5-0.5B-Instruct',
    label: 'Qwen2.5-0.5B (ONNX q4)',
    hint: 'Mejor redacción en español (~350 MB en caché)',
  },
]

function StrategyCard({
  result,
  recommended,
  currency,
}: {
  result: DebtStrategyResult
  recommended: boolean
  currency: CurrencyCode
}) {
  const isAvalanche = result.strategy === 'avalanche'

  return (
    <div
      className={`rounded-2xl border p-4 {
        recommended
            ? 'border-emerald-500/50 bg-emerald-500/5'
            : 'border-slate-800 bg-slate-900/80'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          {isAvalanche ? (
            <Flame className="h-5 w-5" style={{ color: '#f97316' }} />
          ) : (
            <Snowflake className="h-5 w-5" style={{ color: 'var(--color-cyan)' }} />
          )}
          <div>
            <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}> 
              {isAvalanche ? 'Método Avalancha' : 'Método Bola de Nieve'}
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}> 
              {isAvalanche
                ? 'Ataca primero la tasa de interés más alta'
                : 'Ataca primero el saldo restante más bajo'}
            </p>
          </div>
        </div>

        {recommended && (
          <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold" style={{ backgroundColor: 'var(--color-emerald-bg)', color: 'var(--color-emerald-text)' }}>
            Recomendado
          </span>
        )}
      </div>

      {result.unpayable ? (
        <div className="mt-4 rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}>
          Con el pago actual los intereses superan la cuota mensual de al menos una deuda. Aumenta el excedente para simular liquidación.
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl p-3" style={{ backgroundColor: 'var(--color-bg-secondary)' }}>
              <p className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>Libre de deudas en</p>
              <p className="mt-0.5 text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>
                {result.monthsToDebtFree}{' '}
                <span className="text-xs font-normal text-slate-400">meses</span>
              </p>
              <p className="text-[10px]" style={{ color: 'var(--color-emerald)' }}>
                {result.projectedFreeDate}
              </p>
            </div>

            <div className="rounded-xl p-3" style={{ backgroundColor: 'var(--color-bg-secondary)' }}>
              <p className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>Intereses ahorrados</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums" style={{ color: 'var(--color-emerald)' }}>
                {formatCurrency(result.interestSavedVsMinimums, currency)}
              </p>
              <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                Total int.: {formatCurrency(result.totalInterestPaid, currency)}
              </p>
            </div>
          </div>

          {result.payoffOrder.length > 0 && (
            <div className="mt-3.5 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-400">
                Orden proyectado de liquidación:
              </p>
              {result.payoffOrder.map((step, idx) => (
                <div
                  key={step.debtId}
                  className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs" style={{ backgroundColor: 'var(--color-bg-secondary)' }}
                >
                  <span className="truncate" style={{ color: 'var(--color-text-secondary)' }}>
                    <span className="mr-1.5 font-bold" style={{ color: 'var(--color-emerald)' }}>
                      #{idx + 1}
                    </span>
                    {step.debtName}
                  </span>
                  <span className="shrink-0 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                    Mes {step.payoffMonth} ({step.payoffDateLabel})
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function AiAdvisorView() {
  const { user, profile, householdId } = useAuth()
  const { resolvedTheme: _resolvedTheme } = useTheme()
  const currency: CurrencyCode = profile?.currency ?? 'COP'
  const antThreshold = profile?.ant_expense_threshold ?? 30000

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

  const budgets =
    useLiveQuery(
      () =>
        householdId
          ? db.budgets.where('household_id').equals(householdId).toArray()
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

  const [analysis, setAnalysis] = useState<DeterministicAnalysis | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [extraInput, setExtraInput] = useState<string>('')
  const [extraOverride, setExtraOverride] = useState<number | null>(null)

  // Estado LLM Local (Capa 2)
  const [selectedModel, setSelectedModel] = useState<LocalLlmModelId>(
    'HuggingFaceTB/SmolLM2-360M-Instruct',
  )
  const [loadedModel, setLoadedModel] = useState<LocalLlmModelId | null>(null)
  const [loadingModel, setLoadingModel] = useState(false)
  const [modelProgress, setModelProgress] = useState<{
    status: string
    progress: number
    file?: string
  } | null>(null)
  const [modelError, setModelError] = useState<string | null>(null)

  // Pregunta y respuesta IA
  const [question, setQuestion] = useState('')
  const [generating, setGenerating] = useState(false)
  const [aiResponse, setAiResponse] = useState<{
    text: string
    source: 'llm' | 'rules'
  } | null>(null)

  // Ejecutar Capa 1 en el Web Worker cada vez que cambian los datos o el excedente
  useEffect(() => {
    if (!user) return
    let cancelled = false
    const now = new Date()

    setAnalyzing(true)
    financeAiClient
      .analyze({
        currency,
        antExpenseThreshold: antThreshold,
        extraMonthlyPaymentOverride: extraOverride,
        referenceYear: now.getFullYear(),
        referenceMonth: now.getMonth() + 1,
        transactions,
        categories,
        budgets,
        debts,
      })
      .then((res) => {
        if (!cancelled) {
          setAnalysis(res)
          setAnalyzing(false)
        }
      })
      .catch(() => {
        if (!cancelled) setAnalyzing(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    user,
    currency,
    antThreshold,
    extraOverride,
    transactions,
    categories,
    budgets,
    debts,
  ])

  const handleApplyExtra = (e: FormEvent) => {
    e.preventDefault()
    if (extraInput.trim() === '') {
      setExtraOverride(null)
      return
    }
    const parsed = Number(extraInput)
    if (Number.isFinite(parsed) && parsed >= 0) {
      setExtraOverride(parsed)
    }
  }

  const handleAddHalfAntSavings = () => {
    if (!analysis) return
    const next = analysis.realFreeCashFlow + analysis.antExpenses.potentialHalfSavings
    setExtraInput(String(next))
    setExtraOverride(next)
  }

  const handleLoadModel = async () => {
    setLoadingModel(true)
    setModelError(null)
    setModelProgress({ status: 'Iniciando descarga...', progress: 5 })
    try {
      const modelId = await financeAiClient.loadModel(selectedModel, (p) => {
        setModelProgress(p)
      })
      setLoadedModel(modelId)
      setModelProgress(null)
    } catch (err) {
      setModelError(
        err instanceof Error ? err.message : 'Error descargando el modelo.',
      )
      setModelProgress(null)
    } finally {
      setLoadingModel(false)
    }
  }

  const handleAskAdvisor = async (e: FormEvent) => {
    e.preventDefault()
    if (!analysis) return
    setGenerating(true)
    try {
      const res = await financeAiClient.generateAdvice(analysis, question)
      setAiResponse(res)
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5" style={{ color: 'var(--color-emerald)' }} />
            <h2 className="text-xl font-bold" style={{ color: 'var(--color-text-primary)' }}> 
              Asesor IA y Simulador de Deudas
            </h2>
          </div>
          <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}> 
            Motor determinista en Web Worker + LLM cuantizado local opcional (100% privado)
          </p>
        </div>

        {analyzing && (
          <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--color-emerald)' }}>
            <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--color-emerald)' }} />
            Calculando...
          </span>
        )}
      </div>

      {/* Capa 1: Flujo libre real */}
      {analysis && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-emerald-light)', backgroundColor: 'var(--color-emerald-bg)' }}>
              <p className="text-[11px] font-medium" style={{ color: 'var(--color-emerald-text)' }}>
                Flujo libre real / mes
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums sm:text-xl" style={{ color: 'var(--color-emerald)' }}>
                {formatCurrency(analysis.realFreeCashFlow, currency)}
              </p>
              <p className="mt-0.5 text-[10px]" style={{ color: 'var(--color-emerald-text)' }}>
                Promedio últimos {analysis.monthsAnalyzed} mes(es)
              </p>
            </div>

            <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}> Ingresos promedio</p>
              <p className="mt-1 text-lg font-bold tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {formatCurrency(analysis.avgMonthlyIncome, currency)}
              </p>
            </div>

            <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}> Esenciales promedio</p>
              <p className="mt-1 text-lg font-bold tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                {formatCurrency(analysis.avgEssentialExpenses, currency)}
              </p>
            </div>

            <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
              <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}> Mínimos de deudas</p>
              <p className="mt-1 text-lg font-bold tabular-nums" style={{ color: 'var(--color-rose)' }}>
                {formatCurrency(analysis.totalMinimumDebtPayments, currency)}
              </p>
            </div>
          </div>

          {/* Simulador de excedente mensual */}
          <section className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingDown className="h-4 w-4" style={{ color: 'var(--color-emerald)' }} />
                <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}> 
                  Simulador de Liquidación: Avalancha vs. Bola de Nieve
                </h3>
              </div>
              <span className="text-xs text-slate-400">
                Excedente aplicado:{' '}
                <strong style={{ color: 'var(--color-emerald)' }}> 
                  {formatCurrency(analysis.appliedExtraPayment, currency)}/mes
                </strong>
              </span>
            </div>

            <form
              onSubmit={handleApplyExtra}
              className="mb-4 flex flex-wrap items-center gap-2"
            >
              <input
                type="number"
                min="0"
                step="any"
                value={extraInput}
                onChange={(e) => setExtraInput(e.target.value)}
                placeholder={`Excedente mensual (${formatCurrency(analysis.realFreeCashFlow, currency)})`}
                className="min-w-52 flex-1 rounded-xl border px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none input"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Simular
              </button>
              {extraOverride !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setExtraInput('')
                    setExtraOverride(null)
                  }}
                  className="rounded-xl border px-3 py-2 text-xs hover:bg-slate-800" style={{ borderColor: 'var(--color-border-secondary)', color: 'var(--color-text-tertiary)' }}
                >
                  Usar flujo libre
                </button>
              )}
              {analysis.antExpenses.potentialHalfSavings > 0 && (
                <button
                  type="button"
                  onClick={handleAddHalfAntSavings}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold hover:bg-amber-500/20" style={{ borderColor: 'var(--color-amber-light)', backgroundColor: 'var(--color-amber-bg)', color: 'var(--color-amber-text)' }}
                >
                  <Coffee className="h-3.5 w-3.5" />+50% hormiga (
                  {formatCurrency(
                    analysis.antExpenses.potentialHalfSavings,
                    currency,
                  )}
                  )
                </button>
              )}
            </form>

            {analysis.activeDebtsCount === 0 ? (
              <div className="rounded-xl border border-dashed p-6 text-center text-xs" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-tertiary)' }}>
                Registra tus créditos activos en la pestaña <strong>Deudas</strong> para comparar Avalancha vs. Bola de Nieve con tus tasas reales.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <StrategyCard
                  result={analysis.avalanche}
                  recommended={analysis.recommendedStrategy === 'avalanche'}
                  currency={currency}
                />
                <StrategyCard
                  result={analysis.snowball}
                  recommended={analysis.recommendedStrategy === 'snowball'}
                  currency={currency}
                />
              </div>
            )}
          </section>

          {/* Alertas de Presupuesto y Gastos Hormiga */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
              <div className="mb-3 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}> 
                  Desviaciones de Presupuesto
                </h3>
              </div>
              {analysis.budgetDeviations.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}> 
                  Sin desviaciones críticas este mes. Todas las categorías con límite están bajo control.
                </p>
              ) : (
                <div className="space-y-2">
                  {analysis.budgetDeviations.map((dev) => (
                    <div
                      key={dev.categoryId}
                      className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-secondary)' }}
                    >
                      <span className="font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                        {dev.categoryName}
                      </span>
                      <span
                        className={`font-bold tabular-nums ${
                          dev.status === 'exceeded'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                        }`}
                      >
                        {dev.pctUsed.toFixed(0)}% (
                        {formatCurrency(dev.spentAmount, currency)})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Coffee className="h-4 w-4 text-rose-400" />
                  <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}> 
                    Gastos Hormiga Detectados
                  </h3>
                </div>
                <span className="text-xs font-bold text-amber-300 tabular-nums">
                  {formatCurrency(analysis.antExpenses.monthlyTotal, currency)}/mes
                </span>
              </div>

              {analysis.antExpenses.topClusters.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}> 
                  No se detectaron gastos hormiga recurrentes este mes.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {analysis.antExpenses.topClusters.map((c) => (
                    <div
                      key={c.label}
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-xs" style={{ backgroundColor: 'var(--color-bg-secondary)' }}
                    >
                      <span className="truncate" style={{ color: 'var(--color-text-tertiary)' }}>
                        {c.label}{' '}
                        <span style={{ color: 'var(--color-text-muted)' }}>({c.count}x)</span>
                      </span>
                      <span className="font-semibold tabular-nums" style={{ color: 'var(--color-rose)' }}>
                        {formatCurrency(c.totalAmount, currency)}
                      </span>
                    </div>
                  ))}
                  <p className="pt-1 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                    Proyección anual:{' '}
                    <strong style={{ color: 'var(--color-text-secondary)' }}> 
                      {formatCurrency(
                        analysis.antExpenses.annualizedTotal,
                        currency,
                      )}
                    </strong>
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Recomendaciones Instantáneas (Capa 1) + LLM Local bajo demanda (Capa 2) */}
          <section className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: 'var(--color-border-primary)', backgroundColor: 'var(--color-bg-card)' }}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4" style={{ color: 'var(--color-emerald)' }} />
                <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}> 
                  Recomendaciones Accionables
                </h3>
              </div>
              <span className="rounded-full border px-2.5 py-0.5 text-[10px] font-medium" style={{ borderColor: 'var(--color-border-secondary)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-tertiary)' }}>
                {loadedModel
                  ? `LLM Local activo: ${loadedModel.split('/')[1]}`
                  : 'Motor de reglas instantáneo (offline)'}
              </span>
            </div>

            <ul className="space-y-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}> 
              {analysis.ruleBasedAdvice.map((tip, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 rounded-xl p-3" style={{ backgroundColor: 'var(--color-bg-secondary)' }}
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--color-emerald)' }} />
                  <span>{tip}</span>
                </li>
              ))}
            </ul>

            {/* Panel Capa 2: LLM Local Opcional */}
            <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--color-border-primary)' }}>
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}> 
                <Cpu className="h-4 w-4" style={{ color: 'var(--color-cyan)' }} />
                Capa 2: IA Generativa Local (Transformers.js ONNX q4 — Opcional)
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedModel}
                  disabled={loadingModel}
                  onChange={(e) =>
                    setSelectedModel(e.target.value as LocalLlmModelId)
                  }
                  className="min-w-60 flex-1 rounded-xl border px-3 py-2 text-xs focus:border-cyan-500 focus:outline-none select"
                >
                  {LOCAL_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.hint}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={loadingModel || loadedModel === selectedModel}
                  onClick={() => handleLoadModel()}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors hover:bg-cyan-500/25 disabled:opacity-50" style={{ borderColor: 'var(--color-cyan-light)', backgroundColor: 'var(--color-cyan-bg)', color: 'var(--color-cyan-text)' }}
                >
                  {loadingModel ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--color-emerald)' }} />
                      Descargando...
                    </>
                  ) : loadedModel === selectedModel ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--color-emerald)' }} />
                      Modelo en caché
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      Cargar IA local
                    </>
                  )}
                </button>
              </div>

              {modelProgress && (
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                    <span className="truncate">
                      {modelProgress.status}
                      {modelProgress.file ? ` (${modelProgress.file})` : ''}
                    </span>
                    <span>{modelProgress.progress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-bg-tertiary)' }}> 
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${modelProgress.progress}%`, backgroundColor: 'var(--color-cyan-light)' }}
                    />
                  </div>
                </div>
              )}

              {modelError && (
                <p className="mt-2.5 rounded-xl border px-3 py-2 text-xs" style={{ borderColor: 'var(--color-rose-light)', backgroundColor: 'var(--color-rose-bg)', color: 'var(--color-rose-text)' }}>
                  {modelError} (El motor de reglas sigue funcionando al 100%).
                </p>
              )}

              {/* Casilla de consulta financiera */}
              <form onSubmit={handleAskAdvisor} className="mt-4 flex gap-2">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Pregunta sobre tus finanzas (ej. ¿Qué deuda conviene abonar primero?)"
                  className="flex-1 rounded-xl border px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none input"
                />
                <button
                  type="submit"
                  disabled={generating}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Consultar
                </button>
              </form>

              {aiResponse && (
                <div className="mt-3 rounded-xl border p-3.5 text-xs whitespace-pre-line" style={{ borderColor: 'var(--color-emerald-light)', backgroundColor: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-emerald)' }}>
                    {aiResponse.source === 'llm'
                      ? 'Respuesta generada por IA Local (ONNX q4)'
                      : 'Respuesta del Motor de Reglas (Instantáneo)'}
                  </p>
                  {aiResponse.text}
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
