import {
  Banknote,
  Briefcase,
  Car,
  Coffee,
  CreditCard,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Plane,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Tag,
  Users,
  Utensils,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react'

export interface IconOption {
  name: string
  label: string
  icon: LucideIcon
}

export const CATEGORY_ICONS: IconOption[] = [
  { name: 'wallet', label: 'Billetera', icon: Wallet },
  { name: 'banknote', label: 'Salario', icon: Banknote },
  { name: 'briefcase', label: 'Trabajo', icon: Briefcase },
  { name: 'sparkles', label: 'Prima / Extra', icon: Sparkles },
  { name: 'home', label: 'Vivienda', icon: Home },
  { name: 'zap', label: 'Servicios', icon: Zap },
  { name: 'shopping-cart', label: 'Mercado', icon: ShoppingCart },
  { name: 'utensils', label: 'Comida', icon: Utensils },
  { name: 'coffee', label: 'Café / Hormiga', icon: Coffee },
  { name: 'car', label: 'Transporte', icon: Car },
  { name: 'heart-pulse', label: 'Salud', icon: HeartPulse },
  { name: 'credit-card', label: 'Créditos', icon: CreditCard },
  { name: 'users', label: 'Familia', icon: Users },
  { name: 'film', label: 'Streaming', icon: Film },
  { name: 'plane', label: 'Viajes', icon: Plane },
  { name: 'gift', label: 'Regalos', icon: Gift },
  { name: 'shopping-bag', label: 'Compras', icon: ShoppingBag },
  { name: 'smartphone', label: 'Tecnología', icon: Smartphone },
  { name: 'graduation-cap', label: 'Educación', icon: GraduationCap },
  { name: 'receipt', label: 'Facturas', icon: Receipt },
  { name: 'tag', label: 'General', icon: Tag },
]

const ICON_MAP = new Map<string, LucideIcon>(
  CATEGORY_ICONS.map((item) => [item.name, item.icon]),
)

export function getCategoryIcon(name: string): LucideIcon {
  return ICON_MAP.get(name) ?? Tag
}

export const CATEGORY_COLOR_PRESETS = [
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#f43f5e',
  '#f97316',
  '#f59e0b',
  '#84cc16',
  '#14b8a6',
  '#64748b',
]
