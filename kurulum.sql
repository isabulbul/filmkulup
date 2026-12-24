-- Film Kulübü veritabanı.
-- Supabase > SQL Editor içine yapıştırıp çalıştırın. Tekrar çalıştırmak veriyi silmez.
-- Tablolar dışarıya kapalıdır; uygulama yalnızca en alttaki fk_ işlevlerini çağırabilir.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists kulup;
revoke all on schema kulup from public;

-- ---------- Tablolar ----------

create table if not exists kulup.ayarlar (
  id int primary key default 1 check (id = 1),
  kulup_adi text not null default 'Film Kulübü',
  davet_kodu text not null,
  kapanis_gunu int not null default 0 check (kapanis_gunu between 0 and 6),   -- 0 = pazar
  kapanis_saati int not null default 21 check (kapanis_saati between 0 and 23),
  oneri_siniri int not null default 2 check (oneri_siniri between 1 and 20),
  oy_siniri int not null default 3 check (oy_siniri between 1 and 20),
  bekleme_siniri int not null default 4 check (bekleme_siniri between 1 and 52),
  ortalama_esigi int not null default 3 check (ortalama_esigi between 1 and 20)
);

create table if not exists kulup.uyeler (
  id uuid primary key default gen_random_uuid(),
  ad text not null,
  pin_ozeti text,
  yonetici boolean not null default false,
  aktif boolean not null default true,
  hatali int not null default 0,
  kilit timestamptz,
  katilma timestamptz not null default now()
);

create table if not exists kulup.oturumlar (
  ozet text primary key,
  uye_id uuid not null references kulup.uyeler on delete cascade,
  acilis timestamptz not null default now()
);

create table if not exists kulup.filmler (
  imdb_id text primary key check (imdb_id ~ '^tt[0-9]{5,10}$'),
  bilgi jsonb not null
);

create table if not exists kulup.turlar (
  id serial primary key,
  baslangic timestamptz not null default now(),
  kapanis timestamptz not null,
  kapandi timestamptz
);
create unique index if not exists turlar_tek_acik on kulup.turlar ((true)) where kapandi is null;

create table if not exists kulup.oneriler (
  id uuid primary key default gen_random_uuid(),
  imdb_id text not null references kulup.filmler,
  uye_id uuid not null references kulup.uyeler,
  aciklama text,
  durum text not null default 'aday' check (durum in ('aday', 'secildi', 'dustu', 'geri')),
  bekleme int not null default 0,
  onerilme timestamptz not null default now(),
  secilme timestamptz
);
create unique index if not exists oneriler_tekrar_yok on kulup.oneriler (imdb_id) where durum in ('aday', 'secildi');

create table if not exists kulup.oylar (
  tur_id int not null references kulup.turlar on delete cascade,
  oneri_id uuid not null references kulup.oneriler on delete cascade,
  uye_id uuid not null references kulup.uyeler on delete cascade,
  primary key (tur_id, oneri_id, uye_id)
);

create table if not exists kulup.puanlar (
  oneri_id uuid not null references kulup.oneriler on delete cascade,
  uye_id uuid not null references kulup.uyeler on delete cascade,
  puan int not null check (puan between 1 and 10),
  yorum text,
  verilme timestamptz not null default now(),
  primary key (oneri_id, uye_id)
);

create table if not exists kulup.mesajlar (
  id bigserial primary key,
  oneri_id uuid not null references kulup.oneriler on delete cascade,
  uye_id uuid not null references kulup.uyeler on delete cascade,
  metin text not null check (length(metin) between 1 and 500),
  spoiler boolean not null default false,
  zaman timestamptz not null default now()
);
create index if not exists mesajlar_film on kulup.mesajlar (oneri_id, id);
alter table kulup.mesajlar add column if not exists yanit_id bigint references kulup.mesajlar on delete set null;

-- Bildirimler
create table if not exists kulup.anahtarlar (      -- gönderici işlev ilk çalışmada kendi üretir
  id int primary key default 1 check (id = 1),
  acik text not null,
  gizli jsonb not null
);
create table if not exists kulup.aboneler (        -- bildirim izni verilmiş telefonlar
  id uuid primary key default gen_random_uuid(),
  uye_id uuid not null references kulup.uyeler on delete cascade,
  adres text not null unique,
  p256dh text not null,
  auth text not null,
  eklenme timestamptz not null default now()
);
create table if not exists kulup.tercihler (
  uye_id uuid primary key references kulup.uyeler on delete cascade,
  film boolean not null default true,
  hatirlatma boolean not null default true,
  mesaj boolean not null default true,
  oneri boolean not null default true
);
create table if not exists kulup.bildirimler (     -- gönderilmeyi bekleyenler
  id bigserial primary key,
  tur text not null check (tur in ('film', 'hatirlatma', 'mesaj', 'oneri')),
  baslik text not null,
  govde text not null,
  sayfa text not null,
  haric uuid,
  zaman timestamptz not null default now()
);
alter table kulup.turlar add column if not exists hatirlatildi boolean not null default false;
alter table kulup.oturumlar add column if not exists son_sohbet timestamptz;  -- bu cihaz sohbeti en son ne zaman yeniledi
alter table kulup.aboneler add column if not exists oturum text references kulup.oturumlar on delete cascade;
alter table kulup.bildirimler add column if not exists hedef uuid references kulup.aboneler on delete cascade;
alter table kulup.bildirimler add column if not exists sonra timestamptz not null default now();
alter table kulup.ayarlar add column if not exists islev_adresi text not null
  default 'https://nwiexyvpfabjghfvyudw.supabase.co/functions/v1/bildirim';

alter table kulup.anahtarlar enable row level security;
alter table kulup.aboneler enable row level security;
alter table kulup.tercihler enable row level security;
alter table kulup.bildirimler enable row level security;
alter table kulup.mesajlar enable row level security;
alter table kulup.ayarlar enable row level security;
alter table kulup.uyeler enable row level security;
alter table kulup.oturumlar enable row level security;
alter table kulup.filmler enable row level security;
alter table kulup.turlar enable row level security;
alter table kulup.oneriler enable row level security;
alter table kulup.oylar enable row level security;
alter table kulup.puanlar enable row level security;

-- ---------- İç işlevler ----------

create or replace function kulup.rastgele_kod() returns text
language sql volatile set search_path = pg_catalog, extensions as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + get_byte(b, i) % 31, 1), '')
  from (select extensions.gen_random_bytes(8) as b) r, generate_series(0, 7) i
$$;

create or replace function kulup.sade(t text) returns text
language sql immutable as $$
  select lower(translate(btrim(regexp_replace(t, '\s+', ' ', 'g')), 'İIŞĞÜÖÇ', 'iışğüöç'))
$$;

create or replace function kulup.sonraki_kapanis(p_an timestamptz) returns timestamptz
language plpgsql stable set search_path = kulup, public as $$
declare
  a kulup.ayarlar;
  yerel timestamp := p_an at time zone 'Europe/Istanbul';
  d timestamp;
begin
  select * into a from kulup.ayarlar;
  d := date_trunc('day', yerel)
     + make_interval(days => (a.kapanis_gunu - extract(dow from yerel)::int + 7) % 7, hours => a.kapanis_saati);
  if d <= yerel then d := d + interval '7 days'; end if;
  return d at time zone 'Europe/Istanbul';
end $$;

create or replace function kulup.film_adi(b jsonb) returns text
language sql immutable as $$ select coalesce(b ->> 'trAd', b ->> 'ad') $$;

-- Gönderici işlevi uyandırır. İstekte bilgi taşınmaz; işlev bekleyenleri veritabanından kendisi alır.
-- Bildirim aksarsa asıl işlem (mesaj, öneri) yine de tamamlanır.
create or replace function kulup.uyandir() returns void
language plpgsql set search_path = kulup, public as $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_net') then
    execute 'select net.http_post(url := $1, body := ''{}''::jsonb, timeout_milliseconds := 15000)'
      using (select islev_adresi from kulup.ayarlar);
  end if;
exception when others then raise warning 'bildirim: %', sqlerrm;
end $$;

create or replace function kulup.bildir(p_tur text, p_baslik text, p_govde text, p_sayfa text, p_haric uuid) returns void
language plpgsql set search_path = kulup, public as $$
begin
  delete from kulup.bildirimler where zaman < now() - interval '1 hour';
  insert into kulup.bildirimler (tur, baslik, govde, sayfa, haric) values (p_tur, left(p_baslik, 120), left(p_govde, 180), p_sayfa, p_haric);
  perform kulup.uyandir();
end $$;

-- Vakti gelenleri kuyruktan çıkarır, her birini alması gereken telefonlarla döner.
-- Mesajda, sohbeti o an açık görünen telefon 8 saniye bekletilir: bu arada sohbeti yenilediyse mesajı
-- zaten görmüştür, yenilemediyse uygulama kapanmıştır ve bildirim gider.
create or replace function kulup.bildirim_al() returns jsonb
language sql volatile set search_path = kulup, public as $$
  with alinan as (delete from kulup.bildirimler where sonra <= now() returning *),
  eslesen as (
    select b.*, a.id as abone, a.adres, a.p256dh, a.auth, b.tur = 'mesaj' and coalesce(s.son_sohbet > b.zaman, false) as gordu,
      b.tur = 'mesaj' and b.hedef is null and coalesce(s.son_sohbet > now() - interval '12 seconds', false) as acik
    from alinan b
    join kulup.uyeler u on u.aktif and u.id is distinct from b.haric
    join kulup.aboneler a on a.uye_id = u.id and (b.hedef is null or b.hedef = a.id)
    left join kulup.oturumlar s on s.ozet = a.oturum
    left join kulup.tercihler c on c.uye_id = u.id
    where b.zaman > now() - interval '1 hour'
      and coalesce(case b.tur when 'film' then c.film when 'hatirlatma' then c.hatirlatma when 'mesaj' then c.mesaj else c.oneri end, true)
      and (b.tur <> 'hatirlatma' or not exists (
        select 1 from kulup.oylar o join kulup.turlar t on t.id = o.tur_id where t.kapandi is null and o.uye_id = u.id))),
  ertelenen as (
    insert into kulup.bildirimler (tur, baslik, govde, sayfa, haric, zaman, hedef, sonra)
    select tur, baslik, govde, sayfa, haric, zaman, abone, now() + interval '8 seconds' from eslesen where acik and not gordu)
  select coalesce(jsonb_agg(jsonb_build_object('id', abone, 'adres', adres, 'p256dh', p256dh, 'auth', auth,
      'veri', jsonb_build_object('tur', tur, 'baslik', baslik, 'govde', govde, 'sayfa', sayfa)) order by id), '[]')
  from eslesen where not acik and not gordu
$$;

-- Açık turu kapatır. Oy yoksa kazanan seçmez ve false döner.
create or replace function kulup.turu_kapat(p_tur int, p_an timestamptz, p_yeni_kapanis timestamptz) returns boolean
language plpgsql set search_path = kulup, public as $$
declare
  kazanan uuid;
  sinir int;
  f record;
begin
  -- En çok oy; eşitlikte önerisi en uzun süredir seçilmeyen üye; o da eşitse eski öneri.
  select o.id into kazanan
  from kulup.oneriler o
  join kulup.oylar v on v.oneri_id = o.id and v.tur_id = p_tur
  where o.durum = 'aday'
  group by o.id
  order by count(*) desc,
    (select max(s.secilme) from kulup.oneriler s where s.uye_id = o.uye_id and s.durum = 'secildi') asc nulls first,
    o.onerilme asc
  limit 1;

  if kazanan is null then return false; end if;

  select bekleme_siniri into sinir from kulup.ayarlar;
  update kulup.oneriler set durum = 'secildi', secilme = p_an where id = kazanan;
  -- Tur başladıktan sonra önerilenler dahil, kalan adaylar bir tur beklemiş sayılır.
  update kulup.oneriler
     set bekleme = bekleme + 1,
         durum = case when bekleme + 1 >= sinir then 'dustu' else 'aday' end
   where durum = 'aday';
  update kulup.turlar set kapandi = p_an where id = p_tur;
  insert into kulup.turlar (baslangic, kapanis) values (p_an, p_yeni_kapanis);
  select kulup.film_adi(fl.bilgi) as film, m.ad into f from kulup.oneriler o
    join kulup.filmler fl using (imdb_id) join kulup.uyeler m on m.id = o.uye_id where o.id = kazanan;
  perform kulup.bildir('film', 'Haftanın filmi: ' || f.film, f.ad || ' önerdi, kulüp seçti. İzleyince puanını ver.', 'hafta', null);
  return true;
end $$;

-- Süresi dolan turu kapatır. Her istekte çağrılır; ayrı bir zamanlayıcı gerekmez.
create or replace function kulup.tur_guncelle() returns kulup.turlar
language plpgsql set search_path = kulup, public as $$
declare t kulup.turlar;
begin
  perform 1 from kulup.ayarlar for update;
  select * into t from kulup.turlar where kapandi is null;
  if not found then
    insert into kulup.turlar (kapanis) values (kulup.sonraki_kapanis(now())) returning * into t;
  elsif t.kapanis <= now() then
    if not kulup.turu_kapat(t.id, t.kapanis, kulup.sonraki_kapanis(now())) then
      update kulup.turlar set kapanis = kulup.sonraki_kapanis(now()), hatirlatildi = false where id = t.id;
    end if;
    select * into t from kulup.turlar where kapandi is null;
  end if;
  return t;
end $$;

-- Zamanlayıcı beş dakikada bir çağırır: oylamayı saatinde kapatır, son üç saatte hatırlatır.
create or replace function kulup.zamanli() returns void
language plpgsql set search_path = kulup, public as $$
declare
  t kulup.turlar := kulup.tur_guncelle();
  n int := (select count(*) from kulup.oneriler where durum = 'aday');
begin
  if not t.hatirlatildi and n > 0 and t.kapanis <= now() + interval '3 hours' then
    update kulup.turlar set hatirlatildi = true where id = t.id;
    perform kulup.bildir('hatirlatma', 'Oylama bitmek üzere',
      'Kapanış saati ' || to_char(t.kapanis at time zone 'Europe/Istanbul', 'HH24.MI') || '. Henüz oy vermedin, ' || n || ' aday seni bekliyor.', 'adaylar', null);
  elsif exists (select 1 from kulup.bildirimler) or not exists (select 1 from kulup.anahtarlar) then
    perform kulup.uyandir();
  end if;
end $$;

create or replace function kulup.uye_bul(p_token text) returns kulup.uyeler
language plpgsql stable set search_path = kulup, public, extensions as $$
declare u kulup.uyeler;
begin
  select m.* into u from kulup.oturumlar s join kulup.uyeler m on m.id = s.uye_id
   where s.ozet = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and m.aktif;
  if not found then raise exception 'OTURUM_YOK'; end if;
  return u;
end $$;

-- Puanlar ve yorumlar, kişi kendi puanını verene kadar sunucudan hiç gönderilmez.
create or replace function kulup.film_json(p_oneri uuid, p_uye uuid, p_guncel boolean) returns jsonb
language sql stable set search_path = kulup, public as $$
  select jsonb_build_object(
    'id', o.id, 'imdb', o.imdb_id, 'film', f.bilgi, 'oneren', m.ad, 'aciklama', o.aciklama, 'secilme', o.secilme,
    'sonMesaj', coalesce((select max(s.id) from kulup.mesajlar s where s.oneri_id = o.id), 0),
    'izleyen', coalesce((select jsonb_agg(u.ad order by p.verilme) from kulup.puanlar p join kulup.uyeler u on u.id = p.uye_id where p.oneri_id = o.id), '[]'),
    'benim', (select jsonb_build_object('puan', p.puan, 'yorum', p.yorum) from kulup.puanlar p where p.oneri_id = o.id and p.uye_id = p_uye),
    'puanlar', case when b.var then
      (select jsonb_agg(jsonb_build_object('ad', u.ad, 'puan', p.puan, 'yorum', p.yorum, 'ben', u.id = p_uye) order by p.puan desc, p.verilme)
         from kulup.puanlar p join kulup.uyeler u on u.id = p.uye_id where p.oneri_id = o.id) end,
    'ortalama', case when (b.var or not p_guncel)
        and (select count(*) from kulup.puanlar p where p.oneri_id = o.id)
            >= least((select ortalama_esigi from kulup.ayarlar), (select count(*) from kulup.uyeler where aktif))
      then (select round(avg(p.puan), 1) from kulup.puanlar p where p.oneri_id = o.id) end)
  from kulup.oneriler o
  join kulup.filmler f using (imdb_id)
  join kulup.uyeler m on m.id = o.uye_id
  cross join lateral (select exists (select 1 from kulup.puanlar p where p.oneri_id = o.id and p.uye_id = p_uye) as var) b
  where o.id = p_oneri
$$;

create or replace function kulup.durum_json(u kulup.uyeler) returns jsonb
language plpgsql set search_path = kulup, public as $$
declare
  t kulup.turlar;
  a kulup.ayarlar;
  guncel uuid;
begin
  t := kulup.tur_guncelle();
  select * into a from kulup.ayarlar;
  select id into guncel from kulup.oneriler where durum = 'secildi' order by secilme desc limit 1;
  return jsonb_build_object(
    'simdi', now(),
    'ben', jsonb_build_object('id', u.id, 'ad', u.ad, 'yonetici', u.yonetici),
    'kulup', jsonb_build_object('ad', a.kulup_adi, 'davet', a.davet_kodu, 'gun', a.kapanis_gunu, 'saat', a.kapanis_saati,
      'oneriSiniri', a.oneri_siniri, 'oySiniri', a.oy_siniri, 'bekleme', a.bekleme_siniri, 'esik', a.ortalama_esigi),
    'uyeler', (select jsonb_agg(jsonb_build_object('id', id, 'ad', ad, 'yonetici', yonetici) order by katilma) from kulup.uyeler where aktif),
    'kapanis', t.kapanis,
    'bildirim', jsonb_build_object('anahtar', (select acik from kulup.anahtarlar), 'tercih', coalesce(
      (select jsonb_build_object('film', c.film, 'hatirlatma', c.hatirlatma, 'mesaj', c.mesaj, 'oneri', c.oneri) from kulup.tercihler c where c.uye_id = u.id),
      '{"film": true, "hatirlatma": true, "mesaj": true, "oneri": true}')),
    'haftanin', case when guncel is not null then kulup.film_json(guncel, u.id, true) end,
    'adaylar', coalesce((
      select jsonb_agg(x.j order by x.oy desc, x.onerilme) from (
        select o.onerilme, v.oy, jsonb_build_object('id', o.id, 'imdb', o.imdb_id, 'film', f.bilgi, 'oneren', m.ad,
          'benimOnerim', o.uye_id = u.id, 'aciklama', o.aciklama, 'oy', v.oy, 'oyum', v.oyum,
          'kalan', a.bekleme_siniri - o.bekleme) as j
        from kulup.oneriler o
        join kulup.filmler f using (imdb_id)
        join kulup.uyeler m on m.id = o.uye_id
        cross join lateral (select count(*) as oy, coalesce(bool_or(y.uye_id = u.id), false) as oyum
                              from kulup.oylar y where y.oneri_id = o.id and y.tur_id = t.id) v
        where o.durum = 'aday') x), '[]'),
    'izlenenler', coalesce((
      select jsonb_agg(kulup.film_json(o.id, u.id, false) order by o.secilme desc)
      from kulup.oneriler o where o.durum = 'secildi' and o.id is distinct from guncel), '[]'));
end $$;

-- ---------- Uygulamanın çağırdığı işlevler ----------

create or replace function public.fk_katil(p_davet text, p_ad text, p_pin text) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare
  a kulup.ayarlar;
  u kulup.uyeler;
  v_ad text := btrim(regexp_replace(coalesce(p_ad, ''), '\s+', ' ', 'g'));
  v_token text;
begin
  select * into a from kulup.ayarlar for update;
  if upper(regexp_replace(coalesce(p_davet, ''), '\s', '', 'g')) <> a.davet_kodu then
    return jsonb_build_object('hata', 'Davet kodu yanlış.');
  end if;
  if length(v_ad) not between 2 and 24 then return jsonb_build_object('hata', 'Adın 2 ile 24 harf arasında olmalı.'); end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then return jsonb_build_object('hata', 'PIN 4 rakamdan oluşmalı.'); end if;

  select * into u from kulup.uyeler where aktif and kulup.sade(ad) = kulup.sade(v_ad);
  if found then
    if u.kilit > now() then
      return jsonb_build_object('hata', 'Çok fazla yanlış deneme oldu. 15 dakika sonra yeniden dene.');
    end if;
    if u.pin_ozeti is null then       -- yönetici PIN'i sıfırlamış
      update kulup.uyeler set pin_ozeti = extensions.crypt(p_pin, extensions.gen_salt('bf')), hatali = 0, kilit = null where id = u.id;
    elsif u.pin_ozeti <> extensions.crypt(p_pin, u.pin_ozeti) then
      update kulup.uyeler set hatali = case when hatali >= 4 then 0 else hatali + 1 end,
             kilit = case when hatali >= 4 then now() + interval '15 minutes' end where id = u.id;
      return jsonb_build_object('hata', 'Bu ad kayıtlı ama PIN yanlış. Sen değilsen başka bir ad seç.');
    else
      update kulup.uyeler set hatali = 0, kilit = null where id = u.id;
    end if;
  else
    insert into kulup.uyeler (ad, pin_ozeti, yonetici)
    values (v_ad, extensions.crypt(p_pin, extensions.gen_salt('bf')), not exists (select 1 from kulup.uyeler where aktif and yonetici))
    returning * into u;
  end if;

  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into kulup.oturumlar (ozet, uye_id) values (encode(extensions.digest(v_token, 'sha256'), 'hex'), u.id);
  return jsonb_build_object('token', v_token);
end $$;

create or replace function public.fk_durum(p_token text) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
begin
  return kulup.durum_json(kulup.uye_bul(p_token));
end $$;

create or replace function public.fk_cikis(p_token text) returns void
language sql security definer set search_path = kulup, public, extensions as $$
  delete from kulup.oturumlar where ozet = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

create or replace function public.fk_oner(p_token text, p_film jsonb, p_aciklama text) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare
  u kulup.uyeler := kulup.uye_bul(p_token);
  v_id text := p_film ->> 'imdb';
  v_bilgi jsonb;
  v_durum text;
begin
  perform kulup.tur_guncelle();
  if coalesce(v_id, '') !~ '^tt[0-9]{5,10}$' or coalesce(btrim(p_film ->> 'ad'), '') = '' then raise exception 'Film bilgisi eksik.'; end if;
  select durum into v_durum from kulup.oneriler where imdb_id = v_id and durum in ('aday', 'secildi');
  if v_durum = 'aday' then raise exception 'Bu film zaten adaylar arasında.'; end if;
  if v_durum = 'secildi' then raise exception 'Kulüp bu filmi zaten seçti.'; end if;
  if (select count(*) from kulup.oneriler where uye_id = u.id and durum = 'aday') >= (select oneri_siniri from kulup.ayarlar) then
    raise exception 'Öneri hakkın doldu. Yeni film için önce bir önerini geri çek.';
  end if;

  v_bilgi := jsonb_strip_nulls(jsonb_build_object(
    'ad', left(btrim(p_film ->> 'ad'), 200),
    'trAd', nullif(left(btrim(p_film ->> 'trAd'), 200), ''),
    'yil', left(p_film ->> 'yil', 12), 'sure', left(p_film ->> 'sure', 20),
    'tur', left(p_film ->> 'tur', 120), 'yonetmen', left(p_film ->> 'yonetmen', 200),
    'oyuncular', left(p_film ->> 'oyuncular', 300), 'ozet', left(p_film ->> 'ozet', 2000),
    'imdbPuan', left(p_film ->> 'imdbPuan', 5)));
  insert into kulup.filmler values (v_id, v_bilgi) on conflict (imdb_id) do update set bilgi = excluded.bilgi;
  insert into kulup.oneriler (imdb_id, uye_id, aciklama) values (v_id, u.id, nullif(left(btrim(p_aciklama), 280), ''));
  perform kulup.bildir('oneri', 'Yeni öneri: ' || kulup.film_adi(v_bilgi), u.ad || coalesce(': ' || nullif(btrim(p_aciklama), ''), ' bu filmi önerdi.'), 'adaylar', u.id);
  return kulup.durum_json(u);
end $$;

create or replace function public.fk_geri_cek(p_token text, p_oneri uuid) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare u kulup.uyeler := kulup.uye_bul(p_token);
begin
  perform kulup.tur_guncelle();
  update kulup.oneriler set durum = 'geri' where id = p_oneri and durum = 'aday' and (uye_id = u.id or u.yonetici);
  if not found then raise exception 'Bu öneri artık geri çekilemez.'; end if;
  delete from kulup.oylar where oneri_id = p_oneri;
  return kulup.durum_json(u);
end $$;

create or replace function public.fk_oy(p_token text, p_oneri uuid, p_ver boolean) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare
  u kulup.uyeler := kulup.uye_bul(p_token);
  t kulup.turlar := kulup.tur_guncelle();
begin
  if not p_ver then
    delete from kulup.oylar where tur_id = t.id and oneri_id = p_oneri and uye_id = u.id;
  else
    if not exists (select 1 from kulup.oneriler where id = p_oneri and durum = 'aday') then
      raise exception 'Bu film artık aday değil.';
    end if;
    if (select count(*) from kulup.oylar where tur_id = t.id and uye_id = u.id and oneri_id <> p_oneri)
        >= (select oy_siniri from kulup.ayarlar) then
      raise exception 'Bu haftaki oylarının hepsini kullandın. Önce birini geri al.';
    end if;
    insert into kulup.oylar values (t.id, p_oneri, u.id) on conflict do nothing;
  end if;
  return kulup.durum_json(u);
end $$;

create or replace function public.fk_puanla(p_token text, p_oneri uuid, p_puan int, p_yorum text) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare u kulup.uyeler := kulup.uye_bul(p_token);
begin
  perform kulup.tur_guncelle();
  if p_puan is null or p_puan not between 1 and 10 then raise exception 'Puan 1 ile 10 arasında olmalı.'; end if;
  if not exists (select 1 from kulup.oneriler where id = p_oneri and durum = 'secildi') then
    raise exception 'Yalnızca kulübün seçtiği filmler puanlanabilir.';
  end if;
  insert into kulup.puanlar (oneri_id, uye_id, puan, yorum)
  values (p_oneri, u.id, p_puan, nullif(left(btrim(p_yorum), 1000), ''))
  on conflict (oneri_id, uye_id) do update set puan = excluded.puan, yorum = excluded.yorum;
  return kulup.durum_json(u);
end $$;

-- Son 200 mesaj. Sürüm değişmediyse yalnızca sürüm döner; sık yoklama az veri harcar.
-- Spoiler işaretli mesajın metni, kişi filme puan verene kadar sunucudan hiç gönderilmez.
create or replace function kulup.mesaj_json(u kulup.uyeler, p_oneri uuid, p_surum text) returns jsonb
language plpgsql stable set search_path = kulup, public as $$
declare
  izledi boolean := exists (select 1 from kulup.puanlar where oneri_id = p_oneri and uye_id = u.id);
  v_surum text;
begin
  if not exists (select 1 from kulup.oneriler where id = p_oneri and durum = 'secildi') then
    raise exception 'Sohbet yalnızca kulübün seçtiği filmlerde açılır.';
  end if;
  select count(*) || '-' || coalesce(max(id), 0) || '-' || izledi into v_surum from kulup.mesajlar where oneri_id = p_oneri;
  if v_surum = p_surum then return jsonb_build_object('surum', v_surum); end if;
  return jsonb_build_object('surum', v_surum, 'mesajlar', coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'ad', m.ad, 'ben', m.id = u.id, 'spoiler', x.spoiler, 'zaman', x.zaman,
        'metin', case when not x.spoiler or izledi or m.id = u.id then x.metin end,
        'yanit', case when y.id is not null then jsonb_build_object('id', y.id, 'ad', ym.ad,
          'metin', case when not y.spoiler or izledi or ym.id = u.id then left(y.metin, 140) end) end) order by x.id)
    from (select * from kulup.mesajlar where oneri_id = p_oneri order by id desc limit 200) x
    join kulup.uyeler m on m.id = x.uye_id
    left join kulup.mesajlar y on y.id = x.yanit_id
    left join kulup.uyeler ym on ym.id = y.uye_id), '[]'));
end $$;

create or replace function public.fk_mesajlar(p_token text, p_oneri uuid, p_surum text) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare u kulup.uyeler := kulup.uye_bul(p_token);
begin
  update kulup.oturumlar set son_sohbet = now()
   where ozet = encode(extensions.digest(p_token, 'sha256'), 'hex') and (son_sohbet is null or son_sohbet < now() - interval '4 seconds');
  return kulup.mesaj_json(u, p_oneri, p_surum);
end $$;

drop function if exists public.fk_mesaj_yaz(text, uuid, text, boolean);   -- yanıtsız eski biçim
create or replace function public.fk_mesaj_yaz(p_token text, p_oneri uuid, p_metin text, p_spoiler boolean, p_yanit bigint default null) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare
  u kulup.uyeler := kulup.uye_bul(p_token);
  v_metin text := btrim(coalesce(p_metin, ''));
begin
  if v_metin = '' then raise exception 'Boş mesaj gönderilemez.'; end if;
  if length(v_metin) > 500 then raise exception 'Mesaj en fazla 500 karakter olabilir.'; end if;
  if (select count(*) from kulup.mesajlar where uye_id = u.id and zaman > now() - interval '30 seconds') >= 10 then
    raise exception 'Çok hızlı yazıyorsun, birkaç saniye bekle.';
  end if;
  if not exists (select 1 from kulup.oneriler where id = p_oneri and durum = 'secildi') then
    raise exception 'Sohbet yalnızca kulübün seçtiği filmlerde açılır.';
  end if;
  insert into kulup.mesajlar (oneri_id, uye_id, metin, spoiler, yanit_id) values (p_oneri, u.id, v_metin, coalesce(p_spoiler, false),
    (select id from kulup.mesajlar where id = p_yanit and oneri_id = p_oneri));   -- yanıtlanan bu arada silindiyse düz mesaj olur
  perform kulup.bildir('mesaj',
    u.ad || ' (' || (select kulup.film_adi(f.bilgi) from kulup.oneriler o join kulup.filmler f using (imdb_id) where o.id = p_oneri) || ')',
    case when p_spoiler then 'Spoiler içeren bir mesaj yazdı.' else v_metin end,
    case when p_oneri = (select id from kulup.oneriler where durum = 'secildi' order by secilme desc limit 1) then 'hafta' else 'izlenenler' end, u.id);
  return kulup.mesaj_json(u, p_oneri, null);
end $$;

create or replace function public.fk_mesaj_sil(p_token text, p_mesaj bigint) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare
  u kulup.uyeler := kulup.uye_bul(p_token);
  v_oneri uuid;
begin
  delete from kulup.mesajlar where id = p_mesaj and (uye_id = u.id or u.yonetici) returning oneri_id into v_oneri;
  if v_oneri is null then raise exception 'Bu mesajı silemezsin.'; end if;
  return kulup.mesaj_json(u, v_oneri, null);
end $$;

create or replace function public.fk_yonet(p_token text, p_islem text, p_veri jsonb) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare
  u kulup.uyeler := kulup.uye_bul(p_token);
  t kulup.turlar;
  hedef uuid;
begin
  if not u.yonetici then raise exception 'Bunu yalnızca yönetici yapabilir.'; end if;
  t := kulup.tur_guncelle();

  if p_islem = 'ayar' then
    update kulup.ayarlar set
      kulup_adi = coalesce(nullif(left(btrim(p_veri ->> 'ad'), 40), ''), kulup_adi),
      kapanis_gunu = coalesce((p_veri ->> 'gun')::int, kapanis_gunu),
      kapanis_saati = coalesce((p_veri ->> 'saat')::int, kapanis_saati),
      oneri_siniri = coalesce((p_veri ->> 'oneriSiniri')::int, oneri_siniri),
      oy_siniri = coalesce((p_veri ->> 'oySiniri')::int, oy_siniri)
    where id = 1;   -- Supabase, WHERE'siz güncellemeyi API'den gelen isteklerde reddeder
    if p_veri ? 'gun' or p_veri ? 'saat' then
      update kulup.turlar set kapanis = kulup.sonraki_kapanis(now()), hatirlatildi = false where id = t.id;
    end if;
  elsif p_islem = 'simdi_kapat' then
    -- Yeni tur en az iki gün sürsün diye bir sonraki kapanış ona göre seçilir.
    if not kulup.turu_kapat(t.id, now(), kulup.sonraki_kapanis(now() + interval '2 days')) then
      raise exception 'Henüz hiç oy yok, oylama kapatılamaz.';
    end if;
  elsif p_islem = 'davet_yenile' then
    update kulup.ayarlar set davet_kodu = kulup.rastgele_kod() where id = 1;
  elsif p_islem in ('pin_sifirla', 'uye_cikar', 'yonetici_yap', 'yonetici_al') then
    hedef := (p_veri ->> 'uye')::uuid;
    if hedef = u.id then raise exception 'Bunu kendin için yapamazsın.'; end if;
    -- Sonradan atanan yöneticiler kurucuyu (en eski yönetici) değiştiremez; kulüp yöneticisiz kalmaz.
    if hedef = (select id from kulup.uyeler where aktif and yonetici order by katilma limit 1) then
      raise exception 'Kurucu yönetici için bu işlem yapılamaz.';
    end if;
    if p_islem in ('yonetici_yap', 'yonetici_al') then
      update kulup.uyeler set yonetici = (p_islem = 'yonetici_yap') where id = hedef and aktif;
      if not found then raise exception 'Üye bulunamadı.'; end if;
      return kulup.durum_json(u);
    end if;
    delete from kulup.oturumlar where uye_id = hedef;
    delete from kulup.aboneler where uye_id = hedef;
    if p_islem = 'pin_sifirla' then
      update kulup.uyeler set pin_ozeti = null, hatali = 0, kilit = null where id = hedef;
    else
      update kulup.uyeler set aktif = false, yonetici = false where id = hedef;
      delete from kulup.oylar where uye_id = hedef and tur_id = t.id;
      delete from kulup.oylar where oneri_id in (select id from kulup.oneriler where uye_id = hedef and durum = 'aday');
      update kulup.oneriler set durum = 'geri' where uye_id = hedef and durum = 'aday';
    end if;
  else
    raise exception 'Bilinmeyen işlem.';
  end if;
  return kulup.durum_json(u);
end $$;

create or replace function public.fk_abone(p_token text, p_adres text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare u kulup.uyeler := kulup.uye_bul(p_token);
begin
  -- Yalnızca bilinen bildirim sunucuları; gönderici işlev başka adrese istek atmasın
  if p_adres !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' or length(p_adres) > 1000
     or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'Bu tarayıcının bildirimleri desteklenmiyor.';
  end if;
  insert into kulup.aboneler (uye_id, adres, p256dh, auth, oturum)
  values (u.id, p_adres, p_p256dh, p_auth, encode(extensions.digest(p_token, 'sha256'), 'hex'))
  on conflict (adres) do update set uye_id = excluded.uye_id, p256dh = excluded.p256dh, auth = excluded.auth, oturum = excluded.oturum;
  delete from kulup.aboneler where uye_id = u.id
    and id not in (select id from kulup.aboneler where uye_id = u.id order by eklenme desc limit 10);
end $$;

create or replace function public.fk_abone_sil(p_token text, p_adres text) returns void
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare u kulup.uyeler := kulup.uye_bul(p_token);
begin
  delete from kulup.aboneler where adres = p_adres and uye_id = u.id;
end $$;

create or replace function public.fk_tercih(p_token text, p_tur text, p_acik boolean) returns jsonb
language plpgsql security definer set search_path = kulup, public, extensions as $$
declare u kulup.uyeler := kulup.uye_bul(p_token);
begin
  insert into kulup.tercihler (uye_id) values (u.id) on conflict do nothing;
  update kulup.tercihler set
    film = case when p_tur = 'film' then p_acik else film end,
    hatirlatma = case when p_tur = 'hatirlatma' then p_acik else hatirlatma end,
    mesaj = case when p_tur = 'mesaj' then p_acik else mesaj end,
    oneri = case when p_tur = 'oneri' then p_acik else oneri end
  where uye_id = u.id;
  return kulup.durum_json(u);
end $$;

-- ---------- Yetkiler ----------

revoke all on all tables in schema kulup from public;
revoke all on all functions in schema kulup from public;
revoke all on function public.fk_katil(text, text, text), public.fk_durum(text), public.fk_cikis(text),
  public.fk_oner(text, jsonb, text), public.fk_geri_cek(text, uuid), public.fk_oy(text, uuid, boolean),
  public.fk_puanla(text, uuid, int, text), public.fk_yonet(text, text, jsonb),
  public.fk_mesajlar(text, uuid, text), public.fk_mesaj_yaz(text, uuid, text, boolean, bigint), public.fk_mesaj_sil(text, bigint),
  public.fk_abone(text, text, text, text), public.fk_abone_sil(text, text), public.fk_tercih(text, text, boolean) from public;
grant execute on function public.fk_katil(text, text, text), public.fk_durum(text), public.fk_cikis(text),
  public.fk_oner(text, jsonb, text), public.fk_geri_cek(text, uuid), public.fk_oy(text, uuid, boolean),
  public.fk_puanla(text, uuid, int, text), public.fk_yonet(text, text, jsonb),
  public.fk_mesajlar(text, uuid, text), public.fk_mesaj_yaz(text, uuid, text, boolean, bigint), public.fk_mesaj_sil(text, bigint),
  public.fk_abone(text, text, text, text), public.fk_abone_sil(text, text), public.fk_tercih(text, text, boolean) to anon;

insert into kulup.ayarlar (davet_kodu) values (kulup.rastgele_kod()) on conflict do nothing;

-- ---------- Zamanlayıcı ----------
-- Kurulamazsa uygulama yine çalışır, yalnızca bildirimler gitmez; sonuç satırında görünür.
do $do$
begin
  create extension if not exists pg_net with schema extensions;
  create extension if not exists pg_cron with schema pg_catalog;
  execute $q$select cron.schedule('film-kulubu', '*/5 * * * *', 'select kulup.zamanli()')$q$;
  execute $q$select cron.schedule('film-kulubu-temizlik', '30 3 * * *', 'delete from cron.job_run_details where end_time < now() - interval ''3 days''')$q$;
exception when others then raise warning 'zamanlayıcı kurulamadı: %', sqlerrm;
end $do$;

notify pgrst, 'reload schema';

select davet_kodu as "Davet kodunuz",
  case when (select count(*) from pg_extension where extname in ('pg_net', 'pg_cron')) = 2 then 'kuruldu' else 'KURULAMADI' end as "Zamanlayıcı"
from kulup.ayarlar;
