export type CurrencyCode = 'COP' | 'USD' | 'EUR' | 'MXN'
export type CategoryType = 'income' | 'expense'
export type TransactionType = 'income' | 'expense' | 'debt_payment'
export type FundType = 'salary' | 'prima' | 'extra'
export type RateType = 'EA' | 'MV'
export type DebtStatus = 'active' | 'paid' | 'paused'
export type DebtPaymentType = 'installment' | 'capital'
export type RecurrenceType = 'once' | 'weekly' | 'biweekly' | 'monthly' | 'yearly'
export type ScheduledPaymentStatus = 'pending' | 'paid' | 'overdue' | 'cancelled'
export type HouseholdRole = 'owner' | 'member'

export interface Household {
  id: string
  name: string
  created_by: string
  created_at: string
  updated_at: string
}

export interface HouseholdAccount {
  user_id: string
  full_name: string
  role: HouseholdRole
  joined_at: string
}

export interface HouseholdInvite {
  code: string
  expires_at: string
}

export interface Profile {
  id: string
  full_name: string
  currency: CurrencyCode
  locale: string
  monthly_income_goal: number
  ant_expense_threshold: number
  active_household_id: string | null
  created_at: string
  updated_at: string
}

export interface HouseholdMember {
  id: string
  household_id: string
  user_id: string
  name: string
  color: string
  is_default: boolean
  created_at: string
  updated_at: string
}

export interface Category {
  id: string
  household_id: string
  user_id: string
  name: string
  color: string
  icon: string
  type: CategoryType
  is_essential: boolean
  created_at: string
  updated_at: string
}

export interface Debt {
  id: string
  household_id: string
  user_id: string
  member_id: string | null
  name: string
  total_amount: number
  remaining_balance: number
  interest_rate: number
  rate_type: RateType
  minimum_payment: number
  due_day: number
  allows_partial_installment?: boolean
  term_months: number | null
  start_date: string | null
  status: DebtStatus
  notes: string
  created_at: string
  updated_at: string
}

export interface Transaction {
  id: string
  household_id: string
  user_id: string
  member_id: string | null
  category_id: string | null
  debt_id: string | null
  debt_payment_type?: DebtPaymentType | null
  type: TransactionType
  fund_type: FundType
  prima_period: string | null
  is_ant_expense: boolean
  amount: number
  description: string
  transaction_date: string
  created_at: string
  updated_at: string
}

export interface ScheduledPayment {
  id: string
  household_id: string
  user_id: string
  member_id: string | null
  category_id: string | null
  debt_id: string | null
  title: string
  amount: number
  fund_type: FundType
  due_date: string
  recurrence: RecurrenceType
  status: ScheduledPaymentStatus
  reminder_enabled: boolean
  created_at: string
  updated_at: string
}

export interface Budget {
  id: string
  household_id: string
  user_id: string
  category_id: string
  month: number
  year: number
  limit_amount: number
  created_at: string
  updated_at: string
}

export interface GroceryTrip {
  id: string
  household_id: string
  user_id: string
  member_id: string | null
  store_name: string
  trip_date: string
  total_amount: number
  transaction_id: string | null
  notes: string
  created_at: string
  updated_at: string
}

export interface GroceryItem {
  id: string
  trip_id: string
  household_id: string
  user_id: string
  product_name: string
  normalized_name: string
  quantity: number
  unit_price: number
  total_price: number
  created_at: string
  updated_at: string
}
