begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to service_role;

create table public.diary_profiles (
  id uuid primary key default gen_random_uuid(),
  username text unique not null check (username ~ '^[a-z0-9_.-]{2,32}$'),
  pin_hash text not null,
  failures int not null default 0,
  retry_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.diary_sessions (
  token_hash text primary key,
  owner uuid not null references public.diary_profiles on delete cascade,
  expires timestamptz not null default now() + interval '7 days'
);
create index diary_expiry on public.diary_sessions(expires);
create table public.diary_entries (
  id uuid primary key,
  owner uuid not null references public.diary_profiles on delete cascade,
  dish text not null check(char_length(dish)<=80),
  wings smallint not null check(wings between 1 and 20),
  created_at timestamptz not null default now()
);
create index diary_gallery on public.diary_entries(owner,created_at desc);
alter table public.diary_profiles enable row level security;
alter table public.diary_sessions enable row level security;
alter table public.diary_entries enable row level security;
revoke all on public.diary_profiles,public.diary_sessions,public.diary_entries from public,anon,authenticated;
grant select,insert,update,delete on public.diary_profiles,public.diary_sessions,public.diary_entries to service_role;

-- Only the Edge Function can create sessions. Serialize guesses for each profile.
create function public.diary_login(handle text, pin_secret text, registering boolean, session_hash text)
returns text language plpgsql set search_path='' as $$
declare
  profile public.diary_profiles;
begin
  if registering then
    perform pg_advisory_xact_lock(96327741);
    if (select count(*) from public.diary_profiles where created_at > now()-interval '1 hour') >= 30 then
      return 'busy';
    end if;
    insert into public.diary_profiles(username,pin_hash)
      values(handle,extensions.crypt(pin_secret,extensions.gen_salt('bf',10)))
      on conflict(username) do nothing returning * into profile;
    if not found then return 'taken'; end if;
  else
    select * into profile from public.diary_profiles where username=handle for update;
    if not found then return 'invalid'; end if;
    if profile.retry_at>now() then return 'locked'; end if;
    if extensions.crypt(pin_secret,profile.pin_hash) is distinct from profile.pin_hash then
      update public.diary_profiles
        set failures=failures+1,
            retry_at=case when failures>=4 then now()+interval '15 minutes' end
        where id=profile.id;
      return 'invalid';
    end if;
    update public.diary_profiles set failures=0,retry_at=null where id=profile.id;
  end if;
  delete from public.diary_sessions where expires<=now();
  insert into public.diary_sessions(owner,token_hash) values(profile.id,session_hash);
  return 'ok';
end $$;
revoke all on function public.diary_login(text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.diary_login(text,text,boolean,text) to service_role;
commit;
