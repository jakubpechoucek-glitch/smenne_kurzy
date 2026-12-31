-- Směnné kurzy: tabulky kur_* a funkce v rodinném projektu Supabase.
-- Předpokládá to, co už v databázi je: je_clen(), moje_jmeno(), tabulku akc_kurzy (kurzy ČNB,
-- společná s Akciemi a Car-logem) a rozšíření http a vault.
-- Klíč pro e-maily tu není a nikdy nebude: patří do Supabase Vault pod názvem kurzy_resend_klic.

-- ---------- tabulky ----------
-- Kurzy směnáren po dnech (za den platí poslední načtený lístek). Kč za 1 jednotku měny.
create table public.kur_platformy (
  platforma  text not null check (platforma in ('exchange')),
  mena       text not null check (mena ~ '^[A-Z]{3}$'),
  datum      date not null,
  nakup      numeric not null check (nakup > 0),        -- za kolik měnu vykupují
  prodej     numeric not null check (prodej > 0),       -- za kolik ji prodávají
  cas_listku text check (length(cas_listku) <= 40),
  nacteno    timestamptz not null default now(),
  primary key (platforma, mena, datum)
);

-- Hlídání: „dej vědět, až 1 Z bude aspoň hodnota NA“ (typ kurz)
-- nebo „až bude kurz lepší než hodnota % dnů za poslední rok“ (typ percentil).
create table public.kur_hlidani (
  id            uuid primary key default gen_random_uuid(),
  z             text not null check (z in ('CZK','EUR','USD','GBP','PHP')),
  na            text not null check (na in ('CZK','EUR','USD','GBP','PHP')),
  typ           text not null check (typ in ('kurz','percentil')),
  hodnota       numeric not null check (hodnota > 0),
  aktivni       boolean not null default true,
  -- stav vyplňuje jen databáze
  splneno_od    date,
  splneno_kurz  numeric,
  ceka_na_email boolean not null default false,
  upozorneno    timestamptz,
  chyba_emailu  text,
  zadal         text,
  email         text,
  vytvoreno     timestamptz not null default now(),
  constraint kur_hlidani_par check (z <> na),
  constraint kur_hlidani_procenta check (typ <> 'percentil' or hodnota < 100)
);

-- Kdy se co naposledy povedlo a případná chyba, ať selhání není potichu
create table public.kur_stav (
  zdroj  text primary key check (zdroj in ('cnb','exchange','hlidani')),
  pokus  timestamptz,
  uspech timestamptz,
  chyba  text
);
insert into public.kur_stav (zdroj) values ('cnb'), ('exchange'), ('hlidani');

create table public.kur_nastaveni (
  klic    text primary key check (klic in ('revolut_tarif')),
  hodnota text not null check (length(hodnota) <= 40)
);
insert into public.kur_nastaveni values ('revolut_tarif', 'standard');

-- ---------- oprávnění: nepřihlášený nic, rodina čte; zapisovat smí jen to, co je potřeba ----------
do $$
declare t text;
begin
  foreach t in array array['kur_platformy','kur_hlidani','kur_stav','kur_nastaveni'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "jen rodina" on public.%I for all to authenticated using ((select public.je_clen())) with check ((select public.je_clen()))', t);
  end loop;
end $$;
grant insert (id, z, na, typ, hodnota), update (hodnota, aktivni), delete on public.kur_hlidani to authenticated;
grant update (hodnota) on public.kur_nastaveni to authenticated;

-- Kdo hlídání založil a kam se posílá e-mail, určuje přihlášení. Z prohlížeče to nejde podvrhnout,
-- takže nikdo nemůže nechat posílat e-maily na cizí adresu.
create function public.kur_hlidani_pred() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if auth.jwt() ->> 'email' is not null then
      new.zadal := public.moje_jmeno();
      new.email := lower(auth.jwt() ->> 'email');
    end if;
  elsif new.hodnota is distinct from old.hodnota or new.aktivni is distinct from old.aktivni then
    new.splneno_od := null; new.splneno_kurz := null; new.ceka_na_email := false;
    new.upozorneno := null; new.chyba_emailu := null;
  end if;
  return new;
end $$;
create trigger kur_hlidani_pred before insert or update on public.kur_hlidani
  for each row execute function public.kur_hlidani_pred();

-- ---------- čtení zdrojů ----------
-- Soubor rok.txt: "Datum|1 AUD|…|100 PHP|…" a pak "28.12.2026|14,933|…". Hlavička se může v roce opakovat.
create function public.kur_rozeber_cnb(txt text) returns table (datum date, mena text, kurz numeric)
language sql immutable set search_path = '' as $$
  with radky as (
    select ord, string_to_array(r, '|') c from regexp_split_to_table(coalesce(txt, ''), E'\r?\n') with ordinality t(r, ord)
  ), bloky as (
    select ord, c, count(*) filter (where c[1] = 'Datum') over (order by ord) blok from radky
  ), hlavicky as (select blok, c from bloky where c[1] = 'Datum')
  select to_date(b.c[1], 'DD.MM.YYYY'), split_part(h.c[i], ' ', 2),
         round(replace(b.c[i], ',', '.')::numeric / split_part(h.c[i], ' ', 1)::numeric, 6)
  from bloky b join hlavicky h using (blok) cross join lateral generate_series(2, least(cardinality(b.c), cardinality(h.c))) i
  where b.c[1] ~ '^\d\d\.\d\d\.\d{4}$' and b.c[i] ~ '^\d+(,\d+)?$' and h.c[i] ~ '^\d+ [A-Z]{3}$'
$$;

-- Devizový (bezhotovostní) lístek na veřejné stránce exchange.cz
create function public.kur_rozeber_exchange(txt text) returns table (mena text, nakup numeric, prodej numeric, cas text)
language sql immutable set search_path = '' as $$
  with tab as (
    select split_part(split_part(coalesce(txt, ''), '<table class="ratelist" data-type="devizy">', 2), '</table>', 1) t
  ), kusy as (
    select k, substring(tab.t from '<caption[^>]*>([^<]*)</caption>') cas
    from tab cross join lateral regexp_split_to_table(tab.t, '<tr data-curr="') with ordinality s(k, n) where n > 1
  ), cisla as (
    select left(k, 3) mena, btrim(cas) cas, substring(k from '<td>\s*(\d+)\s*</td>')::numeric mnozstvi,
      replace(substring(k from 'highlight buy[^>]*>\s*<span>\s*(\d+(?:,\d+)?)\s*</span>'), ',', '.')::numeric nakup,
      replace(substring(k from 'highlight sell[^>]*>\s*<span>\s*(\d+(?:,\d+)?)\s*</span>'), ',', '.')::numeric prodej
    from kusy
  )
  select mena, round(nakup / mnozstvi, 6), round(prodej / mnozstvi, 6), cas
  from cisla where mena ~ '^[A-Z]{3}$' and mnozstvi > 0 and nakup > 0 and prodej >= nakup
$$;

create function public.kur_stahni_url(adresa text) returns text
language plpgsql set search_path = '' as $$
declare odp record;
begin
  -- volání z prohlížeče má limit 8 s, proto krátké čekání
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT', '4');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '7');
  select status, content into odp from extensions.http_get(adresa);
  if odp.status <> 200 then raise exception 'server odpověděl kódem %', odp.status; end if;
  return odp.content;
end $$;

-- Kurzy ČNB za rok do společné tabulky akc_kurzy; přepíše jen to, co se změnilo
create function public.kur_nacti_cnb(rok integer) returns integer
language plpgsql set search_path = '' as $$
declare n integer; txt text;
begin
  txt := public.kur_stahni_url('https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/rok.txt?rok=' || rok);
  if (select count(*) from public.kur_rozeber_cnb(txt) c where c.mena = 'EUR') = 0 then raise exception 'soubor ČNB neobsahuje kurz eura'; end if;
  insert into public.akc_kurzy as a (datum, mena, kurz)
  select c.datum, c.mena, c.kurz from public.kur_rozeber_cnb(txt) c
  where c.mena in ('EUR','USD','GBP','PHP','CHF','DKK','PLN','SEK','NOK','JPY','CAD','AUD','HKD')
  on conflict (datum, mena) do update set kurz = excluded.kurz where a.kurz is distinct from excluded.kurz;
  get diagnostics n = row_count;
  return n;
end $$;

create function public.kur_nacti_exchange() returns integer
language plpgsql set search_path = '' as $$
declare n integer; txt text; eur numeric; cnb numeric;
begin
  txt := public.kur_stahni_url('https://www.exchange.cz/devizy-a-zahranicni-platby');
  select (r.nakup + r.prodej) / 2 into eur from public.kur_rozeber_exchange(txt) r where r.mena = 'EUR';
  select k.kurz into cnb from public.akc_kurzy k where k.mena = 'EUR' order by k.datum desc limit 1;
  -- pojistka proti změně stránky: radši chyba než nesmyslný kurz
  if eur is null then raise exception 'na stránce Exchange se nenašel kurz eura'; end if;
  if cnb is not null and abs(eur / cnb - 1) > 0.1 then raise exception 'kurz Exchange (%) je moc daleko od ČNB (%)', round(eur, 3), cnb; end if;
  insert into public.kur_platformy (platforma, mena, datum, nakup, prodej, cas_listku)
  select 'exchange', r.mena, (now() at time zone 'Europe/Prague')::date, r.nakup, r.prodej, left(r.cas, 40) from public.kur_rozeber_exchange(txt) r
  on conflict (platforma, mena, datum) do update
    set nakup = excluded.nakup, prodej = excluded.prodej, cas_listku = excluded.cas_listku, nacteno = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Načte jeden zdroj a výsledek (i chybu) zapíše do kur_stav. Vrací text chyby, nebo null.
create function public.kur_nacti(co text) returns text
language plpgsql set search_path = '' as $$
declare dnes date := (now() at time zone 'Europe/Prague')::date; potiz text;
begin
  update public.kur_stav set pokus = now() where zdroj = co;
  begin
    if co = 'cnb' then
      -- začátkem ledna ještě mohou chybět poslední prosincové dny
      if extract(doy from dnes) <= 10 then perform public.kur_nacti_cnb(extract(year from dnes)::int - 1); end if;
      perform public.kur_nacti_cnb(extract(year from dnes)::int);
    elsif co = 'exchange' then
      perform public.kur_nacti_exchange();
    end if;
  exception when others then potiz := left(sqlerrm, 300);
  end;
  update public.kur_stav set chyba = potiz, uspech = case when potiz is null then now() else uspech end where zdroj = co;
  return potiz;
end $$;

-- ---------- hlídání ----------
-- Řada kurzů páru (1 Z = ? NA) z kurzů ČNB
create function public.kur_rada(p_z text, p_na text, od date) returns table (datum date, kurz numeric)
language sql stable set search_path = '' as $$
  select a.datum, a.kurz from public.akc_kurzy a where p_na = 'CZK' and a.mena = p_z and a.datum > od
  union all
  select b.datum, 1 / b.kurz from public.akc_kurzy b where p_z = 'CZK' and b.mena = p_na and b.datum > od
  union all
  select a.datum, a.kurz / b.kurz from public.akc_kurzy a join public.akc_kurzy b on b.datum = a.datum and b.mena = p_na
  where p_z <> 'CZK' and p_na <> 'CZK' and a.mena = p_z and a.datum > od
$$;

-- Stejné pravidlo jako hlidaniSplneno() v js/vypocty.js
create function public.kur_vyhodnot() returns void
language plpgsql set search_path = '' as $$
declare h record; ted record; splneno boolean; naposledy date; dnes date := (now() at time zone 'Europe/Prague')::date;
begin
  for h in select * from public.kur_hlidani where aktivni for update loop
    select r.datum, r.kurz into ted from public.kur_rada(h.z, h.na, current_date - 30) r order by r.datum desc limit 1;
    if ted.datum is null then continue; end if;
    if h.typ = 'kurz' then
      splneno := ted.kurz >= h.hodnota;
    else
      select 100.0 * count(*) filter (where r.kurz < ted.kurz) / nullif(count(*), 0) >= h.hodnota into splneno
      from public.kur_rada(h.z, h.na, ted.datum - 365) r where r.datum < ted.datum;
    end if;
    if coalesce(splneno, false) then
      -- Za jedno splnění jeden e-mail a mezi e-maily aspoň 7 dní. Když se podmínka splní znovu dřív,
      -- upozornění se jen odloží: přijde po 7 dnech, pokud pořád platí.
      naposledy := (h.upozorneno at time zone 'Europe/Prague')::date;
      update public.kur_hlidani set
        splneno_od = coalesce(splneno_od, ted.datum), splneno_kurz = ted.kurz,
        ceka_na_email = naposledy is null or (naposledy < coalesce(splneno_od, ted.datum) and naposledy <= dnes - 7)
      where id = h.id;
    elsif h.splneno_od is not null or h.ceka_na_email then
      update public.kur_hlidani set splneno_od = null, splneno_kurz = null, ceka_na_email = false, chyba_emailu = null where id = h.id;
    end if;
  end loop;
end $$;

-- E-mail přes resend.com. Bez klíče ve Vaultu vrátí 'nezapojeno', jinak null (posláno) nebo text chyby.
create function public.kur_posli_email(komu text, predmet text, obsah text) returns text
language plpgsql set search_path = '' as $$
declare klic text; odp record;
begin
  select s.decrypted_secret into klic from vault.decrypted_secrets s where s.name = 'kurzy_resend_klic';
  if coalesce(klic, '') = '' then return 'nezapojeno'; end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '15');
  select r.status, r.content into odp from extensions.http((
    'POST', 'https://api.resend.com/emails', array[extensions.http_header('Authorization', 'Bearer ' || klic)], 'application/json',
    jsonb_build_object('from', 'Směnné kurzy <onboarding@resend.dev>', 'to', jsonb_build_array(komu), 'subject', predmet, 'html', obsah)::text
  )::extensions.http_request) r;
  if odp.status between 200 and 299 then return null; end if;
  return left('Resend ' || odp.status || ': ' || coalesce(odp.content, ''), 300);
exception when others then return left(sqlerrm, 300);
end $$;

create function public.kur_rozesli() returns void
language plpgsql set search_path = '' as $$
declare h record; potiz text; kurz text; nabidka text;
begin
  for h in select * from public.kur_hlidani where aktivni and ceka_na_email and email is not null for update loop
    kurz := replace(round(h.splneno_kurz, case when h.splneno_kurz >= 1 then 3 else 5 end)::text, '.', ',');
    select replace(round(p.nakup, 3)::text, '.', ',') into nabidka from public.kur_platformy p
      where p.platforma = 'exchange' and p.mena = h.z and h.na = 'CZK' and p.nacteno > now() - interval '1 day' order by p.datum desc limit 1;
    potiz := public.kur_posli_email(h.email, format('Dobrý kurz: 1 %s = %s %s', h.z, kurz, h.na),
      format('<p><strong>1 %s = %s %s</strong> (kurz ČNB).</p><p>%s</p>%s<p><a href="https://jakubpechoucek-glitch.github.io/smenne_kurzy/#prehled/%s-%s">Otevřít Směnné kurzy</a></p>',
        h.z, kurz, h.na,
        case when h.typ = 'kurz' then 'Dosáhl hodnoty, kterou hlídáš: ' || replace(trim_scale(h.hodnota)::text, '.', ',') || '.'
             else 'Je lepší než ' || replace(trim_scale(h.hodnota)::text, '.', ',') || ' % dnů za poslední rok.' end,
        case when nabidka is null then '' else '<p>Exchange dnes orientačně vykupuje za ' || nabidka || ' Kč.</p>' end,
        h.z, h.na));
    if potiz is null then
      update public.kur_hlidani set ceka_na_email = false, upozorneno = now(), chyba_emailu = null where id = h.id;
    elsif potiz <> 'nezapojeno' then
      update public.kur_hlidani set chyba_emailu = potiz where id = h.id;       -- zkusí se znovu při další kontrole
    end if;
  end loop;
end $$;

-- Pravidelná kontrola (pouští ji plánovač pg_cron)
create function public.kur_kontrola() returns void
language plpgsql set search_path = '' as $$
declare potiz text;
begin
  update public.kur_stav set pokus = now() where zdroj = 'hlidani';
  perform public.kur_nacti('cnb');
  perform public.kur_nacti('exchange');
  begin
    perform public.kur_vyhodnot();
    perform public.kur_rozesli();
  exception when others then potiz := left(sqlerrm, 300);
  end;
  update public.kur_stav set chyba = potiz, uspech = case when potiz is null then now() else uspech end where zdroj = 'hlidani';
end $$;

-- ---------- co smí volat aplikace ----------
-- Načte zdroj na požádání, nejvýš jednou za 10 minut, ať se cizí weby zbytečně nezatěžují
create function public.kur_aktualizuj(co text) returns text
language plpgsql security definer set search_path = '' as $$
declare potiz text;
begin
  if not public.je_clen() then raise exception 'Jen pro členy rodiny' using errcode = '42501'; end if;
  if co is null or co not in ('cnb', 'exchange') then raise exception 'Neznámý zdroj'; end if;
  if not pg_try_advisory_xact_lock(hashtext('kur_aktualizuj:' || co)) then return null; end if;
  if exists (select 1 from public.kur_stav where zdroj = co and pokus > now() - interval '10 minutes') then
    return (select chyba from public.kur_stav where zdroj = co);
  end if;
  potiz := public.kur_nacti(co);
  if co = 'cnb' and potiz is null then perform public.kur_vyhodnot(); end if;
  return potiz;
end $$;

-- Je v databázi klíč pro e-maily? (Klíč samotný nevrací.)
create function public.kur_email_zapojen() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.je_clen() then raise exception 'Jen pro členy rodiny' using errcode = '42501'; end if;
  return exists (select 1 from vault.decrypted_secrets where name = 'kurzy_resend_klic' and coalesce(decrypted_secret, '') <> '');
end $$;

-- Vnitřní funkce z prohlížeče volat nejde
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'kur\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.kur_aktualizuj(text), public.kur_email_zapojen() to authenticated;
