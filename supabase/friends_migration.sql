begin;

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  check (requester_id <> addressee_id)
);

create unique index friendships_pair on public.friendships
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_out on public.friendships (requester_id, status);
create index friendships_in on public.friendships (addressee_id, status);

alter table public.friendships enable row level security;
revoke all on public.friendships from public, anon, authenticated;
grant select, delete, insert (requester_id, addressee_id, status),
  update (status) on public.friendships to authenticated;

create policy participants on public.friendships for select to authenticated
  using (auth.uid() in (requester_id, addressee_id));
create policy send_request on public.friendships for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');
create policy accept_request on public.friendships for update to authenticated
  using (addressee_id = auth.uid() and status = 'pending')
  with check (addressee_id = auth.uid() and status = 'accepted');
create policy remove_relationship on public.friendships for delete to authenticated
  using (auth.uid() in (requester_id, addressee_id));

create function public.touch_friendship() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger friendship_updated before update on public.friendships
  for each row execute function public.touch_friendship();

-- Extend existing visibility-only CHECKs without discarding other values.
do $$
declare c record;
begin
  for c in
    select conname, pg_get_expr(conbin, conrelid) as expr
    from pg_constraint
    where conrelid = 'public.tierlists'::regclass and contype = 'c'
      and conkey = array[(select attnum from pg_attribute
        where attrelid = 'public.tierlists'::regclass and attname = 'visibility')]
  loop
    execute format('alter table public.tierlists drop constraint %I,
      add constraint %I check (visibility is not distinct from %L or (%s))',
      c.conname, c.conname, 'friends', c.expr);
  end loop;
end;
$$;

create function public.friend_ids() returns setof uuid
language sql stable security invoker set search_path = '' as $$
  select case when requester_id = auth.uid() then addressee_id else requester_id end
  from public.friendships
  where status = 'accepted' and auth.uid() in (requester_id, addressee_id)
$$;
revoke execute on function public.friend_ids() from public, anon;
grant execute on function public.friend_ids() to authenticated;

alter table public.tierlists enable row level security;
alter table public.tier_items enable row level security;

create policy friends_guest_guard on public.tierlists as restrictive for select to anon
  using (visibility is distinct from 'friends');
create policy friends_member_guard on public.tierlists as restrictive for select to authenticated
  using (visibility is distinct from 'friends' or user_id = auth.uid()
    or user_id in (select public.friend_ids()));
create policy friends_read on public.tierlists for select to authenticated
  using (visibility = 'friends' and (user_id = auth.uid()
    or user_id in (select public.friend_ids())));

create policy visible_parent on public.tier_items as restrictive for select to anon, authenticated
  using (exists (select 1 from public.tierlists t where t.id = tier_items.tierlist_id));
create policy friends_items on public.tier_items for select to authenticated
  using (exists (select 1 from public.tierlists t
    where t.id = tier_items.tierlist_id and t.visibility = 'friends'));

create function public.friends_feed() returns setof public.tierlists
language sql stable security invoker set search_path = '' as $$
  select t.* from public.tierlists t
  where t.visibility in ('public','friends')
    and t.user_id in (select public.friend_ids())
$$;
revoke execute on function public.friends_feed() from public, anon;
grant execute on function public.friends_feed() to authenticated;

commit;
