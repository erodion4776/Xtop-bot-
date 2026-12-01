alter table public.student_courses
  add column if not exists web_access_started_at timestamptz,
  add column if not exists web_access_expires_at timestamptz;

create index if not exists student_courses_web_access_expiry_idx
  on public.student_courses (web_access_expires_at)
  where web_access_expires_at is not null;