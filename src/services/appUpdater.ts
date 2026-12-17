import { Capacitor } from '@capacitor/core'
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion'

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

const DEFAULT_MANIFEST_URL =
  'https://finanzasapp-psi.vercel.app/releases/version.json'

export function getUpdateManifestUrl(): string {
  const custom = import.meta.env.VITE_UPDATE_MANIFEST_URL?.trim()
  if (custom) return custom
  return isNativeAndroid() ? DEFAULT_MANIFEST_URL : '/releases/version.json'
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export async function fetchLatestReleaseInfo(): Promise<{
  release: RemoteReleaseInfo | null
  error: string | null
}> {
  const res = await checkForAppUpdate()
  if (res.remote) {
    return { release: res.remote, error: null }
  }
  return {
    release: null,
    error: res.error ?? 'No hay una versión publicada disponible todavía.',
  }
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const manifestUrl = getUpdateManifestUrl()
  if (!manifestUrl) {
    return {
      status: 'not_configured',
      currentVersionCode: APP_VERSION_CODE,
      currentVersionName: APP_VERSION_NAME,
    }
  }

  try {
    const separator = manifestUrl.includes('?') ? '&' : '?'
    const response = await fetch(`${manifestUrl}${separator}t=${Date.now()}`, {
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
        : ''

    if (!Number.isFinite(remoteCode) || remoteCode <= 0 || !remoteName || !apkUrl) {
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
