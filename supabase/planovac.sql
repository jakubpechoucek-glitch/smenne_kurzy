-- Pravidelná kontrola hlídání přímo v databázi (rozšíření pg_cron, časy jsou v UTC).
-- ČNB vyhlašuje kurz v pracovní dny po 14:30, Exchange obchoduje do 17:00.
-- 14:05 UTC je v Praze 15:05 v zimě a 16:05 v létě, takže se dá stihnout ještě týž den.
-- Druhý běh v 17:05 UTC je záloha, kdyby byl první neúspěšný.
create extension if not exists pg_cron;
select cron.schedule('smenne-kurzy-kontrola', '5 14,17 * * 1-5', 'select public.kur_kontrola()');
