-- 수거 → 세탁 → 배달 단계 추가 (2026-12-08). 이미 만들어진 DB 에 한 번만 실행.
-- 새로 만드는 DB 는 schema.sql 에 이미 반영되어 있으므로 실행할 필요 없음.

-- 마지막 단계 이름 변경: completed(처리 완료) → delivered(배달 완료)
alter type public.pickup_status rename value 'completed' to 'delivered';

-- 수거 완료와 배달 완료 사이 단계 추가
alter type public.pickup_status add value if not exists 'washing'            before 'delivered';
alter type public.pickup_status add value if not exists 'washed'             before 'delivered';
alter type public.pickup_status add value if not exists 'delivery_scheduled' before 'delivered';

-- 공동현관 비밀번호는 배달 때도 필요하므로 배달 완료/취소 시 삭제
create or replace function public.pickup_requests_before_update()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.status in ('delivered','canceled') then
    new.door_code_enc := null;
  end if;
  return new;
end $$;

-- 보관 기간: 배달 완료/취소 후 1년
create or replace function public.purge_old_pickup_requests()
returns void language sql security definer set search_path = public as $$
  delete from public.pickup_requests
  where status in ('delivered','canceled')
    and updated_at < now() - interval '1 year';
$$;
