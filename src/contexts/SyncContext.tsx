import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useAuth } from './AuthContext'
import { db } from '../lib/db'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { ensureDefaultCategories } from '../services/seedService'
import { syncHouseholdData } from '../services/syncEngine'

interface SyncContextValue {
  isOnline: boolean
  isSyncing: boolean
  pendingCount: number
  lastSyncedAt: string | null
  lastError: string | null
  triggerSync: () => Promise<void>
}

const SyncContext = createContext<SyncContextValue | undefined>(undefined)

export function SyncProvider({ children }: { children: ReactNode }) {
  const { user, householdId } = useAuth()
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  const [isSyncing, setIsSyncing] = useState(false)
  const [lastError, setLastError] = useState<string | null>(null)

  const pendingCount =
    useLiveQuery(
      () =>
        householdId
          ? db.sync_queue.where('household_id').equals(householdId).count()
          : 0,
      [householdId],
      0,
    ) ?? 0

  const syncMeta = useLiveQuery(
    () => (householdId ? db.household_sync_meta.get(householdId) : undefined),
    [householdId],
  )

  const triggerSync = useCallback(async () => {
    if (!user || !householdId) return
    setIsSyncing(true)
    setLastError(null)
    try {
      let result = await syncHouseholdData(householdId)
      if (result.errors.length === 0) {
        const didSeed = await ensureDefaultCategories(householdId, user.id)
        if (didSeed && !result.offline) {
          result = await syncHouseholdData(householdId)
        }
      }
      if (result.errors.length > 0) {
        setLastError(result.errors[0])
      }
    } catch (err) {
      setLastError(
        err instanceof Error ? err.message : 'Error de sincronización',
      )
    } finally {
      setIsSyncing(false)
    }
  }, [user, householdId])

  // Sincronización inicial al iniciar sesión o cambiar de hogar
  useEffect(() => {
    if (!user || !householdId) return
    void triggerSync()
  }, [user, householdId, triggerSync])

  // Suscripción Realtime por household_id para ver cambios de la pareja casi al instante
  useEffect(() => {
    if (!user || !householdId || !isSupabaseConfigured) return

    let debounceTimer: number | undefined
    const scheduleSync = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer)
      debounceTimer = window.setTimeout(() => {
        void triggerSync()
      }, 600)
    }

    const channel = supabase
      .channel(`household-sync-${householdId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'transactions',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'debts',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'budgets',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'scheduled_payments',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'categories',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'household_members',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'grocery_trips',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'grocery_items',
          filter: `household_id=eq.${householdId}`,
        },
        scheduleSync,
      )
      .subscribe()

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer)
      void supabase.removeChannel(channel)
    }
  }, [user, householdId, triggerSync])

  // Detectar reconexión / desconexión de red automáticamente
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      if (user && householdId) {
        void triggerSync()
      }
    }
    const handleOffline = () => {
      setIsOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [user, householdId, triggerSync])

  // Auto-push cuando hay cambios pendientes y no hay un error bloqueante activo
  useEffect(() => {
    if (!user || !householdId || !isOnline || pendingCount === 0 || isSyncing || lastError) {
      return
    }
    const timer = window.setTimeout(() => {
      void triggerSync()
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [user, householdId, isOnline, pendingCount, isSyncing, lastError, triggerSync])

  return (
    <SyncContext.Provider
      value={{
        isOnline,
        isSyncing,
        pendingCount,
        lastSyncedAt: syncMeta?.last_synced_at ?? null,
        lastError,
        triggerSync,
      }}
    >
      {children}
    </SyncContext.Provider>
  )
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext)
  if (!ctx) {
    throw new Error('useSync debe utilizarse dentro de SyncProvider')
  }
  return ctx
}
