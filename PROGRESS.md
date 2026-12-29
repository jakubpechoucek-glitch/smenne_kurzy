# Stav projektu

## Hotovo (29. 12. 2026)
- Nová verze od základu: Dnes, Čekat?, Hlídání, ukázka `?demo`, světlý i tmavý vzhled
- Databáze: tabulky `kur_*`, kurzy ČNB 2020–2026 včetně PHP, lístek Exchange, kontrola každý pracovní den (`pg_cron`)
- Testy výpočtů a databáze, úprava dlaždice a dokumentace na Rozcestníku

- Nasazeno na GitHub Pages, Rozcestník vede na novou adresu, stará služba na Renderu pozastavená

## Zbývá
1. Zkontrolovat přihlášení a skutečná data na nasazené stránce
2. Ověřit první skutečné upozornění z hlídání (klíč pro e-maily je zapojený, zkušební e-mail Resend přijal)
3. Nastavit skutečný tarif Revolutu (na záložce Dnes)
4. Až se nová verze osvědčí, starou službu na Renderu smazat

## Hlídat
- Změna stránky exchange.cz: aplikace ukáže chybu a poslední známý lístek
- Sazebník Exchange a ceník Revolutu: ověřit jednou za půl roku (`js/vypocty.js`)
