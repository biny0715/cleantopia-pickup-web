-- 고객이 고르는 결제 방법 (카드/현금/송금). 이전 요청은 비어 있음(null).
alter table public.pickup_requests
  add column if not exists payment_method text
    check (payment_method in ('card','cash','transfer'));
