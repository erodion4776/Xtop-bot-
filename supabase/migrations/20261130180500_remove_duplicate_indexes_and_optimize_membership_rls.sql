-- Remove redundant duplicate indexes while preserving one equivalent index
-- for every affected access path. The courses uniqueness guarantee remains.
drop index if exists public.idx_agent_requests_contact;
drop index if exists public.idx_att_student;
drop index if exists public.idx_course_lessons_course;
drop index if exists public.idx_cr_date;
drop index if exists public.idx_cr_entity;
drop index if exists public.idx_courses_code;
drop index if exists public.idx_game_sessions_phone;
drop index if exists public.idx_leads_contact;
drop index if exists public.idx_lmat_lesson;
drop index if exists public.idx_lm_lesson;
drop index if exists public.idx_lpq_lesson;
drop index if exists public.idx_ls_lesson;
drop index if exists public.idx_messages_contact;
drop index if exists public.idx_phone_last;
drop index if exists public.idx_pp_service_type;
drop index if exists public.idx_quotations_lead;
drop index if exists public.idx_ugs_phone;

drop policy if exists "Members view own membership" on public.tenant_members;
create policy "Members view own membership"
on public.tenant_members
for select
to authenticated
using (user_id = (select auth.uid()) and is_active = true);