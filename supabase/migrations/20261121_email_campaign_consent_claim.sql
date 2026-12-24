-- Recheck consent, address verification, and the current category token while
-- claiming each send. This closes the race where an unsubscribe or preference
-- change lands after the recipient snapshot but before the mail-provider request.
create or replace function public.kb_claim_email_campaign_v2(
  p_user_id uuid,
  p_campaign_key text,
  p_category text,
  p_unsubscribe_token text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed_user uuid;
begin
  if p_category not in ('celebration','product_update')
     or p_campaign_key is null
     or length(p_campaign_key) not between 1 and 120
     or p_unsubscribe_token !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;

  if p_category = 'celebration' then
    perform 1
      from public.profiles as profile
      join auth.users as account on account.id = profile.id
     where profile.id = p_user_id
       and account.email is not null
       and account.email_confirmed_at is not null
       and profile.preferences #>> '{emailPreferences,celebrationOptIn}' = 'true'
       and profile.preferences #>> '{emailPreferences,celebrationUnsubscribeToken}' = p_unsubscribe_token
       for update of profile;
  else
    perform 1
      from public.profiles as profile
      join auth.users as account on account.id = profile.id
     where profile.id = p_user_id
       and account.email is not null
       and account.email_confirmed_at is not null
       and profile.preferences #>> '{emailPreferences,productUpdatesOptIn}' = 'true'
       and profile.preferences #>> '{emailPreferences,productUpdatesUnsubscribeToken}' = p_unsubscribe_token
       for update of profile;
  end if;

  if not found then
    return false;
  end if;

  insert into public.email_campaign_log(user_id,campaign_key,category,status,attempts,created_at,updated_at)
  values(p_user_id,p_campaign_key,p_category,'processing',1,now(),now())
  on conflict(user_id,campaign_key) do update
    set status='processing', attempts=public.email_campaign_log.attempts+1,
        last_error=null, updated_at=now()
    where (public.email_campaign_log.status='failed' and public.email_campaign_log.attempts<5)
       or (public.email_campaign_log.status='processing' and public.email_campaign_log.updated_at<now()-interval '30 minutes')
  returning user_id into claimed_user;

  return claimed_user is not null;
end;
$$;

revoke all on function public.kb_claim_email_campaign_v2(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.kb_claim_email_campaign_v2(uuid,text,text,text) to service_role;
