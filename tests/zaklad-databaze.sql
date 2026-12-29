-- Zkušební náhrada toho, co v rodinné databázi už je (role, přihlášení, členové, kurzy, http, vault).
-- Jen pro místní test, na skutečné databázi nepouštět. Lidé i kurzy jsou smyšlení.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema extensions; create schema vault;
grant usage on schema auth, public, extensions to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create table public.clenove (email text primary key, jmeno text); alter table public.clenove enable row level security;
insert into public.clenove values ('robin@example.com', 'Robin'), ('alex@example.com', 'Alex');
create function public.je_clen() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.clenove where email = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
create function public.moje_jmeno() returns text language sql stable security definer set search_path = '' as $$ select jmeno from public.clenove where email = lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create table public.akc_kurzy (datum date, mena text, kurz numeric not null, primary key (datum, mena)); alter table public.akc_kurzy enable row level security;
create policy "jen rodina" on public.akc_kurzy for all to authenticated using (public.je_clen()) with check (public.je_clen());

-- Falešný internet: odpovědi podle začátku adresy, odeslané požadavky se zapisují
create table vault.decrypted_secrets (name text, decrypted_secret text);
create table extensions.odpovedi (zacatek text primary key, status integer, content text);
create table extensions.odeslano (n serial, adresa text, hlavicka text, telo text);
create type extensions.http_header as (field text, value text);
create type extensions.http_request as (method text, uri text, headers extensions.http_header[], content_type text, content text);
create type extensions.http_response as (status integer, content text);
create function extensions.http_header(f text, v text) returns extensions.http_header language sql as $$ select row(f, v)::extensions.http_header $$;
create function extensions.http_set_curlopt(a text, b text) returns boolean language sql as $$ select true $$;
create function extensions.http(q extensions.http_request) returns extensions.http_response language plpgsql as $$
declare o extensions.http_response;
begin
  insert into extensions.odeslano (adresa, hlavicka, telo) values (q.uri, (q.headers[1]).value, q.content);
  select status, content into o from extensions.odpovedi where q.uri like zacatek || '%';
  if o.status is null then raise exception 'Timeout'; end if;
  return o;
end $$;
create function extensions.http_get(u text) returns extensions.http_response language sql as $$ select extensions.http(row('GET', u, null, null, null)::extensions.http_request) $$;
