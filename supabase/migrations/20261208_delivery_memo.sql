-- 배달 형태/시간 + 점주 메모 (2026-12-08). 이미 만들어진 DB 에 한 번만 실행.
-- 새로 만드는 DB 는 schema.sql 에 이미 반영되어 있으므로 실행할 필요 없음.
alter table public.pickup_requests
  add column if not exists delivery_method  text not null default 'delivery'
    check (delivery_method in ('store','delivery')),                 -- 점포 방문 / 배달
  add column if not exists delivery_handoff text
    check (delivery_handoff in ('in_person','door','other')),        -- 대면 / 문 앞 / 기타
  add column if not exists delivery_at      timestamptz,              -- 점주가 정한 배달 시간 (선택)
  add column if not exists owner_memo       text
    check (char_length(owner_memo) <= 1000);                          -- 점주 특이사항 메모

-- 점주가 바꿀 수 있는 칸: 상태 + 위 4개 (고객이 입력한 정보는 여전히 수정 불가)
grant update (delivery_method, delivery_handoff, delivery_at, owner_memo) on public.pickup_requests to authenticated;
