-- 지점 등록 기록 (공개 정보만). DB 를 새로 만들 때 schema.sql 다음에 실행.
-- 점주 계정/아이디/비밀번호는 여기에 적지 않는다.
insert into public.stores (slug, name, naver_map_url, phone)
values ('cheongju-bokdae-youngjo', '청주복대영조점', 'https://naver.me/IGsR4cHi', '043-233-1995')
on conflict (slug) do nothing;
