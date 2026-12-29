# Směnné kurzy

Vyplatí se dnes směnit peníze? Malá webová aplikace hlavně pro směnu EUR → CZK.

- **Web:** https://jakubpechoucek-glitch.github.io/smenne_kurzy/ (přihlášení společné s Rozcestníkem)
- **Ukázka bez přihlášení:** https://jakubpechoucek-glitch.github.io/smenne_kurzy/?demo (smyšlené kurzy)

## Co umí
1. **Dnes:** jak dobrý je dnešní kurz proti poslednímu roku, kolik dostanu přes Exchange a přes Revolut po poplatcích, graf od roku 2020.
2. **Čekat?:** zpětná zkouška na skutečných kurzech, jestli se vyplatilo čekat na lepší kurz.
3. **Hlídání:** upozornění, až kurz dosáhne zadané hodnoty nebo bude výjimečně dobrý.

## Jak je to postavené
Statická stránka bez buildu na GitHub Pages, data a přihlášení v Supabase.

| Soubor | K čemu je |
|---|---|
| `index.html`, `css/style.css` | stránka a vzhled |
| `js/app.js` | obrazovky a ovládání |
| `js/vypocty.js` | všechny výpočty, bez práce se stránkou (jdou testovat) |
| `js/graf.js` | kreslení grafu a stupnice |
| `js/uloziste.js` | čtení a ukládání: databáze, nebo paměť v ukázce |
| `js/demo.js` | smyšlené kurzy pro `?demo` |
| `supabase/schema.sql`, `supabase/planovac.sql` | tabulky, funkce, oprávnění a plánovaná kontrola |
| `tests/` | testy výpočtů a databáze |
| `docs/NAVRH.md` | rozhodnutí, zdroje kurzů a datový model |

## Testy
```
node --test tests/vypocty.test.js
node --test tests/databaze.test.js   # potřebuje nainstalovaný Postgres, na internet nesahá
```
Místní spuštění: adresáře `rozcestnik` a `smenne_kurzy` vedle sebe, spustit z nadřazené složky jednoduchý server a otevřít `/smenne_kurzy/?demo`.

## Zapojení e-mailů
Bez klíče aplikace funguje, jen neposílá e-maily a sama to na záložce Hlídání řekne.
1. Založit účet na https://resend.com stejným e-mailem, kam mají upozornění chodit. Bez vlastní domény posílá Resend jen na adresu účtu, takže hlídání založené někým jiným ukáže chybu odeslání (v aplikaci splněné hlídání uvidí normálně).
2. Vytvořit API klíč (stačí oprávnění „Sending access“).
3. V Supabase otevřít *Integrations → Vault → Add new secret*, název `kurzy_resend_klic`, hodnota je klíč. **Klíč nikdy nedávat do kódu ani do gitu.**
