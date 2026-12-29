# Směnné kurzy

- Na začátku si přečti `PROGRESS.md` a `docs/NAVRH.md`, na konci `PROGRESS.md` aktualizuj.
- Statická stránka bez buildu. Výpočty patří do `js/vypocty.js` a musí mít test.
- Pravidlo hlídání je na dvou místech, `hlidaniSplneno()` v `js/vypocty.js` a `kur_vyhodnot()` v `supabase/schema.sql`. Měň obě, shodu hlídá test.
- Tabulku `akc_kurzy` sdílí Akcie a Car-log: neměň její strukturu a nic z ní nemaž.
- Po změně JS nebo CSS zvyš verzi `?v=` v `index.html`.
- Změnu databáze zapiš do `supabase/schema.sql` a nejdřív pusť `tests/databaze.test.js`.
- Repozitář je veřejný: žádná jména, částky, klíče ani skutečná hlídání.
