import type {
  AntExpenseCluster,
  BudgetDeviation,
  DebtPayoffStep,
  DebtStrategyResult,
  DeterministicAnalysis,
  FinanceAnalysisInput,
} from '../types/ai'
import type { Debt } from '../types/database'
import { formatCurrency } from '../utils/currency'
import { MONTH_NAMES_ES } from '../utils/dates'

const MAX_SIMULATION_MONTHS = 360

export function toMonthlyInterestRate(debt: Debt): number {
  const rate = Math.max(0, debt.interest_rate) / 100
  if (rate === 0) return 0
  if (debt.rate_type === 'MV') return rate
  // Efectivo Anual (EA) -> tasa mensual equivalente
  return Math.pow(1 + rate, 1 / 12) - 1
}

function formatProjectedDate(
  startYear: number,
  startMonth: number,
  monthsAhead: number,
): string {
  if (monthsAhead <= 0) return 'Libre de deudas'
  const date = new Date(startYear, startMonth - 1 + monthsAhead, 1)
  return `${MONTH_NAMES_ES[date.getMonth()]} ${date.getFullYear()}`
}

interface SimDebt {
  id: string
  name: string
  initialBalance: number
  balance: number
  monthlyRate: number
  minimumPayment: number
  interestPaid: number
  payoffMonth: number | null
}

function runDebtSimulation(params: {
  debts: Debt[]
  strategy: 'avalanche' | 'snowball' | 'minimums_only'
  extraMonthlyPayment: number
  startYear: number
  startMonth: number
}): {
  months: number
  totalInterest: number
  unpayable: boolean
  order: DebtPayoffStep[]
} {
  const { debts, strategy, extraMonthlyPayment, startYear, startMonth } = params
  const active = debts.filter((d) => d.status === 'active' && d.remaining_balance > 0)

  if (active.length === 0) {
    return { months: 0, totalInterest: 0, unpayable: false, order: [] }
  }

  const simDebts: SimDebt[] = active.map((d) => {
    const monthlyRate = toMonthlyInterestRate(d)
    const fallbackMin = Math.max(1, Math.round(d.remaining_balance * Math.max(monthlyRate + 0.02, 0.05)))
    return {
      id: d.id,
      name: d.name,
      initialBalance: d.remaining_balance,
      balance: d.remaining_balance,
      monthlyRate,
      minimumPayment: d.minimum_payment > 0 ? d.minimum_payment : fallbackMin,
      interestPaid: 0,
      payoffMonth: null,
    }
  })

  let month = 0
  let totalInterest = 0
  const payoffSteps: DebtPayoffStep[] = []
  const totalInitialMinimums = simDebts.reduce((acc, d) => acc + d.minimumPayment, 0)

  while (month < MAX_SIMULATION_MONTHS) {
    const remainingDebts = simDebts.filter((d) => d.balance > 0.01)
    if (remainingDebts.length === 0) break

    month += 1

    // 1. Causar intereses del mes
    for (const d of remainingDebts) {
      const interest = d.balance * d.monthlyRate
      d.balance += interest
      d.interestPaid += interest
      totalInterest += interest
    }

    // 2. Pagar cuotas mínimas
    let paidMinimumsThisMonth = 0
    for (const d of remainingDebts) {
      const pay = Math.min(d.balance, d.minimumPayment)
      d.balance -= pay
      paidMinimumsThisMonth += pay
      if (d.balance <= 0.01) {
        d.balance = 0
        if (d.payoffMonth === null) {
          d.payoffMonth = month
          payoffSteps.push({
            debtId: d.id,
            debtName: d.name,
            initialBalance: d.initialBalance,
            monthlyRatePct: Number((d.monthlyRate * 100).toFixed(2)),
            payoffMonth: month,
            payoffDateLabel: formatProjectedDate(startYear, startMonth, month),
            interestPaid: Math.round(d.interestPaid),
          })
        }
      }
    }

    // 3. Aplicar excedente + bola de nieve de cuotas liberadas (salvo en minimums_only)
    if (strategy !== 'minimums_only') {
      const freedMinimums = Math.max(0, totalInitialMinimums - paidMinimumsThisMonth)
      let extraPool = Math.max(0, extraMonthlyPayment) + freedMinimums

      const targets = simDebts
        .filter((d) => d.balance > 0.01)
        .sort((a, b) => {
          if (strategy === 'avalanche') {
            if (b.monthlyRate !== a.monthlyRate) return b.monthlyRate - a.monthlyRate
            return a.balance - b.balance
          }
          if (a.balance !== b.balance) return a.balance - b.balance
          return b.monthlyRate - a.monthlyRate
        })

      for (const target of targets) {
        if (extraPool <= 0.01) break
        const extraPay = Math.min(target.balance, extraPool)
        target.balance -= extraPay
        extraPool -= extraPay

        if (target.balance <= 0.01) {
          target.balance = 0
          if (target.payoffMonth === null) {
            target.payoffMonth = month
            payoffSteps.push({
              debtId: target.id,
              debtName: target.name,
              initialBalance: target.initialBalance,
              monthlyRatePct: Number((target.monthlyRate * 100).toFixed(2)),
              payoffMonth: month,
              payoffDateLabel: formatProjectedDate(startYear, startMonth, month),
              interestPaid: Math.round(target.interestPaid),
            })
          }
        }
      }
    }
  }

  const stillRemaining = simDebts.some((d) => d.balance > 1)
  return {
    months: month,
    totalInterest: Math.round(totalInterest),
    unpayable: stillRemaining,
    order: payoffSteps,
  }
}

export function buildRuleBasedAdvice(analysis: Omit<DeterministicAnalysis, 'ruleBasedAdvice'>): string[] {
  const { currency } = analysis
  const advice: string[] = []

  // 1. Diagnóstico de flujo libre
  if (analysis.avgMonthlyIncome === 0) {
    advice.push(
      'Registra tus ingresos salariales y gastos del mes en Transacciones para calcular tu flujo libre real con precisión.',
    )
  } else if (analysis.realFreeCashFlow <= 0) {
    advice.push(
      `Tu flujo libre real está ajustado (${formatCurrency(analysis.realFreeCashFlow, currency)}). Prioriza recortar gastos no esenciales antes de comprometer abonos extra.`,
    )
  } else {
    advice.push(
      `Tu flujo libre real estimado es de ${formatCurrency(analysis.realFreeCashFlow, currency)}/mes (ingresos promedio ${formatCurrency(analysis.avgMonthlyIncome, currency)} menos esenciales ${formatCurrency(analysis.avgEssentialExpenses, currency)} y cuotas mínimas ${formatCurrency(analysis.totalMinimumDebtPayments, currency)}).`,
    )
  }

  // 2. Estrategia de deudas
  if (analysis.activeDebtsCount > 0) {
    const best =
      analysis.recommendedStrategy === 'snowball'
        ? analysis.snowball
        : analysis.avalanche
    const firstDebt = best.payoffOrder[0]
    const label =
      analysis.recommendedStrategy === 'snowball'
        ? 'Bola de Nieve (menor saldo primero)'
        : 'Avalancha (mayor tasa de interés primero)'

    if (best.unpayable) {
      advice.push(
        'Alerta: con el pago mensual actual los intereses superan la amortización de al menos una deuda. Aumenta el abono mensual o renegocia la tasa.',
      )
    } else {
      advice.push(
        `Estrategia recomendada: Método ${label}. Aplicando ${formatCurrency(analysis.appliedExtraPayment, currency)}/mes extra quedarías libre de deudas en ${best.monthsToDebtFree} meses (${best.projectedFreeDate}), ahorrando ${formatCurrency(best.interestSavedVsMinimums, currency)} en intereses frente a pagar solo mínimos.`,
      )
      if (firstDebt) {
        advice.push(
          `Primer objetivo de ataque: enfoca el excedente en "${firstDebt.debtName}" (tasa ${firstDebt.monthlyRatePct}% mensual) para liquidarla en el mes ${firstDebt.payoffMonth} (${firstDebt.payoffDateLabel}).`,
        )
      }
    }
  } else {
    advice.push(
      'No tienes deudas activas registradas. Puedes destinar tu flujo libre a fondo de emergencia o inversión.',
    )
  }

  // 3. Desviaciones de presupuesto
  if (analysis.budgetDeviations.length > 0) {
    const topDev = analysis.budgetDeviations[0]
    advice.push(
      `Desviación presupuestal detectada en "${topDev.categoryName}": llevas ${formatCurrency(topDev.spentAmount, currency)} de ${formatCurrency(topDev.limitAmount, currency)} (${topDev.pctUsed.toFixed(0)}%).`,
    )
  }

  // 4. Gastos hormiga
  if (analysis.antExpenses.monthlyTotal > 0) {
    const topCluster = analysis.antExpenses.topClusters[0]
    const extraDetail = topCluster
      ? ` Tu fuga principal es "${topCluster.label}" (${topCluster.count} veces, ${formatCurrency(topCluster.totalAmount, currency)}).`
      : ''
    advice.push(
      `Gastos hormiga del mes: ${formatCurrency(analysis.antExpenses.monthlyTotal, currency)} (${formatCurrency(analysis.antExpenses.annualizedTotal, currency)}/año).${extraDetail} Si reduces el 50%, liberarías ${formatCurrency(analysis.antExpenses.potentialHalfSavings, currency)}/mes para acelerar tus deudas.`,
    )
  }

  return advice
}

export function runDeterministicFinanceAnalysis(
  input: FinanceAnalysisInput,
): DeterministicAnalysis {
  const {
    currency,
    antExpenseThreshold,
    extraMonthlyPaymentOverride,
    referenceYear,
    referenceMonth,
    transactions,
    categories,
    budgets,
    debts,
  } = input

  const categoryMap = new Map(categories.map((c) => [c.id, c]))
  const currentMonthKey = `${referenceYear}-${String(referenceMonth).padStart(2, '0')}`

  // Últimos 3 meses (incluyendo el actual) para promedio de ingresos/gastos salariales
  const recentMonthKeys: string[] = []
  for (let i = 0; i < 3; i++) {
    const d = new Date(referenceYear, referenceMonth - 1 - i, 1)
    recentMonthKeys.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    )
  }

  const activeMonthsSet = new Set<string>()
  let totalIncome = 0
  let totalEssential = 0
  let totalNonEssential = 0

  for (const tx of transactions) {
    if (tx.fund_type === 'prima') continue
    const key = tx.transaction_date.slice(0, 7)
    if (!recentMonthKeys.includes(key)) continue
    activeMonthsSet.add(key)

    if (tx.type === 'income') {
      totalIncome += tx.amount
    } else if (tx.type === 'expense') {
      const cat = tx.category_id ? categoryMap.get(tx.category_id) : undefined
      if (cat?.is_essential) totalEssential += tx.amount
      else totalNonEssential += tx.amount
    }
  }

  const monthsAnalyzed = Math.max(1, activeMonthsSet.size)
  const avgMonthlyIncome = Math.round(totalIncome / monthsAnalyzed)
  const avgEssentialExpenses = Math.round(totalEssential / monthsAnalyzed)
  const avgNonEssentialExpenses = Math.round(totalNonEssential / monthsAnalyzed)

  const activeDebts = debts.filter((d) => d.status === 'active' && d.remaining_balance > 0)
  const totalMinimumDebtPayments = Math.round(
    activeDebts.reduce((acc, d) => acc + d.minimum_payment, 0),
  )
  const totalRemainingDebt = Math.round(
    activeDebts.reduce((acc, d) => acc + d.remaining_balance, 0),
  )

  const realFreeCashFlow = Math.max(
    0,
    avgMonthlyIncome - avgEssentialExpenses - totalMinimumDebtPayments,
  )

  const appliedExtraPayment =
    extraMonthlyPaymentOverride !== undefined && extraMonthlyPaymentOverride !== null
      ? Math.max(0, extraMonthlyPaymentOverride)
      : realFreeCashFlow

  // Desviaciones de presupuesto del mes actual
  const monthTransactions = transactions.filter((t) =>
    t.transaction_date.startsWith(currentMonthKey),
  )
  const spentByCategory = new Map<string, number>()
  for (const tx of monthTransactions) {
    if (tx.type === 'income' || !tx.category_id) continue
    spentByCategory.set(
      tx.category_id,
      (spentByCategory.get(tx.category_id) ?? 0) + tx.amount,
    )
  }

  const budgetDeviations: BudgetDeviation[] = budgets
    .filter((b) => b.year === referenceYear && b.month === referenceMonth)
    .map((b) => {
      const spent = spentByCategory.get(b.category_id) ?? 0
      const pctUsed = b.limit_amount > 0 ? (spent / b.limit_amount) * 100 : 0
      return {
        categoryId: b.category_id,
        categoryName: categoryMap.get(b.category_id)?.name ?? 'Categoría',
        limitAmount: b.limit_amount,
        spentAmount: spent,
        pctUsed,
        status: pctUsed > 100 ? ('exceeded' as const) : ('warning' as const),
      }
    })
    .filter((d) => d.pctUsed >= 80)
    .sort((a, b) => b.pctUsed - a.pctUsed)

  // Detección de gastos hormiga (manuales + automáticos por umbral/frecuencia)
  const threshold = antExpenseThreshold > 0 ? antExpenseThreshold : 30000
  const descCounts = new Map<string, number>()
  for (const tx of monthTransactions) {
    if (tx.type !== 'expense') continue
    const key = tx.description.trim().toLowerCase()
    if (key) descCounts.set(key, (descCounts.get(key) ?? 0) + 1)
  }

  const clusterMap = new Map<string, AntExpenseCluster>()
  let antMonthlyTotal = 0
  let antCount = 0

  for (const tx of monthTransactions) {
    if (tx.type !== 'expense') continue
    const cat = tx.category_id ? categoryMap.get(tx.category_id) : undefined
    const normDesc = tx.description.trim().toLowerCase()
    const isRecurringSmall =
      !cat?.is_essential &&
      (descCounts.get(normDesc) ?? 0) >= 3 &&
      tx.amount <= threshold * 1.5
    const isBelowThreshold = !cat?.is_essential && tx.amount <= threshold

    if (tx.is_ant_expense || isBelowThreshold || isRecurringSmall) {
      antMonthlyTotal += tx.amount
      antCount += 1
      const label = tx.description.trim() || cat?.name || 'Gasto pequeño'
      const clusterKey = label.toLowerCase()
      const existing = clusterMap.get(clusterKey)
      if (existing) {
        existing.count += 1
        existing.totalAmount += tx.amount
      } else {
        clusterMap.set(clusterKey, { label, count: 1, totalAmount: tx.amount })
      }
    }
  }

  const topClusters = Array.from(clusterMap.values())
    .sort((a, b) => b.totalAmount - a.totalAmount)
    .slice(0, 5)

  // Simulaciones de deudas
  const baseline = runDebtSimulation({
    debts: activeDebts,
    strategy: 'minimums_only',
    extraMonthlyPayment: 0,
    startYear: referenceYear,
    startMonth: referenceMonth,
  })

  const avalancheSim = runDebtSimulation({
    debts: activeDebts,
    strategy: 'avalanche',
    extraMonthlyPayment: appliedExtraPayment,
    startYear: referenceYear,
    startMonth: referenceMonth,
  })

  const snowballSim = runDebtSimulation({
    debts: activeDebts,
    strategy: 'snowball',
    extraMonthlyPayment: appliedExtraPayment,
    startYear: referenceYear,
    startMonth: referenceMonth,
  })

  const avalanche: DebtStrategyResult = {
    strategy: 'avalanche',
    monthsToDebtFree: avalancheSim.months,
    projectedFreeDate: formatProjectedDate(
      referenceYear,
      referenceMonth,
      avalancheSim.months,
    ),
    totalInterestPaid: avalancheSim.totalInterest,
    interestSavedVsMinimums: Math.max(
      0,
      baseline.totalInterest - avalancheSim.totalInterest,
    ),
    monthsSavedVsMinimums: Math.max(0, baseline.months - avalancheSim.months),
    unpayable: avalancheSim.unpayable,
    payoffOrder: avalancheSim.order,
  }

  const snowball: DebtStrategyResult = {
    strategy: 'snowball',
    monthsToDebtFree: snowballSim.months,
    projectedFreeDate: formatProjectedDate(
      referenceYear,
      referenceMonth,
      snowballSim.months,
    ),
    totalInterestPaid: snowballSim.totalInterest,
    interestSavedVsMinimums: Math.max(
      0,
      baseline.totalInterest - snowballSim.totalInterest,
    ),
    monthsSavedVsMinimums: Math.max(0, baseline.months - snowballSim.months),
    unpayable: snowballSim.unpayable,
    payoffOrder: snowballSim.order,
  }

  const recommendedStrategy: 'avalanche' | 'snowball' | 'none' =
    activeDebts.length === 0
      ? 'none'
      : avalanche.totalInterestPaid <= snowball.totalInterestPaid
        ? 'avalanche'
        : 'snowball'

  const baseResult: Omit<DeterministicAnalysis, 'ruleBasedAdvice'> = {
    currency,
    monthsAnalyzed,
    avgMonthlyIncome,
    avgEssentialExpenses,
    avgNonEssentialExpenses,
    totalMinimumDebtPayments,
    realFreeCashFlow,
    appliedExtraPayment,
    totalRemainingDebt,
    activeDebtsCount: activeDebts.length,
    budgetDeviations,
    antExpenses: {
      monthlyTotal: Math.round(antMonthlyTotal),
      annualizedTotal: Math.round(antMonthlyTotal * 12),
      count: antCount,
      topClusters,
      potentialHalfSavings: Math.round(antMonthlyTotal * 0.5),
    },
    minimumsBaseline: {
      monthsToDebtFree: baseline.months,
      totalInterestPaid: baseline.totalInterest,
      unpayable: baseline.unpayable,
    },
    avalanche,
    snowball,
    recommendedStrategy,
  }

  return {
    ...baseResult,
    ruleBasedAdvice: buildRuleBasedAdvice(baseResult),
  }
}
