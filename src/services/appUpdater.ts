import { Capacitor } from '@capacitor/core'
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion'
import { isSupabaseConfigured } from '../lib/supabase'

export interface RemoteReleaseInfo {
  versionCode: number
  versionName: string
  releasedAt: string
  notes: string
  apkUrl: string
}

export interface UpdateCheckResult {
  status: 'up_to_date' | 'update_available' | 'not_configured' | 'error'
  currentVersionCode: number
  currentVersionName: string
  remote?: RemoteReleaseInfo
  error?: string
}

export function getReleasesBaseUrl(): string | null {
  const base = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? ''
  if (!isSupabaseConfigured || !base) return null
  return `${base}/storage/v1/object/public/releases`
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const releasesBase = getReleasesBaseUrl()
  if (!releasesBase) {
    return {
      status: 'not_configured',
      currentVersionCode: APP_VERSION_CODE,
      currentVersionName: APP_VERSION_NAME,
    }
  }

  try {
    const response = await fetch(`${releasesBase}/version.json?t=${Date.now()}`, {
      cache: 'no-store',
    })

    if (response.status === 404) {
      return {
        status: 'up_to_date',
        currentVersionCode: APP_VERSION_CODE,
        currentVersionName: APP_VERSION_NAME,
      }
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    const data = (await response.json()) as Partial<RemoteReleaseInfo>
    const remoteCode = Number(data.versionCode ?? 0)
    const remoteName = String(data.versionName ?? '')
    const apkUrl =
      typeof data.apkUrl === 'string' && data.apkUrl.startsWith('http')
        ? data.apkUrl
        : `${releasesBase}/finanzasapp-latest.apk`

    if (!Number.isFinite(remoteCode) || remoteCode <= 0 || !remoteName) {
      throw new Error('Formato de version.json inválido.')
    }

    const remote: RemoteReleaseInfo = {
      versionCode: remoteCode,
      versionName: remoteName,
      releasedAt: String(data.releasedAt ?? ''),
      notes: String(data.notes ?? 'Mejoras generales y correcciones.'),
      apkUrl,
    }

    return {
      status: remote.versionCode > APP_VERSION_CODE ? 'update_available' : 'up_to_date',
      currentVersionCode: APP_VERSION_CODE,
      currentVersionName: APP_VERSION_NAME,
      remote,
    }
  } catch (err) {
    return {
      status: 'error',
      currentVersionCode: APP_VERSION_CODE,
      currentVersionName: APP_VERSION_NAME,
      error:
        err instanceof Error
          ? err.message
          : 'No se pudo consultar actualizaciones.',
    }
  }
}

export function openApkUpdateUrl(apkUrl: string): void {
  const urlWithCacheBust = `${apkUrl}${apkUrl.includes('?') ? '&' : '?'}t=${Date.now()}`
  window.open(urlWithCacheBust, '_blank', 'noopener,noreferrer')
}
