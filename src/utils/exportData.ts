import type {
  Category,
  Debt,
  HouseholdMember,
  Transaction,
} from '../types/database'

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function exportTransactionsToCsv(params: {
  transactions: Transaction[]
  categories: Category[]
  members: HouseholdMember[]
  debts: Debt[]
  filenamePrefix?: string
}): void {
  const { transactions, categories, members, debts, filenamePrefix = 'transacciones' } =
    params
  const catMap = new Map(categories.map((c) => [c.id, c.name]))
  const memberMap = new Map(members.map((m) => [m.id, m.name]))
  const debtMap = new Map(debts.map((d) => [d.id, d.name]))

  const headers = [
    'Fecha',
    'Tipo',
    'Fondo',
    'Periodo Prima',
    'Titular',
    'Categoría',
    'Deuda Vinculada',
    'Gasto Hormiga',
    'Monto',
    'Descripción',
  ]

  const rows = transactions.map((tx) => [
    tx.transaction_date,
    tx.type === 'income'
      ? 'Ingreso'
      : tx.type === 'debt_payment'
        ? 'Abono a deuda'
        : 'Gasto',
    tx.fund_type === 'prima'
      ? 'Prima'
      : tx.fund_type === 'extra'
        ? 'Extra'
        : 'Salario',
    tx.prima_period ?? '',
    tx.member_id ? (memberMap.get(tx.member_id) ?? '') : 'Compartido',
    tx.category_id ? (catMap.get(tx.category_id) ?? '') : '',
    tx.debt_id ? (debtMap.get(tx.debt_id) ?? '') : '',
    tx.is_ant_expense ? 'Sí' : 'No',
    tx.amount,
    tx.description,
  ])

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ]

  // UTF-8 BOM para que Excel en Windows muestre tildes y ñ correctamente
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  })
  const dateStamp = new Date().toISOString().slice(0, 10)
  downloadBlob(blob, `${filenamePrefix}-${dateStamp}.csv`)
}

export function exportTransactionsToJson(params: {
  transactions: Transaction[]
  categories: Category[]
  members: HouseholdMember[]
  debts: Debt[]
  filenamePrefix?: string
}): void {
  const { transactions, categories, members, debts, filenamePrefix = 'finanzas-export' } =
    params
  const payload = {
    exported_at: new Date().toISOString(),
    summary: {
      transactions_count: transactions.length,
      categories_count: categories.length,
      members_count: members.length,
      debts_count: debts.length,
    },
    household_members: members,
    categories,
    debts,
    transactions,
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  })
  const dateStamp = new Date().toISOString().slice(0, 10)
  downloadBlob(blob, `${filenamePrefix}-${dateStamp}.json`)
}
