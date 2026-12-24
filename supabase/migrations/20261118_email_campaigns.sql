-- KINGDOM BIBLE email campaign state, private to the account service.
-- User consents and dates are stored in profiles.preferences.emailPreferences under
-- existing profile RLS; campaign send logs and Auth email lookups remain service-only.

create table if not exists public.email_campaign_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_key text not null check (length(campaign_key) between 1 and 120),
  category text not null check (category in ('celebration','product_update')),
  status text not null default 'processing' check (status in ('processing','sent','failed')),
  attempts integer not null default 1 check (attempts between 1 and 100),
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, campaign_key)
);

alter table public.email_campaign_log enable row level security;
revoke all on public.email_campaign_log from public, anon, authenticated;
grant select, insert, update, delete on public.email_campaign_log to service_role;

create or replace function public.kb_email_campaign_recipients()
returns table(user_id uuid, email text, display_name text, email_preferences jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select p.id,
         u.email::text,
         coalesce(nullif(p.display_name,''), nullif(u.raw_user_meta_data ->> 'display_name',''), split_part(u.email,'@',1))::text,
         coalesce(p.preferences -> 'emailPreferences','{}'::jsonb)
  from public.profiles p
  join auth.users u on u.id = p.id
  where u.email is not null
    and u.email_confirmed_at is not null
  order by p.id;
$$;
revoke all on function public.kb_email_campaign_recipients() from public, anon, authenticated;
grant execute on function public.kb_email_campaign_recipients() to service_role;

create or replace function public.kb_claim_email_campaign(p_user_id uuid, p_campaign_key text, p_category text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed_user uuid;
begin
  if p_category not in ('celebration','product_update') or p_campaign_key is null or length(p_campaign_key) not between 1 and 120 then
    return false;
  end if;
  insert into public.email_campaign_log(user_id,campaign_key,category,status,attempts,created_at,updated_at)
  values(p_user_id,p_campaign_key,p_category,'processing',1,now(),now())
  on conflict(user_id,campaign_key) do update
    set status='processing', attempts=public.email_campaign_log.attempts+1, last_error=null, updated_at=now()
    where (public.email_campaign_log.status='failed' and public.email_campaign_log.attempts<5)
       or (public.email_campaign_log.status='processing' and public.email_campaign_log.updated_at<now()-interval '30 minutes')
  returning user_id into claimed_user;
  return claimed_user is not null;
end;
$$;
revoke all on function public.kb_claim_email_campaign(uuid,text,text) from public, anon, authenticated;
grant execute on function public.kb_claim_email_campaign(uuid,text,text) to service_role;

create or replace function public.kb_complete_email_campaign(p_user_id uuid, p_campaign_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare updated_count integer;
begin
  update public.email_campaign_log
     set status='sent', sent_at=now(), updated_at=now(), last_error=null
   where user_id=p_user_id and campaign_key=p_campaign_key and status='processing';
  get diagnostics updated_count = row_count;
  return updated_count=1;
end;
$$;
revoke all on function public.kb_complete_email_campaign(uuid,text) from public, anon, authenticated;
grant execute on function public.kb_complete_email_campaign(uuid,text) to service_role;

create or replace function public.kb_fail_email_campaign(p_user_id uuid, p_campaign_key text, p_error text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare updated_count integer;
begin
  update public.email_campaign_log
     set status='failed', updated_at=now(), last_error=left(coalesce(p_error,'Email delivery failed'),240)
   where user_id=p_user_id and campaign_key=p_campaign_key and status='processing';
  get diagnostics updated_count = row_count;
  return updated_count=1;
end;
$$;
revoke all on function public.kb_fail_email_campaign(uuid,text,text) from public, anon, authenticated;
grant execute on function public.kb_fail_email_campaign(uuid,text,text) to service_role;

create or replace function public.kb_unsubscribe_email(p_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare updated_count integer;
begin
  if p_token is null or length(p_token)<32 or length(p_token)>256 then return null; end if;
  update public.profiles p
     set preferences=jsonb_set(
       p.preferences,
       '{emailPreferences}',
       coalesce(p.preferences->'emailPreferences','{}'::jsonb) || jsonb_build_object('celebrationOptIn',false,'consentUpdatedAt',now()),
       true
     ), updated_at=now()
   where p.preferences #>> '{emailPreferences,celebrationUnsubscribeToken}'=p_token;
  get diagnostics updated_count = row_count;
  if updated_count>0 then return 'celebration'; end if;
  update public.profiles p
     set preferences=jsonb_set(
       p.preferences,
       '{emailPreferences}',
       coalesce(p.preferences->'emailPreferences','{}'::jsonb) || jsonb_build_object('productUpdatesOptIn',false,'consentUpdatedAt',now()),
       true
     ), updated_at=now()
   where p.preferences #>> '{emailPreferences,productUpdatesUnsubscribeToken}'=p_token;
  get diagnostics updated_count = row_count;
  if updated_count>0 then return 'product_update'; end if;
  return null;
end;
$$;
revoke all on function public.kb_unsubscribe_email(text) from public, anon, authenticated;
grant execute on function public.kb_unsubscribe_email(text) to service_role;
