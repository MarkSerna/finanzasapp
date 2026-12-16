import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react'
import { type ReactNode, useState, useRef, useEffect, createElement } from 'react'
import { createPortal } from 'react-dom'

type AlertDialogVariant = 'destructive' | 'warning' | 'info' | 'success'

interface AlertDialogContentProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  variant?: 'destructive' | 'warning' | 'info' | 'success'
  title: string
  description?: ReactNode
  confirmText?: string
  cancelText?: string
  onConfirm?: () => void
  children?: ReactNode
}

const variantStyles: Record<AlertDialogVariant, { border: string; bg: string; iconColor: string; textColor: string; icon: typeof AlertTriangle }> = {
  destructive: {
    border: 'var(--color-rose-light)',
    bg: 'var(--color-bg-card)',
    iconColor: 'var(--color-rose)',
    textColor: 'var(--color-text-primary)',
    icon: AlertTriangle,
  },
  warning: {
    border: 'var(--color-amber-light)',
    bg: 'var(--color-bg-card)',
    iconColor: 'var(--color-amber)',
    textColor: 'var(--color-text-primary)',
    icon: AlertTriangle,
  },
  info: {
    border: 'var(--color-cyan-light)',
    bg: 'var(--color-bg-card)',
    iconColor: 'var(--color-cyan)',
    textColor: 'var(--color-text-primary)',
    icon: Info,
  },
  success: {
    border: 'var(--color-emerald-light)',
    bg: 'var(--color-bg-card)',
    iconColor: 'var(--color-emerald)',
    textColor: 'var(--color-text-primary)',
    icon: CheckCircle2,
  },
}

function AlertDialogContentComponent({
  open,
  onOpenChange,
  variant = 'destructive',
  title,
  description,
  children,
}: Omit<AlertDialogContentProps, 'confirmText' | 'cancelText' | 'onConfirm'>) {
  const styles = variantStyles[variant]
  const overlayRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = ''
    }
  }, [open, onOpenChange])

  useEffect(() => {
    if (open && overlayRef.current) {
      overlayRef.current.focus()
    }
  }, [open])

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === overlayRef.current) onOpenChange(false)
  }

  if (!open) return null

  return createPortal(
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={handleOverlayClick}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alert-dialog-title"
      aria-describedby="alert-dialog-description"
      tabIndex={-1}
    >
      <div
        ref={contentRef}
        className="relative w-full max-w-md rounded-2xl border p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200"
        style={{
          borderColor: styles.border,
          backgroundColor: styles.bg,
          color: styles.textColor,
        }}
      >
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="absolute top-4 right-4 rounded-lg p-1 hover:bg-black/10 hover:bg-white/10 transition-colors"
          style={{ color: 'var(--color-text-muted)' }}
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: `${styles.iconColor}15`,
              color: styles.iconColor,
            }}
          >
            {createElement(styles.icon, { className: 'h-5 w-5' })}
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="alert-dialog-title" className="text-lg font-semibold" style={{ color: styles.textColor }}>
              {title}
            </h2>
          </div>
        </div>

        {description && (
          <p id="alert-dialog-description" className="mt-4 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            {description}
          </p>
        )}

        {children && (
          <div className="mt-4" style={{ color: 'var(--color-text-secondary)' }}>
            {children}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="flex h-10 items-center justify-center rounded-xl border px-4 text-sm font-medium transition-colors"
            style={{
              borderColor: 'var(--color-border-secondary)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="flex h-10 items-center justify-center rounded-xl px-4 text-sm font-semibold text-white transition-colors"
            style={{
              backgroundColor: styles.border,
              color: 'white',
            }}
          >
            Continuar
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

interface AlertDialogRootProps {
  children: (props: { open: boolean; onOpenChange: (open: boolean) => void }) => React.ReactElement
}

export function AlertDialog({ children }: AlertDialogRootProps) {
  const [open, setOpen] = useState(false)
  return children({ open, onOpenChange: setOpen })
}

export function AlertDialogTrigger({ children }: { children: React.ReactElement }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {children}
      {open && <AlertDialogContentComponent open={true} onOpenChange={setOpen} title="" />}
    </>
  )
}

export function AlertDialogContent(props: AlertDialogContentProps) {
  return <AlertDialogContentComponent {...props} />
}

export type { AlertDialogContentProps }