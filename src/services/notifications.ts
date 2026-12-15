import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { CurrencyCode, Debt, ScheduledPayment } from '../types/database'
import { formatCurrency } from '../utils/currency'

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported'

export interface ReminderItem {
  id: number
  key: string
  title: string
  body: string
  triggerAt: Date
  timing: 'day_before' | 'same_day'
}

const WEB_TIMERS: number[] = []
const WEB_SHOWN_STORAGE_KEY = 'finanzas-app-notified-keys'

function hashToNotificationId(input: string): number {
  let hash = 0
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0
  }
  const positive = Math.abs(hash) % 2147483000
  return positive === 0 ? 1 : positive
}

function buildLocalDateAtNine(year: number, monthIndex: number, day: number): Date {
  return new Date(year, monthIndex, day, 9, 0, 0, 0)
}

function parseIsoDueDate(isoDate: string): Date | null {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return null
  return buildLocalDateAtNine(y, m - 1, d)
}

function getNextDebtDueDate(dueDay: number, now = new Date()): Date {
  const year = now.getFullYear()
  const month = now.getMonth()
  const daysInCurrentMonth = new Date(year, month + 1, 0).getDate()
  const clampedCurrent = Math.min(Math.max(1, dueDay), daysInCurrentMonth)
  const candidate = buildLocalDateAtNine(year, month, clampedCurrent)

  const endOfCandidateDay = new Date(year, month, clampedCurrent, 23, 59, 59, 999)
  if (endOfCandidateDay >= now) {
    return candidate
  }

  const nextMonth = month + 1
  const nextYear = nextMonth > 11 ? year + 1 : year
  const normalizedNextMonth = nextMonth % 12
  const daysInNextMonth = new Date(nextYear, normalizedNextMonth + 1, 0).getDate()
  const clampedNext = Math.min(Math.max(1, dueDay), daysInNextMonth)
  return buildLocalDateAtNine(nextYear, normalizedNextMonth, clampedNext)
}

export function buildUpcomingReminders(params: {
  scheduledPayments: ScheduledPayment[]
  debts: Debt[]
  currency: CurrencyCode
  now?: Date
}): ReminderItem[] {
  const { scheduledPayments, debts, currency, now = new Date() } = params
  const items: ReminderItem[] = []

  const addPair = (
    prefix: string,
    label: string,
    amount: number,
    dueDate: Date,
  ) => {
    const amountText =
      amount > 0 ? ` (${formatCurrency(amount, currency)})` : ''
    const dayBefore = new Date(dueDate.getTime())
    dayBefore.setDate(dayBefore.getDate() - 1)

    const dateStamp = `${dueDate.getFullYear()}-${String(dueDate.getMonth() + 1).padStart(2, '0')}-${String(dueDate.getDate()).padStart(2, '0')}`

    // Recordatorio 1 día antes
    const endOfDayBefore = new Date(
      dayBefore.getFullYear(),
      dayBefore.getMonth(),
      dayBefore.getDate(),
      23,
      59,
      59,
    )
    if (endOfDayBefore >= now) {
      const key = `${prefix}:${dateStamp}:day_before`
      items.push({
        id: hashToNotificationId(key),
        key,
        title: `Mañana vence: ${label}`,
        body: `Tienes un pago programado mañana${amountText}.`,
        triggerAt: dayBefore,
        timing: 'day_before',
      })
    }

    // Recordatorio el mismo día
    const endOfDueDay = new Date(
      dueDate.getFullYear(),
      dueDate.getMonth(),
      dueDate.getDate(),
      23,
      59,
      59,
    )
    if (endOfDueDay >= now) {
      const key = `${prefix}:${dateStamp}:same_day`
      items.push({
        id: hashToNotificationId(key),
        key,
        title: `Hoy vence: ${label}`,
        body: `Recuerda realizar tu pago hoy${amountText}.`,
        triggerAt: dueDate,
        timing: 'same_day',
      })
    }
  }

  for (const payment of scheduledPayments) {
    if (payment.status !== 'pending' || !payment.reminder_enabled) continue
    const dueDate = parseIsoDueDate(payment.due_date)
    if (!dueDate) continue
    addPair(`sched:${payment.id}`, payment.title, payment.amount, dueDate)
  }

  for (const debt of debts) {
    if (debt.status !== 'active' || debt.remaining_balance <= 0) continue
    const dueDate = getNextDebtDueDate(debt.due_day, now)
    const amount =
      debt.minimum_payment > 0
        ? Math.min(debt.minimum_payment, debt.remaining_balance)
        : debt.remaining_balance
    addPair(`debt:${debt.id}`, `Cuota ${debt.name}`, amount, dueDate)
  }

  return items.sort((a, b) => a.triggerAt.getTime() - b.triggerAt.getTime())
}

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionState> {
  if (Capacitor.isNativePlatform()) {
    const res = await LocalNotifications.checkPermissions()
    if (res.display === 'granted') return 'granted'
    if (res.display === 'denied') return 'denied'
    return 'prompt'
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }

  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') return 'denied'
  return 'prompt'
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (Capacitor.isNativePlatform()) {
    const res = await LocalNotifications.requestPermissions()
    if (res.display === 'granted') return 'granted'
    if (res.display === 'denied') return 'denied'
    return 'prompt'
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }

  const res = await Notification.requestPermission()
  if (res === 'granted') return 'granted'
  if (res === 'denied') return 'denied'
  return 'prompt'
}

function getShownWebKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(WEB_SHOWN_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as string[]
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

function markWebKeyShown(key: string): void {
  try {
    const keys = getShownWebKeys()
    keys.add(key)
    const trimmed = Array.from(keys).slice(-200)
    window.localStorage.setItem(WEB_SHOWN_STORAGE_KEY, JSON.stringify(trimmed))
  } catch {
    // ignorar si localStorage no está disponible
  }
}

function clearWebTimers(): void {
  while (WEB_TIMERS.length > 0) {
    const id = WEB_TIMERS.pop()
    if (id !== undefined) window.clearTimeout(id)
  }
}

/**
 * Programa recordatorios (1 día antes y el mismo día del vencimiento)
 * usando @capacitor/local-notifications en Android y Notification API en PC Web.
 */
export async function syncPaymentReminders(params: {
  scheduledPayments: ScheduledPayment[]
  debts: Debt[]
  currency: CurrencyCode
}): Promise<{ scheduledCount: number; permission: NotificationPermissionState }> {
  const permission = await getNotificationPermissionStatus()
  if (permission !== 'granted') {
    return { scheduledCount: 0, permission }
  }

  const now = new Date()
  const reminders = buildUpcomingReminders({ ...params, now })

  if (Capacitor.isNativePlatform()) {
    const pending = await LocalNotifications.getPending()
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications })
    }

    const futureReminders = reminders
      .map((item) => {
        const at =
          item.triggerAt.getTime() <= now.getTime()
            ? new Date(now.getTime() + 60_000)
            : item.triggerAt
        return {
          id: item.id,
          title: item.title,
          body: item.body,
          schedule: { at, allowWhileIdle: true },
        }
      })
      .slice(0, 60)

    if (futureReminders.length > 0) {
      await LocalNotifications.schedule({ notifications: futureReminders })
    }

    return { scheduledCount: futureReminders.length, permission }
  }

  // Plataforma PC Web (Notification API)
  clearWebTimers()
  const shownKeys = getShownWebKeys()
  const maxDelayMs = 24 * 60 * 60 * 1000
  let scheduledCount = 0

  for (const item of reminders) {
    if (shownKeys.has(item.key)) continue
    const delay = item.triggerAt.getTime() - now.getTime()

    if (delay <= 0) {
      new Notification(item.title, {
        body: item.body,
        icon: '/favicon.svg',
      })
      markWebKeyShown(item.key)
      scheduledCount += 1
    } else if (delay <= maxDelayMs) {
      const timerId = window.setTimeout(() => {
        if (Notification.permission === 'granted' && !getShownWebKeys().has(item.key)) {
          new Notification(item.title, {
            body: item.body,
            icon: '/favicon.svg',
          })
          markWebKeyShown(item.key)
        }
      }, delay)
      WEB_TIMERS.push(timerId)
      scheduledCount += 1
    }
  }

  return { scheduledCount: reminders.length, permission }
}
