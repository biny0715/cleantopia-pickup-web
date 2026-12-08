-- 점주 앱: 수거 방법(대면/문 앞/기타)과 수거 시간(선택)
alter table public.pickup_requests
  add column if not exists pickup_handoff text
    check (pickup_handoff in ('in_person','door','other')),
  add column if not exists pickup_at      timestamptz;

grant update (pickup_handoff, pickup_at) on public.pickup_requests to authenticated;
