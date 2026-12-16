import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react'
import { type ReactNode } from 'react'

export type AlertVariant = 'default' | 'destructive' | 'success' | 'warning' | 'info'

export interface AlertProps {
  variant?: AlertVariant
  title?: string
  description?: ReactNode
  children?: ReactNode
  onClose?: () => void
  className?: string
}

const variantStyles: Record<AlertVariant, { border: string; bg: string; iconColor: string; textColor: string; icon: typeof AlertCircle }> = {
  default: {
    border: 'var(--color-border-primary)',
    bg: 'var(--color-bg-card)',
    iconColor: 'var(--color-text-tertiary)',
    textColor: 'var(--color-text-primary)',
    icon: AlertCircle,
  },
  destructive: {
    border: 'var(--color-rose-light)',
    bg: 'var(--color-rose-bg)',
    iconColor: 'var(--color-rose)',
    textColor: 'var(--color-rose-text)',
    icon: AlertTriangle,
  },
  success: {
    border: 'var(--color-emerald-light)',
    bg: 'var(--color-emerald-bg)',
    iconColor: 'var(--color-emerald)',
    textColor: 'var(--color-emerald-text)',
    icon: CheckCircle2,
  },
  warning: {
    border: 'var(--color-amber-light)',
    bg: 'var(--color-amber-bg)',
    iconColor: 'var(--color-amber)',
    textColor: 'var(--color-amber-text)',
    icon: AlertTriangle,
  },
  info: {
    border: 'var(--color-cyan-light)',
    bg: 'var(--color-cyan-bg)',
    iconColor: 'var(--color-cyan)',
    textColor: 'var(--color-cyan-text)',
    icon: Info,
  },
}

export function Alert({
  variant = 'default',
  title,
  description,
  children,
  onClose,
  className = '',
}: AlertProps) {
  const styles = variantStyles[variant]
  const Icon = styles.icon

  return (
    <div
      className={`relative flex w-full items-start gap-3 rounded-xl border p-4 ${className}`}
      role="alert"
      style={{
        borderColor: styles.border,
        backgroundColor: styles.bg,
        color: styles.textColor,
      }}
    >
      <Icon
        className="h-5 w-5 shrink-0 mt-0.5 flex-shrink-0"
        style={{ color: styles.iconColor }}
      />
      <div className="flex-1 min-w-0">
        {title && (
          <h4 className="mb-1 text-sm font-semibold" style={{ color: styles.textColor }}>
            {title}
          </h4>
        )}
        {description && (
          <p className="text-sm" style={{ color: styles.textColor }}>
            {description}
          </p>
        )}
        {children}
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 rounded-lg p-1 hover:bg-black/10 hover:bg-white/10 transition-colors"
          style={{ color: styles.iconColor }}
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}

export function AlertTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <h4 className={`mb-1 text-sm font-semibold ${className}`}>{children}</h4>
}

export function AlertDescription({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`text-sm ${className}`}>{children}</p>
}