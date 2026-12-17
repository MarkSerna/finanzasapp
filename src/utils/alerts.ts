import Oura from 'oura-ui'

export function configureAlertsTheme(resolvedTheme: 'light' | 'dark'): void {
  Oura.configure({
    theme: resolvedTheme === 'dark' ? 'dark-glass' : 'light-glass',
    locale: 'es',
    accent: '#10b981',
    position: 'top-right',
  })
}

export async function confirmDialog(params: {
  title: string
  text: string
  confirmText?: string
  cancelText?: string
  icon?: 'warning' | 'error' | 'info' | 'success'
}): Promise<boolean> {
  const result = await Oura.confirm({
    title: params.title,
    text: params.text,
    icon: params.icon ?? 'warning',
    confirmButtonText: params.confirmText ?? 'Confirmar',
    cancelButtonText: params.cancelText ?? 'Cancelar',
  })
  return Boolean(result?.isConfirmed)
}

export async function alertDialog(params: {
  title: string
  text: string
  confirmText?: string
  icon?: 'warning' | 'error' | 'info' | 'success'
}): Promise<void> {
  await Oura.fire({
    title: params.title,
    text: params.text,
    icon: params.icon ?? 'error',
    confirmButtonText: params.confirmText ?? 'Entendido',
  })
}

export function notifySuccess(title: string, text?: string): void {
  Oura.success(title, text)
}

export function notifyError(title: string, text?: string): void {
  Oura.error(title, text)
}

export function notifyInfo(title: string, text?: string): void {
  Oura.info(title, text)
}
