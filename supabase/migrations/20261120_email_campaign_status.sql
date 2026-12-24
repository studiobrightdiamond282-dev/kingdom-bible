-- Status counts let the account service keep one scheduled product update open
-- until every currently opted-in, confirmed reader has reached local 9 AM and the
-- recipient-specific send has completed or exhausted its bounded retry budget.
create or replace function public.kb_product_update_campaign_status(p_campaign_key text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'pending', count(*) filter (
      where log.user_id is null
         or log.status = 'processing'
         or (log.status = 'failed' and log.attempts < 5)
    ),
    'sent', count(*) filter (where log.status = 'sent'),
    'failed', count(*) filter (where log.status = 'failed' and log.attempts >= 5)
  )
  from public.profiles as profile
  join auth.users as account on account.id = profile.id
  left join public.email_campaign_log as log
    on log.user_id = profile.id and log.campaign_key = p_campaign_key
  where p_campaign_key is not null
    and length(p_campaign_key) between 1 and 120
    and account.email is not null
    and account.email_confirmed_at is not null
    and profile.preferences #>> '{emailPreferences,productUpdatesOptIn}' = 'true';
$$;

revoke all on function public.kb_product_update_campaign_status(text) from public, anon, authenticated;
grant execute on function public.kb_product_update_campaign_status(text) to service_role;
