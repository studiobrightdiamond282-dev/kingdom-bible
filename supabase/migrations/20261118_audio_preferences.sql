-- Persist Audio Bible preferences and listening-plan progress in each account's
-- existing RLS-protected workspace row. The JSON object contains no audio files.
alter table public.user_workspaces
  add column if not exists audio_preferences jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.user_workspaces'::regclass
       and conname = 'user_workspaces_audio_preferences_object'
  ) then
    alter table public.user_workspaces
      add constraint user_workspaces_audio_preferences_object
      check (jsonb_typeof(audio_preferences) = 'object');
  end if;
end
$$;
