// Výpočty na smyšlených kurzech. Pouští se:  node --test tests/vypocty.test.js
const { test } = require("node:test"), assert = require("node:assert");
const V = require("../js/vypocty.js");
const blizko = (a, b, o = 1e-9) => assert.ok(Math.abs(a - b) < o, `${a} ≠ ${b}`);
const dny = (n, f, od = "2024-01-01") => Array.from({ length: n }, (_, i) => ({ d: V.posunDny(od, i), k: f(i) }));

test("čísla se čtou tak, jak je lidé píšou", () => {
  for (const [t, n] of [["24,10", 24.1], ["1 000", 1000], ["1.000,50", 1000.5], ["24.10", 24.1], ["1\u00a0234,5", 1234.5], [",5", 0.5], ["7", 7]]) assert.strictEqual(V.cislo(t), n, t);
  for (const t of ["", "abc", "-5", "1,2,3", "12 Kč", null, undefined]) assert.strictEqual(V.cislo(t), null, String(t));
});

test("řada: přímý, obrácený a křížový kurz", () => {
  const meny = { EUR: [{ d: "2026-01-01", k: 25 }, { d: "2026-01-02", k: 24 }], USD: [{ d: "2026-01-02", k: 20 }] };
  assert.deepStrictEqual(V.rada(meny, "EUR", "CZK"), meny.EUR);
  blizko(V.rada(meny, "CZK", "EUR")[0].k, 0.04);
  assert.deepStrictEqual(V.rada(meny, "EUR", "USD"), [{ d: "2026-01-02", k: 1.2 }]);      // jen dny, kdy jsou obě měny
  assert.deepStrictEqual(V.rada(meny, "EUR", "EUR"), []);
  assert.deepStrictEqual(V.rada({}, "EUR", "CZK"), []);
});

test("percentil: nejlepší kurz 100, nejhorší 0, shodný se nepočítá jako horší", () => {
  const roste = dny(400, (i) => 20 + i / 100), klesa = dny(400, (i) => 30 - i / 100), stoji = dny(400, () => 25);
  assert.strictEqual(V.percentil(roste, 399), 100); assert.strictEqual(V.percentil(klesa, 399), 0); assert.strictEqual(V.percentil(stoji, 399), 0);
  assert.strictEqual(V.percentil(roste, 0), null);
  // starší než rok už nerozhoduje
  const zlom = dny(800, (i) => (i < 400 ? 50 : 20 + i / 1000)); assert.strictEqual(V.percentil(zlom, 799), 100);
  assert.deepStrictEqual([97, 75, 74.9, 40, 39.9, null].map(V.verdikt), ["dobry", "dobry", "prumerny", "prumerny", "slaby", "neznamy"]);
});

test("hodnocení: průměr, minimum a maximum za poslední rok", () => {
  const h = V.hodnoceni(dny(730, (i) => (i < 365 ? 99 : 20 + (i - 365) / 364)));
  assert.strictEqual(h.okno.length, 365); blizko(h.prumer, 20.5); blizko(h.max.k, 21); blizko(h.min.k, 20); assert.strictEqual(h.den, h.max.d);
  assert.strictEqual(V.hodnoceni([]), null);
});

test("zkouška čekání: když kurz pořád roste, vyplatí se; když klesá, nevyplatí", () => {
  const roste = V.zkouska(dny(1500, (i) => 20 * 1.0001 ** i)), klesa = V.zkouska(dny(1500, (i) => 20 * 0.9999 ** i));
  assert.ok(roste.idealni > 0.8 && roste.natrikrat > 0 && Math.abs(roste.nejhorsi) < 1e-9);
  blizko(roste.pravidlo, 0);                                                           // kurz je hned „dobrý“, takže se mění hned
  assert.ok(klesa.pravidlo < -0.8, "čeká marně až do konce"); blizko(klesa.idealni, 0); assert.strictEqual(klesa.pravidloHorsi, klesa.pocet);
  assert.strictEqual(V.zkouska(dny(100, () => 25)), null);                             // krátká historie
});

test("zkouška nevidí do budoucna", () => {
  // Kurz vyskočí až po lhůtě čekání: pravidlo z toho nesmí nic mít
  const r = dny(520, (i) => (i > 500 ? 40 : 25 - i / 1000)), z = V.zkouska(r, { maxDni: 30 });
  assert.ok(z.pravidlo <= 0, String(z.pravidlo));
});

test("očekávaný den kurzu ČNB podle pražského času", () => {
  const den = (t) => V.ocekavanyDen(new Date(t));
  assert.strictEqual(den("2026-12-28T13:30:00Z"), "2026-12-25");       // pondělí 14:30 v Praze, ještě nevyšel
  assert.strictEqual(den("2026-12-28T13:45:00Z"), "2026-12-28");
  assert.strictEqual(den("2026-07-06T12:45:00Z"), "2026-07-06");       // letní čas
  assert.strictEqual(den("2026-12-27T20:00:00Z"), "2026-12-25");       // neděle → pátek
  assert.strictEqual(den("2026-12-28T23:30:00Z"), "2026-12-28");       // v Praze už je úterý 0:30
});

test("Exchange: nákup, obrácený směr a poplatky podle sazebníku", () => {
  const l = { EUR: { nakup: 24.4, prodej: 24.6 }, USD: { nakup: 22, prodej: 22.2 } };
  assert.strictEqual(V.kurzExchange(l, "EUR", "CZK"), 24.4); blizko(V.kurzExchange(l, "CZK", "EUR"), 1 / 24.6);
  assert.strictEqual(V.kurzExchange(l, "PHP", "CZK"), null); assert.strictEqual(V.kurzExchange(l, "EUR", "USD"), null); assert.strictEqual(V.kurzExchange(null, "EUR", "CZK"), null);
  blizko(V.stredExchange(l, "EUR", "CZK"), 24.5);
  const e = (castka, z = "EUR") => V.presExchange({ castka, kurz: 25, z, na: "CZK", czkZaNa: 1 });
  assert.strictEqual(e(1999).dostanu, 49975 - 100); assert.strictEqual(e(2000).dostanu, 50000);
  assert.strictEqual(e(2000, "USD").poplatek, 200); assert.strictEqual(e(4000, "USD").poplatek, 0); assert.strictEqual(e(0).dostanu, 0);
  // poplatek je v Kč i tehdy, když dostávám eura
  blizko(V.presExchange({ castka: 10000, kurz: 0.04, z: "CZK", na: "EUR", czkZaNa: 25 }).dostanu, 400 - 4);
});

test("Revolut: limit tarifu, přirážka nad limit a víkend", () => {
  const r = (castka, tarif, vikend = false) => V.presRevolut({ castka, kurz: 25, tarif, vikend, czkZaNa: 1 }).dostanu;
  assert.strictEqual(r(1000, "standard"), 25000);
  assert.strictEqual(r(5000, "standard"), 125000 - 1000);              // 1 % z částky nad 25 000 Kč
  assert.strictEqual(r(5000, "plus"), 125000 - 250);
  assert.strictEqual(r(5000, "premium", true), 125000);
  assert.strictEqual(r(1000, "standard", true), 24750);
  assert.strictEqual(r(5000, "standard", true), 125000 - 1000 - 1250);
});

test("hlídání podle hodnoty", () => {
  const r = dny(10, (i) => 24 + i / 10);
  assert.strictEqual(V.hlidaniSplneno({ typ: "kurz", hodnota: 24.9 }, r), true); assert.strictEqual(V.hlidaniSplneno({ typ: "kurz", hodnota: "24.91" }, r), false);
  assert.strictEqual(V.hlidaniSplneno({ typ: "kurz", hodnota: 1 }, []), null);
});

test("odložený e-mail: jen když se podmínka splnila znovu do 7 dnů", () => {
  const h = { aktivni: true, splneno_od: "2026-12-31", upozorneno: "2026-12-29T14:05:00Z" };
  assert.strictEqual(V.odlozenyEmail(h), "2027-01-05");
  assert.strictEqual(V.odlozenyEmail({ ...h, splneno_od: "2026-12-29" }), null);       // za tohle splnění už e-mail přišel
  assert.strictEqual(V.odlozenyEmail({ ...h, splneno_od: null }), null);
  assert.strictEqual(V.odlozenyEmail({ ...h, upozorneno: null }), null);
  assert.strictEqual(V.odlozenyEmail({ ...h, aktivni: false }), null);
});
