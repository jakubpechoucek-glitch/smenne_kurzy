# Návrh a rozhodnutí

## Zadání
Mít přehled, kdy se vyplatí převést peníze z jedné měny do druhé, hlavně EUR → CZK. Portfolio není potřeba.
Srovnat dvě místa, kde se směňuje nejčastěji: Exchange s.r.o. a Revolut.

## Proč nová verze
Původní aplikace (React, Express, SQLite na Renderu) měla tyto chyby:
- databáze v souboru se při každém restartu serveru smazala i s alarmy,
- server po nečinnosti usínal, takže nic nehlídal,
- data šla číst i měnit bez přihlášení,
- alarm v opačném směru (CZK → EUR) se spouštěl špatně.

Proto: statická stránka, databáze Supabase společná s ostatními aplikacemi a hlídání přímo v databázi.

## Kde se berou kurzy
| Zdroj | Jak | Poznámka |
|---|---|---|
| ČNB | soubor `rok.txt` do tabulky `akc_kurzy` | denní kurz, vyhlašuje se v pracovní dny po 14:30; tabulku sdílí Akcie a Car-log |
| Exchange | devizový lístek na veřejné stránce exchange.cz | orientační, závazný kurz jen po telefonu; `robots.txt` stránku povoluje, `/xmldata/` a `/data/` ne, proto se nepoužívají; PHP nemá |
| Revolut | odhad: střed trhu mínus poplatky podle tarifu | automatické čtení Revolut blokuje a neobcházíme to; kurz jde ručně opsat z aplikace |

Poplatky jsou v `js/vypocty.js` (`EXCHANGE`, `REVOLUT`) i s datem, ke kterému platí. **Jednou za čas je zkontrolovat.**

## Jak se hodnotí kurz
Kolik procent obchodních dnů za poslední rok mělo horší kurz. Aspoň 75 % = dobrý, pod 40 % = slabý.
Kurz do budoucna nikdo spolehlivě neodhadne, aplikace proto nic nepředpovídá.

## Vyplatí se čekat?
Zkouška na kurzech ČNB, EUR → CZK, 69 měsíců, čekání nejvýš 90 dní, průměr proti směně hned:

| Postup | Výsledek |
|---|---|
| trefit nejlepší den (předem nejde) | +1,24 % |
| směnit natřikrát | −0,10 % |
| čekat na dobrý kurz | −0,19 % (22× líp, 35× hůř) |
| trefit nejhorší den | −1,30 % |

Závěr: čekání na dobrý kurz v průměru nepomohlo. Výběr místa, kde směnit, má podobný vliv a jde ovlivnit hned.

## Datový model
- `akc_kurzy` (datum, měna, kurz): kurzy ČNB, společná tabulka
- `kur_platformy` (platforma, měna, datum, nákup, prodej, čas lístku): lístek Exchange, jeden řádek na den a měnu
- `kur_hlidani` (z, na, typ, hodnota, aktivní + stav a e-mail, které plní databáze)
- `kur_stav` (zdroj, poslední pokus, úspěch, chyba): aby výpadek nebyl potichu
- `kur_nastaveni` (klíč, hodnota): tarif Revolutu

Čte a zapisuje jen rodina (Row Level Security). E-mail u hlídání doplňuje databáze z přihlášení, z prohlížeče ho podvrhnout nejde.
