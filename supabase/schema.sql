-- KINGDOM BIBLE Supabase schema
-- Idempotent. Run in SQL Editor or as the `kingdom_bible_auth_workspace_v1` migration.
-- Browser requests use only a public publishable key. User-owned rows are guarded
-- by auth.uid() RLS; the premium store snapshot is reserved for Render service_role.

create or replace function public.kb_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  preferred_translation text not null default 'kjv'
    check (preferred_translation in ('kjv','asv','web','bsb','dby','ylt','gnv')),
  language_code text not null default 'en',
  accent text not null default 'en-NG',
  appearance_theme text not null default 'dark'
    check (appearance_theme in ('light','dark','sepia','amoled','contrast')),
  devotional_track text not null default 'adult'
    check (devotional_track in ('adult','youth')),
  preferred_ministry_theme text not null default 'royal'
    check (preferred_ministry_theme in ('royal','dark','light','transparent','sunset','noir')),
  preferences jsonb not null default '{}'::jsonb
    check (jsonb_typeof(preferences) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ministry_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  church_name text not null default 'KINGDOM BIBLE',
  speaker_name text not null default '',
  sermon_title text not null default '',
  theme text not null default 'royal'
    check (theme in ('royal','dark','light','transparent','sunset','noir')),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  bookmarks jsonb not null default '{}'::jsonb check (jsonb_typeof(bookmarks) = 'object'),
  highlights jsonb not null default '{}'::jsonb check (jsonb_typeof(highlights) = 'object'),
  notes jsonb not null default '{}'::jsonb check (jsonb_typeof(notes) = 'object'),
  prayer_entries jsonb not null default '[]'::jsonb check (jsonb_typeof(prayer_entries) = 'array'),
  reading_plan_progress jsonb not null default '{}'::jsonb check (jsonb_typeof(reading_plan_progress) = 'object'),
  reading_history jsonb not null default '[]'::jsonb check (jsonb_typeof(reading_history) = 'array'),
  reading_days jsonb not null default '[]'::jsonb check (jsonb_typeof(reading_days) = 'array'),
  chapters_read jsonb not null default '[]'::jsonb check (jsonb_typeof(chapters_read) = 'array'),
  favorites jsonb not null default '{}'::jsonb check (jsonb_typeof(favorites) = 'object'),
  devotional_done jsonb not null default '[]'::jsonb check (jsonb_typeof(devotional_done) = 'array'),
  quiz_stats jsonb not null default '{}'::jsonb check (jsonb_typeof(quiz_stats) = 'object'),
  custom_plans jsonb not null default '[]'::jsonb check (jsonb_typeof(custom_plans) = 'array'),
  presentation_history jsonb not null default '[]'::jsonb check (jsonb_typeof(presentation_history) = 'array'),
  study_history jsonb not null default '[]'::jsonb check (jsonb_typeof(study_history) = 'array'),
  last_reader jsonb not null default '{}'::jsonb check (jsonb_typeof(last_reader) = 'object'),
  audio_preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(audio_preferences) = 'object'),
  updated_at timestamptz not null default now()
);

-- Entitlements are readable only by their owner. The browser has no write policy;
-- Render's service_role owns changes from verified payments/admin grants. The opaque
-- JSON keeps migration parity with the existing trial, subscription, referral and
-- usage records without exposing bank details or password hashes to clients.
create table if not exists public.account_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  legacy_account_id text unique,
  plan text not null default 'trial',
  status text not null default 'trial'
    check (status in ('trial','active','expired','admin','suspended')),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  subscription jsonb not null default '{}'::jsonb check (jsonb_typeof(subscription) = 'object'),
  referral_wallet jsonb not null default '{}'::jsonb check (jsonb_typeof(referral_wallet) = 'object'),
  ai_usage jsonb not null default '{}'::jsonb check (jsonb_typeof(ai_usage) = 'object'),
  voice_usage jsonb not null default '{}'::jsonb check (jsonb_typeof(voice_usage) = 'object'),
  migrated_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Private operational snapshot. It can contain legacy password hashes, admin audit
-- data and payout details, so RLS is enabled without any anon/authenticated policy.
-- Only the Render service_role may access it. Render continues to run the billing
-- and Ministry APIs; after the one-time import, this table is the durable source for
-- the complete premium store and its existing account/entitlement records.
create table if not exists public.kingdom_bible_server_state (
  store_id text primary key check (store_id = 'production'),
  store jsonb not null default '{}'::jsonb check (jsonb_typeof(store) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.ministry_settings enable row level security;
alter table public.user_workspaces enable row level security;
alter table public.account_entitlements enable row level security;
alter table public.kingdom_bible_server_state enable row level security;

-- Always replace the named policies so rerunning this file preserves the intended
-- ownership checks rather than accumulating weaker duplicate policies.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using ((select auth.uid()) = id);

drop policy if exists "ministry_settings_select_own" on public.ministry_settings;
create policy "ministry_settings_select_own" on public.ministry_settings
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "ministry_settings_insert_own" on public.ministry_settings;
create policy "ministry_settings_insert_own" on public.ministry_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "ministry_settings_update_own" on public.ministry_settings;
create policy "ministry_settings_update_own" on public.ministry_settings
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "ministry_settings_delete_own" on public.ministry_settings;
create policy "ministry_settings_delete_own" on public.ministry_settings
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "user_workspaces_select_own" on public.user_workspaces;
create policy "user_workspaces_select_own" on public.user_workspaces
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "user_workspaces_insert_own" on public.user_workspaces;
create policy "user_workspaces_insert_own" on public.user_workspaces
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "user_workspaces_update_own" on public.user_workspaces;
create policy "user_workspaces_update_own" on public.user_workspaces
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "user_workspaces_delete_own" on public.user_workspaces;
create policy "user_workspaces_delete_own" on public.user_workspaces
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "account_entitlements_select_own" on public.account_entitlements;
create policy "account_entitlements_select_own" on public.account_entitlements
  for select to authenticated using ((select auth.uid()) = user_id);

-- Remove ambient/default grants first. RLS is the main boundary, while grants make
-- the intended browser permissions explicit even if project default grants change.
revoke all on public.profiles from public, anon, authenticated;
revoke all on public.ministry_settings from public, anon, authenticated;
revoke all on public.user_workspaces from public, anon, authenticated;
revoke all on public.account_entitlements from public, anon, authenticated;
revoke all on public.kingdom_bible_server_state from public, anon, authenticated;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.ministry_settings to authenticated;
grant select, insert, update, delete on public.user_workspaces to authenticated;
grant select on public.account_entitlements to authenticated;
grant select, insert, update, delete on public.account_entitlements to service_role;
grant select, insert, update, delete on public.kingdom_bible_server_state to service_role;

create or replace function public.kb_create_user_rows()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), nullif(new.raw_user_meta_data ->> 'full_name', ''), '')
  )
  on conflict (id) do nothing;

  insert into public.ministry_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.user_workspaces (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function public.kb_create_user_rows() from public, anon, authenticated;
drop trigger if exists kb_auth_user_created on auth.users;
create trigger kb_auth_user_created
  after insert on auth.users
  for each row execute function public.kb_create_user_rows();

drop trigger if exists kb_profiles_updated_at on public.profiles;
create trigger kb_profiles_updated_at before update on public.profiles
  for each row execute function public.kb_touch_updated_at();
drop trigger if exists kb_ministry_settings_updated_at on public.ministry_settings;
create trigger kb_ministry_settings_updated_at before update on public.ministry_settings
  for each row execute function public.kb_touch_updated_at();
drop trigger if exists kb_user_workspaces_updated_at on public.user_workspaces;
create trigger kb_user_workspaces_updated_at before update on public.user_workspaces
  for each row execute function public.kb_touch_updated_at();
drop trigger if exists kb_account_entitlements_updated_at on public.account_entitlements;
create trigger kb_account_entitlements_updated_at before update on public.account_entitlements
  for each row execute function public.kb_touch_updated_at();
drop trigger if exists kb_server_state_updated_at on public.kingdom_bible_server_state;
create trigger kb_server_state_updated_at before update on public.kingdom_bible_server_state
  for each row execute function public.kb_touch_updated_at();
