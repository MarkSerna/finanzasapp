import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useAuth } from '../contexts/AuthContext'
import { db } from '../lib/db'
import {
  getNotificationPermissionStatus,
  loadDailyReminderConfig,
  requestNotificationPermission,
  saveDailyReminderConfig,
  sendTestNotification,
  syncPaymentReminders,
  type DailyReminderConfig,
  type NotificationPermissionState,
} from '../services/notifications'
import type { CurrencyCode } from '../types/database'

export function usePaymentReminders() {
  const { user, profile, householdId } = useAuth()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const [permission, setPermission] =
    useState<NotificationPermissionState>('prompt')
  const [scheduledCount, setScheduledCount] = useState(0)
  const [dailyReminder, setDailyReminder] = useState<DailyReminderConfig>(() =>
    loadDailyReminderConfig(),
  )

  const scheduledPayments =
    useLiveQuery(
      () =>
        householdId
          ? db.scheduled_payments
              .where('household_id')
              .equals(householdId)
              .toArray()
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

  const transactions =
    useLiveQuery(
      () =>
        householdId
          ? db.transactions.where('household_id').equals(householdId).toArray()
          : [],
      [householdId],
      [],
    ) ?? []

  useEffect(() => {
    void getNotificationPermissionStatus().then(setPermission)
  }, [])

  useEffect(() => {
    if (!user || permission !== 'granted') return
    void syncPaymentReminders({
      scheduledPayments,
      debts,
      transactions,
      currency,
      dailyReminder,
    }).then((res) => {
      setScheduledCount(res.scheduledCount)
    })
  }, [user, permission, scheduledPayments, debts, transactions, currency, dailyReminder])

  const enableNotifications = useCallback(async () => {
    const nextPermission = await requestNotificationPermission()
    setPermission(nextPermission)
    if (nextPermission === 'granted' && user) {
      const res = await syncPaymentReminders({
        scheduledPayments,
        debts,
        transactions,
        currency,
        dailyReminder,
      })
      setScheduledCount(res.scheduledCount)
    }
    return nextPermission
  }, [user, scheduledPayments, debts, transactions, currency, dailyReminder])

  const updateDailyReminder = useCallback(
    async (next: DailyReminderConfig) => {
      setDailyReminder(next)
      saveDailyReminderConfig(next)
      if (next.enabled && permission === 'prompt') {
        const granted = await requestNotificationPermission()
        setPermission(granted)
      }
    },
    [permission],
  )

  const triggerTestNotification = useCallback(async () => {
    const ok = await sendTestNotification()
    const status = await getNotificationPermissionStatus()
    setPermission(status)
    return ok
  }, [])

  return {
    permission,
    scheduledCount,
    dailyReminder,
    enableNotifications,
    updateDailyReminder,
    triggerTestNotification,
  }
}
