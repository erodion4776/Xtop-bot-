create table if not exists public.engr_ero_access_payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  amount_ngn numeric(12,2) not null default 2000 check (amount_ngn = 2000),
  currency text not null default 'NGN' check (currency = 'NGN'),
  reference text not null unique,
  paystack_transaction_id text,
  status text not null default 'PENDING' check (status in ('PENDING','PAID','FAILED')),
  paid_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists engr_ero_access_payments_student_course_idx
  on public.engr_ero_access_payments(student_id, course_id, status);
alter table public.engr_ero_access_payments enable row level security;