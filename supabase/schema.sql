-- =====================================================================
-- 세탁물 수거 요청 시스템 - Supabase 스키마 (멀티 지점 대응)
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여넣고 실행하세요.
-- 웹(cleantopia-pickup-web)과 앱(cleantopia-pickup-app)이 같은 DB를 씁니다.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- 지점 ----------
create table if not exists public.stores (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique,          -- URL 경로: 사이트주소/{slug}
  name           text not null,                 -- 화면 표시용 지점명
  naver_map_url  text,                          -- '지점 안내' 버튼 링크
  phone          text,                          -- 지점 대표번호 (선택)
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);
-- 고객 화면 안내 문구 (지점별, 비어 있으면 화면에서 숨김)
alter table public.stores add column if not exists fee_notice     text;  -- 수거/배달 요금 안내
alter table public.stores add column if not exists payment_notice text;  -- 결제 수단 안내

-- ---------- 점주/직원 ↔ 지점 연결 ----------
-- 계정은 Supabase Auth 에서 만들고, 여기서 어느 지점 소속인지 연결합니다.
create table if not exists public.store_members (
  user_id    uuid not null references auth.users(id) on delete cascade,
  store_id   uuid not null references public.stores(id) on delete cascade,
  role       text not null default 'owner' check (role in ('owner','staff')),
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);

-- ---------- 수거 요청 ----------
do $$ begin
  -- 수거 요청 → 수거 예약 → 수거 완료 → 세탁 중 → 세탁 완료 → 배달 예정 → 배달 완료 / 취소
  create type public.pickup_status as enum
    ('requested','scheduled','picked_up','washing','washed','delivery_scheduled','delivered','canceled');
exception when duplicate_object then null; end $$;

create table if not exists public.pickup_requests (
  id                 uuid primary key default gen_random_uuid(),
  store_id           uuid not null references public.stores(id),
  customer_name      text not null check (char_length(customer_name) between 1 and 30),
  customer_phone     text not null check (customer_phone ~ '^01[016789][0-9]{7,8}$'),
  address            text not null check (char_length(address) between 1 and 200),
  item_count         int  not null check (item_count between 1 and 200),
  door_code_enc      text,          -- 공동현관 비밀번호: 서버에서 AES-GCM 암호화한 값만 저장
  note               text check (char_length(note) <= 500),
  payment_method     text check (payment_method in ('card','cash','transfer')),   -- 카드 / 현금 / 송금 (고객 선택)
  status             public.pickup_status not null default 'requested',
  privacy_agreed_at  timestamptz not null,
  notified_at        timestamptz,   -- 푸시 발송 성공 시각 (null 이면 재발송 대상)
  pickup_handoff     text check (pickup_handoff in ('in_person','door','other')),   -- 수거: 대면 / 문 앞 / 기타
  pickup_at          timestamptz,   -- 점주가 정한 수거 시간 (선택)
  delivery_method    text not null default 'delivery'
                     check (delivery_method in ('store','delivery')),            -- 점포 방문 / 배달
  delivery_handoff   text check (delivery_handoff in ('in_person','door','other')), -- 대면 / 문 앞 / 기타
  delivery_at        timestamptz,   -- 점주가 정한 배달 시간 (선택)
  owner_memo         text check (char_length(owner_memo) <= 1000),             -- 점주 특이사항 메모
  deleted_at         timestamptz,   -- 휴지통에 넣은 시각 (30일 뒤 자동 파기, null 이면 정상)
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists pickup_requests_store_created_idx
  on public.pickup_requests (store_id, created_at desc);

-- ---------- 앱 푸시 토큰 ----------
create table if not exists public.push_tokens (
  token       text primary key,     -- Expo push token
  user_id     uuid not null references auth.users(id) on delete cascade,
  platform    text not null default 'android',
  updated_at  timestamptz not null default now()
);

-- ---------- 트리거: updated_at 갱신 + 배달 완료/취소 시 공동현관 비밀번호 즉시 삭제 ----------
create or replace function public.pickup_requests_before_update()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.status in ('delivered','canceled') then
    new.door_code_enc := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_pickup_requests_before_update on public.pickup_requests;
create trigger trg_pickup_requests_before_update
  before update on public.pickup_requests
  for each row execute function public.pickup_requests_before_update();

-- ---------- 헬퍼: 로그인한 사용자가 속한 지점 ----------
create or replace function public.my_store_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select store_id from public.store_members where user_id = auth.uid()
$$;

-- ---------- RLS ----------
alter table public.stores          enable row level security;
alter table public.store_members   enable row level security;
alter table public.pickup_requests enable row level security;
alter table public.push_tokens     enable row level security;

-- 지점 정보는 공개 정보(이름/지도 링크)라 누구나 조회 가능
drop policy if exists stores_public_read on public.stores;
create policy stores_public_read on public.stores
  for select using (is_active);

drop policy if exists members_read_own on public.store_members;
create policy members_read_own on public.store_members
  for select using (user_id = auth.uid());

-- 수거 요청: 소속 지점 것만 조회/수정. (고객 접수 INSERT 는 서버 API 가 service_role 로만 수행)
drop policy if exists requests_member_read on public.pickup_requests;
create policy requests_member_read on public.pickup_requests
  for select using (store_id in (select public.my_store_ids()));

drop policy if exists requests_member_update on public.pickup_requests;
create policy requests_member_update on public.pickup_requests
  for update using (store_id in (select public.my_store_ids()))
  with check (store_id in (select public.my_store_ids()));

-- 컬럼 단위로 점주가 바꿀 수 있는 건 상태·배달 정보·메모뿐 (고객이 입력한 정보 위변조 방지)
revoke update on public.pickup_requests from anon, authenticated;
grant  update (status, pickup_handoff, pickup_at, delivery_method, delivery_handoff, delivery_at, owner_memo, deleted_at) on public.pickup_requests to authenticated;
revoke insert, delete on public.pickup_requests from anon, authenticated;

-- 고객의 삭제 요구 처리: 점주는 소속 지점 요청을 삭제할 수 있다 (점주 앱 '요청 삭제')
drop policy if exists requests_member_delete on public.pickup_requests;
create policy requests_member_delete on public.pickup_requests
  for delete using (store_id in (select public.my_store_ids()));
grant delete on public.pickup_requests to authenticated;

-- 푸시 토큰: 본인 것만 관리
drop policy if exists push_tokens_own on public.push_tokens;
create policy push_tokens_own on public.push_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- 보관 기간 지난 개인정보 파기 (배달 완료/취소 후 1년, 휴지통 30일) ----------
-- Supabase > Database > Cron(pg_cron) 에서 매일 실행하도록 등록하세요.
create or replace function public.purge_old_pickup_requests()
returns void language sql security definer set search_path = public as $$
  delete from public.pickup_requests
  where (status in ('delivered','canceled') and updated_at < now() - interval '1 year')
     or deleted_at < now() - interval '30 days';
$$;
-- select cron.schedule('purge-pickups', '0 4 * * *', 'select public.purge_old_pickup_requests()');

-- =====================================================================
-- 초기 데이터 (아빠 지점) — 값은 직접 채워 넣으세요.
-- =====================================================================
-- insert into public.stores (slug, name, naver_map_url)
-- values ('cheongju-bokdae-youngjo', '청주복대영조점', 'https://naver.me/XXXXXXX');
--
-- 점주 계정: Supabase > Authentication > Users > Add user
--   이메일: {아이디}@{LOGIN_EMAIL_DOMAIN}  (예: dad@pickup.example.com)
--   비밀번호: 직접 입력, "Auto Confirm User" 체크
-- 그 다음 지점과 연결:
-- insert into public.store_members (user_id, store_id, role)
-- select u.id, s.id, 'owner' from auth.users u, public.stores s
-- where u.email = 'dad@pickup.example.com' and s.slug = 'cheongju-bokdae-youngjo';
