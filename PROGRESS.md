# Stav projektu

## Hotovo (29. 12. 2026)
- Nová verze od základu: Dnes, Čekat?, Hlídání, ukázka `?demo`, světlý i tmavý vzhled
- Databáze: tabulky `kur_*`, kurzy ČNB 2020–2026 včetně PHP, lístek Exchange, kontrola každý pracovní den (`pg_cron`)
- Testy výpočtů a databáze, úprava dlaždice a dokumentace na Rozcestníku

## Zbývá
1. Sloučit do `main` tady i v Rozcestníku a zapnout GitHub Pages (větev `main`, kořen)
2. Zkontrolovat přihlášení a skutečná data na nasazené stránce
3. Zapojit e-maily (postup v README)
4. Pozastavit starou službu na Renderu
5. Nastavit skutečný tarif Revolutu (na záložce Dnes)

## Hlídat
- Změna stránky exchange.cz: aplikace ukáže chybu a poslední známý lístek
- Sazebník Exchange a ceník Revolutu: ověřit jednou za půl roku (`js/vypocty.js`)
