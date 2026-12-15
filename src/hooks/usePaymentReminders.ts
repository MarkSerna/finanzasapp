import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useAuth } from '../contexts/AuthContext'
import { db } from '../lib/db'
import {
  getNotificationPermissionStatus,
  requestNotificationPermission,
  syncPaymentReminders,
  type NotificationPermissionState,
} from '../services/notifications'
import type { CurrencyCode } from '../types/database'

export function usePaymentReminders() {
  const { user, profile, householdId } = useAuth()
  const currency: CurrencyCode = profile?.currency ?? 'COP'

  const [permission, setPermission] =
    useState<NotificationPermissionState>('prompt')
  const [scheduledCount, setScheduledCount] = useState(0)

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

  useEffect(() => {
    void getNotificationPermissionStatus().then(setPermission)
  }, [])

  useEffect(() => {
    if (!user || permission !== 'granted') return
    void syncPaymentReminders({ scheduledPayments, debts, currency }).then(
      (res) => {
        setScheduledCount(res.scheduledCount)
      },
    )
  }, [user, permission, scheduledPayments, debts, currency])

  const enableNotifications = useCallback(async () => {
    const nextPermission = await requestNotificationPermission()
    setPermission(nextPermission)
    if (nextPermission === 'granted' && user) {
      const res = await syncPaymentReminders({
        scheduledPayments,
        debts,
        currency,
      })
      setScheduledCount(res.scheduledCount)
    }
    return nextPermission
  }, [user, scheduledPayments, debts, currency])

  return {
    permission,
    scheduledCount,
    enableNotifications,
  }
}
