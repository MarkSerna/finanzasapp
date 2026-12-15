import type { CurrencyCode } from '../types/database'

export interface CurrencyConfig {
  code: CurrencyCode
  label: string
  locale: string
  symbol: string
  defaultDecimals: number
}

export const CURRENCY_CONFIGS: Record<CurrencyCode, CurrencyConfig> = {
  COP: {
    code: 'COP',
    label: 'Peso Colombiano (COP)',
    locale: 'es-CO',
    symbol: '$',
    defaultDecimals: 0,
  },
  USD: {
    code: 'USD',
    label: 'Dólar Estadounidense (USD)',
    locale: 'en-US',
    symbol: '$',
    defaultDecimals: 2,
  },
  EUR: {
    code: 'EUR',
    label: 'Euro (EUR)',
    locale: 'es-ES',
    symbol: '€',
    defaultDecimals: 2,
  },
  MXN: {
    code: 'MXN',
    label: 'Peso Mexicano (MXN)',
    locale: 'es-MX',
    symbol: '$',
    defaultDecimals: 0,
  },
}

/**
 * Formatea montos financieros con separadores de miles y moneda local,
 * omitiendo decimales innecesarios cuando el valor es entero o la moneda no usa centavos (ej. COP).
 */
export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'COP',
  options?: { showDecimalsWhenInteger?: boolean; compact?: boolean },
): string {
  const config = CURRENCY_CONFIGS[currency] ?? CURRENCY_CONFIGS.COP
  const safeAmount = Number.isFinite(amount) ? amount : 0
  const isWhole = Math.abs(safeAmount % 1) < 0.005

  const maxFractionDigits =
    config.defaultDecimals === 0
      ? 0
      : isWhole && !options?.showDecimalsWhenInteger
        ? 0
        : config.defaultDecimals

  const minFractionDigits =
    config.defaultDecimals === 0
      ? 0
      : isWhole && !options?.showDecimalsWhenInteger
        ? 0
        : config.defaultDecimals

  return new Intl.NumberFormat(config.locale, {
    style: 'currency',
    currency: config.code,
    notation: options?.compact ? 'compact' : 'standard',
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  }).format(safeAmount)
}

export function getLocaleForCurrency(currency: CurrencyCode): string {
  return CURRENCY_CONFIGS[currency]?.locale ?? 'es-CO'
}
