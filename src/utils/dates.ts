export function getTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getCurrentPrimaPeriod(date = new Date()): string {
  const year = date.getFullYear()
  const semester = date.getMonth() < 6 ? 'S1' : 'S2'
  return `${year}-${semester}`
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '—'
  const parts = isoDate.split('-')
  if (parts.length !== 3) return isoDate
  const [y, m, d] = parts
  const months = [
    'ene',
    'feb',
    'mar',
    'abr',
    'may',
    'jun',
    'jul',
    'ago',
    'sep',
    'oct',
    'nov',
    'dic',
  ]
  const monthIdx = Number(m) - 1
  return `${Number(d)} ${months[monthIdx] ?? m} ${y}`
}

export const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]

export function getNextRecurrenceDate(
  isoDate: string,
  recurrence: 'once' | 'weekly' | 'biweekly' | 'monthly' | 'yearly',
): string | null {
  if (recurrence === 'once') return null
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return null
  const next = new Date(y, m - 1, d)
  if (recurrence === 'weekly') next.setDate(next.getDate() + 7)
  if (recurrence === 'biweekly') next.setDate(next.getDate() + 14)
  if (recurrence === 'monthly') next.setMonth(next.getMonth() + 1)
  if (recurrence === 'yearly') next.setFullYear(next.getFullYear() + 1)

  const ny = next.getFullYear()
  const nm = String(next.getMonth() + 1).padStart(2, '0')
  const nd = String(next.getDate()).padStart(2, '0')
  return `${ny}-${nm}-${nd}`
}
