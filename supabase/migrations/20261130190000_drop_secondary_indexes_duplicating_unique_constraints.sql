-- Drop secondary indexes that duplicate existing unique-constraint indexes.
-- The unique constraints remain in place and continue to support these lookups.
drop index if exists public.idx_bdc_slug;
drop index if exists public.idx_exam_config_course;
drop index if exists public.idx_det_hash;
drop index if exists public.idx_demo_sample_responses_lookup;
drop index if exists public.idx_onboard_token;
drop index if exists public.idx_twa_phone;
drop index if exists public.idx_tenants_slug;
drop index if exists public.idx_user_game_stats_phone;