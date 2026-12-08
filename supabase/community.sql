-- Run after setup.sql in Supabase SQL Editor. Safe to rerun; no legacy data is deleted.
begin;
create table if not exists public.wb_community_settings (
  singleton boolean primary key default true check (singleton),
  paused boolean not null default false
);
insert into public.wb_community_settings(singleton) values (true) on conflict do nothing;
create table if not exists public.wb_community_cards (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  kind text not null check (kind in ('sticker','message')),
  emoji text,
  name text not null default '' check (char_length(name) <= 12),
  text text,
  color text not null check (color in ('#ffd166','#ff9f9f','#a8d8ff','#b8f0c8','#e6c9ff','#ffe8a3')),
  status text not null check (status in ('approved','pending','hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'sticker' and text is null and emoji = any(array['😆','🥳','😍','🫶','✨','🌷','🍀','☕','🐶','🐱','🚀','🎉','❤️','👍','😎','🤔']))
    or (kind = 'message' and emoji is null and char_length(btrim(text)) between 1 and 80))
);
create index if not exists wb_community_status_idx on public.wb_community_cards(status,created_at,id);
create index if not exists wb_community_owner_idx on public.wb_community_cards(owner);
-- A durable ledger: deleting a card does not reset its author's daily quota.
create table if not exists public.wb_community_submissions (
  id bigint generated always as identity primary key,
  owner uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists wb_community_submissions_owner_idx on public.wb_community_submissions(owner,created_at);
alter table public.wb_community_cards enable row level security;
alter table public.wb_community_settings enable row level security;
alter table public.wb_community_submissions enable row level security;
-- Only the RPCs below may write. Do not trust a client-supplied owner/status/position.
revoke all on public.wb_community_cards, public.wb_community_settings, public.wb_community_submissions from anon, authenticated;
revoke all on sequence public.wb_community_submissions_id_seq from anon, authenticated;
-- Preserve the archived tables, but close their old unrestricted write path.
revoke insert, update, delete on public.wb_cards, public.wb_votes, public.wb_strokes from anon, authenticated;

create or replace function public.wb_community_state()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'paused', (select paused from public.wb_community_settings where singleton),
    'isAdmin', public.wb_is_admin(),
    'cards', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at,c.id)
      from public.wb_community_cards c where c.status = 'approved' or c.owner = auth.uid() or public.wb_is_admin()), '[]'::jsonb)
  );
$$;

create or replace function public.wb_community_submit(
  p_id uuid, p_kind text, p_emoji text, p_name text, p_text text, p_color text
)
returns public.wb_community_cards language plpgsql security definer set search_path = public
as $$
declare
  who uuid := auth.uid();
  old_card public.wb_community_cards;
  result public.wb_community_cards;
  is_paused boolean;
  target_status text;
  daily_count integer;
  last_submission timestamptz;
begin
  if who is null then raise exception '请重新连接后再留言'; end if;
  -- Lock the single settings row for all submissions/moderation, so quotas/capacity
  -- checks remain atomic even with concurrent requests from different sessions.
  select paused into is_paused from public.wb_community_settings where singleton for update;
  if is_paused then raise exception '投稿暂时暂停，晚点再来玩吧'; end if;
  if p_kind is null or p_kind not in ('sticker','message') then raise exception '不支持的卡片类型'; end if;
  if p_color is null or p_color not in ('#ffd166','#ff9f9f','#a8d8ff','#b8f0c8','#e6c9ff','#ffe8a3') then raise exception '请选择卡片颜色'; end if;
  if char_length(btrim(coalesce(p_name,''))) > 12 then raise exception '昵称最多 12 字'; end if;
  if p_kind = 'sticker' and (p_emoji is null or not (p_emoji = any(array['😆','🥳','😍','🫶','✨','🌷','🍀','☕','🐶','🐱','🚀','🎉','❤️','👍','😎','🤔']))) then raise exception '请使用精选贴纸'; end if;
  if p_kind = 'message' and (p_text is null or char_length(btrim(p_text)) not between 1 and 80) then raise exception '留言请写 1–80 字'; end if;
  if p_id is not null then
    select * into old_card from public.wb_community_cards where id=p_id;
    if not found or old_card.owner <> who then raise exception '没有修改权限，或卡片不存在'; end if;
    -- A hidden card stays hidden; its author may delete it but cannot republish it.
    if old_card.status = 'hidden' then raise exception '这张留言已隐藏，如有需要请重新留言'; end if;
    if old_card.kind <> p_kind then raise exception '不能更换卡片类型'; end if;
  end if;
  select count(*) filter (where created_at >= date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok'),max(created_at)
    into daily_count,last_submission from public.wb_community_submissions where owner=who;
  if daily_count >= 5 then raise exception '每天最多提交 5 次，明天再来玩吧'; end if;
  if last_submission > now() - interval '30 seconds' then raise exception '先休息一下，30 秒后再贴吧'; end if;
  target_status := case when p_kind='sticker' then 'approved' else 'pending' end;
  if (select count(*) from public.wb_community_cards where status=target_status and (p_id is null or id<>p_id)) >=
    (case when target_status='approved' then 120 else 200 end) then
    raise exception '互动区或审核队列已满，晚点再来吧';
  end if;
  if p_id is null then
    insert into public.wb_community_cards(owner,kind,emoji,name,text,color,status)
    values(who,p_kind,case when p_kind='sticker' then p_emoji end,case when p_kind='message' then btrim(coalesce(p_name,'')) else '' end,case when p_kind='message' then btrim(p_text) end,p_color,target_status)
    returning * into result;
  else
    update public.wb_community_cards set
      emoji=case when p_kind='sticker' then p_emoji end,
      name=case when p_kind='message' then btrim(coalesce(p_name,'')) else '' end, text=case when p_kind='message' then btrim(p_text) end,
      color=p_color,status=target_status,updated_at=now()
    where id=p_id returning * into result;
  end if;
  insert into public.wb_community_submissions(owner) values(who);
  return result;
end;
$$;

create or replace function public.wb_community_remove(p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception '没有删除权限'; end if;
  -- Ledger survives deletion; ownership is checked on the server.
  delete from public.wb_community_cards where id=p_id and owner=auth.uid();
  if not found then raise exception '没有删除权限，或卡片不存在'; end if;
end;
$$;

create or replace function public.wb_community_moderate(p_id uuid,p_status text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.wb_is_admin() then raise exception '没有管理权限'; end if;
  if p_status is null or p_status not in ('approved','hidden') then raise exception '不支持的审核类型'; end if;
  perform 1 from public.wb_community_settings where singleton for update;
  if p_status='approved' and (select count(*) from public.wb_community_cards where status='approved' and id<>p_id) >= 120 then raise exception '互动区已满，请先隐藏一些旧内容'; end if;
  update public.wb_community_cards set status=p_status,updated_at=now() where id=p_id;
  if not found then raise exception '卡片不存在'; end if;
end;
$$;
create or replace function public.wb_community_pause(p_paused boolean)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.wb_is_admin() then raise exception '没有管理权限'; end if;
  if p_paused is null then raise exception '请选择暂停状态'; end if;
  update public.wb_community_settings set paused=p_paused where singleton;
end;
$$;
revoke all on function public.wb_community_state() from public,anon,authenticated;
grant execute on function public.wb_community_state() to anon,authenticated;
revoke all on function public.wb_community_submit(uuid,text,text,text,text,text),public.wb_community_remove(uuid),public.wb_community_moderate(uuid,text),public.wb_community_pause(boolean) from public,anon,authenticated;
grant execute on function public.wb_community_submit(uuid,text,text,text,text,text),public.wb_community_remove(uuid),public.wb_community_moderate(uuid,text),public.wb_community_pause(boolean) to authenticated;
commit;
