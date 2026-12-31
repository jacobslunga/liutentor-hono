-- Apply before deploying the Learn memory UI. No historical chats are imported.
begin;
alter table public.conversations add column memory_disabled boolean not null default false;

create table public.learn_memory_settings (
  user_id uuid primary key references auth.users on delete cascade,
  enabled boolean not null default false,
  revision uuid not null default gen_random_uuid()
);
alter table public.learn_memory_settings enable row level security;
revoke all on public.learn_memory_settings from anon, authenticated;
grant select, insert, update on public.learn_memory_settings to authenticated;
create policy own_settings on public.learn_memory_settings for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.learn_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.learn_memory_settings on delete cascade,
  conversation_id uuid not null references public.conversations on delete cascade,
  course_id uuid references public.study_courses on delete cascade,
  kind text not null check (kind in ('course','recent','preference')),
  summary text not null check (length(summary) between 1 and 240),
  revision uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (conversation_id, kind),
  check ((kind = 'course') = (course_id is not null)),
  check ((kind = 'preference') = (expires_at is null))
);
create index learn_memory_recent on public.learn_memories(user_id, created_at desc);
alter table public.learn_memories enable row level security;
revoke all on public.learn_memories from anon, authenticated;
grant select on public.learn_memories to authenticated;
grant all on public.learn_memories, public.learn_memory_settings to service_role;
create policy own_memories on public.learn_memories for select to authenticated
  using (auth.uid() = user_id and (expires_at is null or expires_at > now()));

-- Serialize late background writes with disabling or clearing memory.
create function public.check_learn_memory() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.learn_memory_settings where user_id = new.user_id
    and enabled and revision = new.revision for update;
  if not found then return null; end if;
  perform 1 from public.conversations where id = new.conversation_id
    and user_id = new.user_id and kind = 'learn' and not memory_disabled
    and (new.kind = 'preference' or course_id is not distinct from new.course_id);
  if not found then return null; end if;
  if tg_op = 'UPDATE' and old.created_at > new.created_at then return null; end if;
  return new;
end $$;
create trigger check_learn_memory before insert or update on public.learn_memories
  for each row execute function public.check_learn_memory();

create function public.forget_learn_memory(memory_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.learn_memory_settings set revision = gen_random_uuid() where user_id = auth.uid();
  delete from public.learn_memories where user_id = auth.uid() and (memory_id is null or id = memory_id);
end $$;
revoke all on function public.forget_learn_memory(uuid) from public;
grant execute on function public.forget_learn_memory(uuid) to authenticated;
commit;

-- Immediate expiry is enforced on reads. Supabase Cron removes expired rows daily.
create extension if not exists pg_cron;
select cron.schedule('purge-learn-memories', '17 3 * * *',
  'delete from public.learn_memories where expires_at <= now()');
