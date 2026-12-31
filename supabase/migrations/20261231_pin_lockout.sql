-- Locks an account for 15 minutes after 5 wrong PINs in a row.
alter table public.app_users add column if not exists failed_logins integer not null default 0;
alter table public.app_users add column if not exists locked_until timestamptz;

-- Counts a login attempt before the PIN is checked, in one step, so parallel guesses can't slip through.
-- Returns false while the account is locked.
create or replace function public.login_attempt(uid uuid) returns boolean
language plpgsql set search_path = '' as $$
declare allowed boolean;
begin
  update public.app_users set
    failed_logins = case when locked_until is not null then 1 else failed_logins + 1 end,
    locked_until = case when locked_until is null and failed_logins + 1 >= 5 then now() + interval '15 minutes' else null end
  where id = uid and (locked_until is null or locked_until <= now())
  returning true into allowed;
  return coalesce(allowed, false);
end $$;
revoke all on function public.login_attempt(uuid) from public, anon, authenticated;
grant execute on function public.login_attempt(uuid) to service_role;
