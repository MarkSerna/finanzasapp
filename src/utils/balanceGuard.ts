import type { CurrencyCode, FundType, Transaction } from '../types/database'
import { formatCurrency } from './currency'
import { getCurrentPrimaPeriod } from './dates'

export interface FundBalanceInfo {
  fundLabel: string
  available: number
  income: number
  spent: number
}

export interface BalanceCheckResult {
  allowed: boolean
  available: number
  shortfall: number
  fundLabel: string
  title: string
  message: string
}

/**
 * Calcula el saldo disponible real de un fondo para una fecha/periodo dado,
 * usando la misma lógica que el Dashboard:
 * - `prima`: ingresos - gastos de `fund_type === 'prima'` del semestre (`primaPeriod`).
 * - `salary` / `extra`: ingresos - gastos de `salary + extra` del mes (`YYYY-MM`).
 * Si se está editando una transacción existente (`excludeTransactionId`), se excluye
 * su impacto previo para validar el nuevo monto con precisión.
 */
export function getAvailableFundBalance(params: {
  transactions: Transaction[]
  fundType: FundType
  transactionDate: string
  primaPeriod?: string | null
  excludeTransactionId?: string
}): FundBalanceInfo {
  const {
    transactions,
    fundType,
    transactionDate,
    primaPeriod,
    excludeTransactionId,
  } = params

  const monthPrefix = (transactionDate || '').slice(0, 7)

  if (fundType === 'prima') {
    const targetPeriod = primaPeriod?.trim() || getCurrentPrimaPeriod()
    let income = 0
    let spent = 0
    for (const tx of transactions) {
      if (excludeTransactionId && tx.id === excludeTransactionId) continue
      if (tx.fund_type !== 'prima') continue
      if (tx.prima_period && tx.prima_period !== targetPeriod) continue
      if (tx.type === 'income') income += tx.amount
      else spent += tx.amount
    }
    return {
      fundLabel: `Prima (${targetPeriod})`,
      available: income - spent,
      income,
      spent,
    }
  }

  let income = 0
  let spent = 0
  for (const tx of transactions) {
    if (excludeTransactionId && tx.id === excludeTransactionId) continue
    if (tx.fund_type === 'prima') continue
    if (monthPrefix && !tx.transaction_date.startsWith(monthPrefix)) continue
    if (tx.type === 'income') income += tx.amount
    else spent += tx.amount
  }

  return {
    fundLabel: 'Salario / Extra del mes',
    available: income - spent,
    income,
    spent,
  }
}

export function validateSufficientBalance(params: {
  transactions: Transaction[]
  fundType: FundType
  transactionDate: string
  amount: number
  currency: CurrencyCode
  actionLabel?: string
  primaPeriod?: string | null
  excludeTransactionId?: string
}): BalanceCheckResult {
  const {
    transactions,
    fundType,
    transactionDate,
    amount,
    currency,
    actionLabel = 'movimiento',
    primaPeriod,
    excludeTransactionId,
  } = params

  const info = getAvailableFundBalance({
    transactions,
    fundType,
    transactionDate,
    primaPeriod,
    excludeTransactionId,
  })

  if (amount <= info.available + 0.0001) {
    return {
      allowed: true,
      available: info.available,
      shortfall: 0,
      fundLabel: info.fundLabel,
      title: '',
      message: '',
    }
  }

  const shortfall = Math.max(0, amount - Math.max(0, info.available))
  const safeAvailable = Math.max(0, info.available)

  return {
    allowed: false,
    available: info.available,
    shortfall,
    fundLabel: info.fundLabel,
    title: 'Saldo insuficiente',
    message: `No es posible registrar este ${actionLabel} por ${formatCurrency(amount, currency)} porque supera el saldo disponible en ${info.fundLabel} (${formatCurrency(safeAvailable, currency)}). Te faltan ${formatCurrency(shortfall, currency)}.`,
  }
}
