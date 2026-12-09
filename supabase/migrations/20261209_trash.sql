-- 휴지통: '요청 삭제' 대신 deleted_at 을 기록하고, 30일이 지나면 매일 자동 파기 작업이 완전히 지운다.
-- 휴지통에서 복원(deleted_at = null)하거나 바로 영구 삭제(기존 delete 정책)할 수 있다.
alter table public.pickup_requests
  add column if not exists deleted_at timestamptz;

grant update (deleted_at) on public.pickup_requests to authenticated;

-- 기존 매일 파기 작업(pg_cron 'purge-pickups')이 이 함수를 부르므로 함수만 바꾸면 된다.
create or replace function public.purge_old_pickup_requests()
returns void language sql security definer set search_path = public as $$
  delete from public.pickup_requests
  where (status in ('delivered','canceled') and updated_at < now() - interval '1 year')
     or deleted_at < now() - interval '30 days';
$$;
