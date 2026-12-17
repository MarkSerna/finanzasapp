-- ============================================================================
-- FinanzasApp - Migración: Abono a Cuota vs. Abono a Capital en Deudas
-- Ejecutar en Supabase -> SQL Editor (idempotente y preserva datos existentes)
-- ============================================================================

-- 1. Configurar si la deuda permite abonos parciales que descuentan la cuota del mes
alter table public.debts
  add column if not exists allows_partial_installment boolean not null default true;

-- 2. Distinguir tipo de abono en transacciones de deuda:
--    'installment' = Abono a la cuota del mes (descuenta saldo + cuota pendiente del ciclo)
--    'capital'     = Abono directo a capital (descuenta saldo total, no descuenta la cuota del mes)
alter table public.transactions
  add column if not exists debt_payment_type text;

alter table public.transactions
  drop constraint if exists transactions_debt_payment_type_check;

alter table public.transactions
  add constraint transactions_debt_payment_type_check
  check (debt_payment_type is null or debt_payment_type in ('installment', 'capital'));

-- Backfill seguro para abonos a deuda existentes
update public.transactions
set debt_payment_type = 'installment'
where type = 'debt_payment'
  and debt_payment_type is null;
