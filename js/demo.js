// Smyšlená data pro ?demo: náhodná, ale při každém otevření stejná křivka. Nejsou to skutečné kurzy.
window.DemoData = function () {
  "use strict";
  const V = window.Vypocty, dny = [];
  for (let d = V.ocekavanyDen(new Date()); dny.length < 1560; d = V.posunDny(d, -1)) if (!V.jeVikend(d)) dny.unshift(d);
  const nahoda = (s) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 - 0.5; };
  const krivka = (seminko, stred, rozptyl, mist) => {
    const n = nahoda(seminko); let x = 0.6;
    return dny.map((d, i) => { x += n() * 0.16 - x * 0.006; return { d, k: +(stred * (1 + rozptyl * (x + 0.5 * Math.sin(i / 160 + seminko)))).toFixed(mist) }; });
  };
  const meny = { EUR: krivka(11, 24.6, 0.018, 3), USD: krivka(29, 22.4, 0.03, 3), GBP: krivka(5, 29.2, 0.022, 3), PHP: krivka(41, 0.385, 0.03, 5) };
  const posledni = (m) => meny[m][meny[m].length - 1].k, lis = (m, p) => ({ nakup: +(posledni(m) * (0.998 - p)).toFixed(3), prodej: +(posledni(m) * (0.998 + p)).toFixed(3) });
  const ted = new Date().toISOString(), ok = { pokus: ted, uspech: ted, chyba: null };
  return {
    ja: "Robin", meny, tarif: "standard", email: true,
    exchange: { listek: { EUR: lis("EUR", 0.0025), USD: lis("USD", 0.004), GBP: lis("GBP", 0.0035) }, cas: "11:03:00", nacteno: ted },
    stav: { cnb: ok, exchange: ok, hlidani: ok },
    hlidani: [
      { id: "h1", z: "EUR", na: "CZK", typ: "percentil", hodnota: 90, aktivni: true, zadal: "Robin", vytvoreno: ted },
      { id: "h2", z: "EUR", na: "CZK", typ: "kurz", hodnota: +(posledni("EUR") * 1.008).toFixed(2), aktivni: true, zadal: "Alex", vytvoreno: ted },
    ],
  };
};
