import type {
  Budget,
  Category,
  CurrencyCode,
  Debt,
  Transaction,
} from './database'

export type LocalLlmModelId =
  | 'HuggingFaceTB/SmolLM2-360M-Instruct'
  | 'Qwen/Qwen2.5-0.5B-Instruct'

export interface FinanceAnalysisInput {
  currency: CurrencyCode
  antExpenseThreshold: number
  extraMonthlyPaymentOverride?: number | null
  referenceYear: number
  referenceMonth: number
  transactions: Transaction[]
  categories: Category[]
  budgets: Budget[]
  debts: Debt[]
}

export interface BudgetDeviation {
  categoryId: string
  categoryName: string
  limitAmount: number
  spentAmount: number
  pctUsed: number
  status: 'warning' | 'exceeded'
}

export interface AntExpenseCluster {
  label: string
  count: number
  totalAmount: number
}

export interface AntExpenseSummary {
  monthlyTotal: number
  annualizedTotal: number
  count: number
  topClusters: AntExpenseCluster[]
  potentialHalfSavings: number
}

export interface DebtPayoffStep {
  debtId: string
  debtName: string
  initialBalance: number
  monthlyRatePct: number
  payoffMonth: number
  payoffDateLabel: string
  interestPaid: number
}

export interface DebtStrategyResult {
  strategy: 'avalanche' | 'snowball'
  monthsToDebtFree: number
  projectedFreeDate: string
  totalInterestPaid: number
  interestSavedVsMinimums: number
  monthsSavedVsMinimums: number
  unpayable: boolean
  payoffOrder: DebtPayoffStep[]
}

export interface DeterministicAnalysis {
  currency: CurrencyCode
  monthsAnalyzed: number
  avgMonthlyIncome: number
  avgEssentialExpenses: number
  avgNonEssentialExpenses: number
  totalMinimumDebtPayments: number
  realFreeCashFlow: number
  appliedExtraPayment: number
  totalRemainingDebt: number
  activeDebtsCount: number
  budgetDeviations: BudgetDeviation[]
  antExpenses: AntExpenseSummary
  minimumsBaseline: {
    monthsToDebtFree: number
    totalInterestPaid: number
    unpayable: boolean
  }
  avalanche: DebtStrategyResult
  snowball: DebtStrategyResult
  recommendedStrategy: 'avalanche' | 'snowball' | 'none'
  ruleBasedAdvice: string[]
}

// Mensajes Worker <-> UI
export type WorkerRequest =
  | { type: 'analyze'; requestId: string; input: FinanceAnalysisInput }
  | { type: 'load_model'; requestId: string; modelId: LocalLlmModelId }
  | {
      type: 'generate_advice'
      requestId: string
      analysis: DeterministicAnalysis
      userQuestion?: string
    }

export type WorkerResponse =
  | {
      type: 'analysis_result'
      requestId: string
      analysis: DeterministicAnalysis
    }
  | {
      type: 'model_progress'
      requestId: string
      status: string
      progress: number
      file?: string
    }
  | {
      type: 'model_ready'
      requestId: string
      modelId: LocalLlmModelId
    }
  | {
      type: 'advice_result'
      requestId: string
      text: string
      source: 'llm' | 'rules'
    }
  | {
      type: 'error'
      requestId: string
      message: string
    }
