-- Optional scheduled trigger. Apply only after the account service and Edge Function
-- have been deployed. Runs every five minutes so local 9 AM send windows are not
-- rounded to UTC hours or missed in time zones with fractional-hour offsets.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets WHERE name='kb-email-campaign-scheduler'
  ) THEN
    PERFORM vault.create_secret(
      encode(gen_random_bytes(32),'hex'),
      'kb-email-campaign-scheduler',
      'Private trigger token for the KINGDOM BIBLE email campaign scheduler'
    );
  END IF;
END
$do$;

create or replace function public.kb_validate_email_scheduler_token(p_token text)
returns boolean
language sql
stable
security definer
set search_path = public, vault
as $$
  select coalesce(bool_or(decrypted_secret=p_token),false)
  from vault.decrypted_secrets
  where name='kb-email-campaign-scheduler' and p_token is not null;
$$;
revoke all on function public.kb_validate_email_scheduler_token(text) from public, anon, authenticated;
grant execute on function public.kb_validate_email_scheduler_token(text) to service_role;

DO $do$
DECLARE prior_job bigint;
BEGIN
  SELECT jobid INTO prior_job FROM cron.job WHERE jobname='kb-email-campaign-scheduler';
  IF prior_job IS NOT NULL THEN PERFORM cron.unschedule(prior_job); END IF;
  PERFORM cron.schedule(
    'kb-email-campaign-scheduler',
    '*/5 * * * *',
    $job$
      SELECT net.http_post(
        url := 'https://nbfmiribzxaxopqaijkg.supabase.co/functions/v1/kb-email-campaign-scheduler',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'x-kb-scheduler-token',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='kb-email-campaign-scheduler')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );
    $job$
  );
END
$do$;
