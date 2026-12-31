// Směnné kurzy – výpočty bez práce se stránkou (testy: node --test tests/).
//
// Řada kurzů je pole { d: "2026-12-28", k: 24.52 } od nejstaršího po nejnovější.
// Kurz k říká, kolik jednotek měny NA dostanu za 1 jednotku měny Z. Vyšší je tedy
// vždy lepší pro toho, kdo směňuje Z → NA, ať jde o jakýkoli pár.
(function (koren, tovarna) {
  if (typeof module === "object" && module.exports) module.exports = tovarna();
  else koren.Vypocty = tovarna();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MENY = ["CZK", "EUR", "USD", "GBP", "PHP"];
  const ROK = 365;
  const PRAH_DOBRY = 75, PRAH_SLABY = 40;          // procento dnů za rok, které dnešní kurz překonává

  // ---------- datum ----------
  const naText = (dt) => dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
  function posunDny(den, o) {
    const [r, m, d] = den.split("-").map(Number);
    return new Date(Date.UTC(r, m - 1, d + o)).toISOString().slice(0, 10);
  }
  const denVTydnu = (den) => new Date(den + "T00:00:00Z").getUTCDay();   // 0 = neděle
  const jeVikend = (den) => [0, 6].includes(denVTydnu(den));

  // Datum a čas v Praze, ať je telefon nastavený na jakékoli pásmo
  function vPraze(okamzik) {
    const c = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(okamzik).map((x) => [x.type, x.value]));
    return { den: `${c.year}-${c.month}-${c.day}`, minuty: +c.hour * 60 + +c.minute };
  }

  // Den, ze kterého by už měl být kurz ČNB: vyhlašuje se v pracovní dny po 14:30.
  // Svátky nezná, tam se jen zbytečně jednou zeptá.
  function ocekavanyDen(okamzik) {
    const { den, minuty } = vPraze(okamzik);
    let d = minuty >= 14 * 60 + 40 ? den : posunDny(den, -1);
    while (jeVikend(d)) d = posunDny(d, -1);
    return d;
  }

  // ---------- čísla ----------
  // „24,10“, „1 000“, „1.000,50“ i „24.10“; nesmysl vrátí null
  function cislo(text) {
    let t = String(text ?? "").replace(/[\s\u00a0\u202f]/g, "");
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  // Kolik desetinných míst má u kurzu smysl ukazovat
  const mista = (k) => (k >= 100 ? 2 : k >= 1 ? 3 : k >= 0.1 ? 4 : 5);

  // ---------- řady ----------
  // meny = { EUR: [{d,k}], … } v Kč za jednotku; koruna je vždy 1
  function rada(meny, z, na) {
    if (z === na) return [];
    if (na === "CZK") return (meny[z] || []).slice();
    if (z === "CZK") return (meny[na] || []).map((x) => ({ d: x.d, k: 1 / x.k }));
    const druhe = new Map((meny[na] || []).map((x) => [x.d, x.k]));
    return (meny[z] || []).filter((x) => druhe.has(x.d)).map((x) => ({ d: x.d, k: x.k / druhe.get(x.d) }));
  }
  const odData = (r, od) => r.filter((x) => x.d > od);

  // Kolik procent předchozích dnů v okně mělo horší kurz než den s indexem i
  function percentil(r, i, dni = ROK) {
    const od = posunDny(r[i].d, -dni);
    let horsich = 0, dnu = 0;
    for (let j = i - 1; j >= 0 && r[j].d > od; j--) { dnu++; if (r[j].k < r[i].k) horsich++; }
    return dnu ? (100 * horsich) / dnu : null;
  }

  function hodnoceni(r, dni = ROK) {
    if (r.length < 2) return null;
    const i = r.length - 1, ted = r[i], okno = odData(r, posunDny(ted.d, -dni));
    let min = okno[0], max = okno[0], soucet = 0;
    for (const x of okno) { if (x.k < min.k) min = x; if (x.k > max.k) max = x; soucet += x.k; }
    return { den: ted.d, kurz: ted.k, percentil: percentil(r, i, dni), prumer: soucet / okno.length, min, max, okno };
  }
  const verdikt = (p) => (p == null ? "neznamy" : p >= PRAH_DOBRY ? "dobry" : p >= PRAH_SLABY ? "prumerny" : "slaby");

  function poMesicich(r) {
    const m = new Map();
    for (const x of r) {
      const klic = x.d.slice(0, 7), s = m.get(klic) || { mesic: klic, min: x.k, max: x.k, soucet: 0, n: 0 };
      s.min = Math.min(s.min, x.k); s.max = Math.max(s.max, x.k); s.soucet += x.k; s.n++; m.set(klic, s);
    }
    return [...m.values()].map((s) => ({ mesic: s.mesic, min: s.min, max: s.max, prumer: s.soucet / s.n })).reverse();
  }

  // ---------- vyplatí se čekat? ----------
  // Zpětná zkouška: každý měsíc (první obchodní den od 10.) přijdou peníze a porovná se směna hned
  // s čekáním nejvýš maxDni dní. Pravidlo „dobrý kurz“ vidí jen minulost, jako by se rozhodovalo tehdy.
  function zkouska(r, { maxDni = 90, prah = PRAH_DOBRY, denVMesici = 10, historie = ROK } = {}) {
    if (!r.length) return null;
    const zacatek = posunDny(r[0].d, historie), konec = r[r.length - 1].d, pripady = [], hotove = new Set();
    for (let i = 0; i < r.length; i++) {
      const mesic = r[i].d.slice(0, 7);
      if (+r[i].d.slice(8) < denVMesici || hotove.has(mesic)) continue;
      hotove.add(mesic);
      const do_ = posunDny(r[i].d, maxDni);
      if (r[i].d < zacatek || do_ > konec) continue;
      let j = i, max = 0, min = Infinity, pravidlo = null;
      for (; j < r.length && r[j].d <= do_; j++) {
        max = Math.max(max, r[j].k); min = Math.min(min, r[j].k);
        if (pravidlo === null && percentil(r, j) >= prah) pravidlo = r[j].k;
      }
      const naposled = r[j - 1].k;
      // na třikrát: hned, ve třetině a ve dvou třetinách čekání (nejbližší předchozí obchodní den)
      const ke = (dni) => { const cil = posunDny(r[i].d, dni); let q = i; while (q + 1 < r.length && r[q + 1].d <= cil) q++; return r[q].k; };
      const zmena = (k) => 100 * (k / r[i].k - 1);
      pripady.push({
        den: r[i].d, pravidlo: zmena(pravidlo ?? naposled), idealni: zmena(max), nejhorsi: zmena(min),
        natrikrat: zmena((r[i].k + ke(Math.round(maxDni / 3)) + ke(Math.round((2 * maxDni) / 3))) / 3),
      });
    }
    if (!pripady.length) return null;
    const prumer = (f) => pripady.reduce((s, x) => s + x[f], 0) / pripady.length;
    return {
      pocet: pripady.length, od: pripady[0].den, do: pripady[pripady.length - 1].den, maxDni,
      pravidlo: prumer("pravidlo"), idealni: prumer("idealni"), nejhorsi: prumer("nejhorsi"), natrikrat: prumer("natrikrat"),
      pravidloLepsi: pripady.filter((x) => x.pravidlo > 0.0001).length,
      pravidloHorsi: pripady.filter((x) => x.pravidlo < -0.0001).length,
      pravidloMin: Math.min(...pripady.map((x) => x.pravidlo)), pravidloMax: Math.max(...pripady.map((x) => x.pravidlo)),
    };
  }

  // ---------- kde směnit ----------
  // Exchange s.r.o.: sazebník platebních služeb platný od 3. 8. 2026 (příchozí SEPA platba v EUR, ostatní měny).
  // Revolut: ceník osobních účtů v ČR, stav 12/2026. Při změně ceníku stačí upravit tady.
  const EXCHANGE = { platnost: "3. 8. 2026", sepaZdarmaOd: 50000, sepa: 100, zahraniciZdarmaOd: 100000, zahranici: 200 };
  const REVOLUT = {
    platnost: "prosinec 2026",
    standard: { nazev: "Standard", limit: 25000, nadLimit: 1, vikend: 1 },
    plus: { nazev: "Plus", limit: 75000, nadLimit: 0.5, vikend: 0.5 },
    premium: { nazev: "Premium, Metal, Ultra", limit: Infinity, nadLimit: 0, vikend: 0 },
  };

  // listek = { EUR: { nakup, prodej } } v Kč za jednotku z pohledu směnárny
  function kurzExchange(listek, z, na) {
    if (na === "CZK" && listek?.[z]) return listek[z].nakup;
    if (z === "CZK" && listek?.[na]) return 1 / listek[na].prodej;
    return null;
  }
  function stredExchange(listek, z, na) {
    const m = listek?.[na === "CZK" ? z : z === "CZK" ? na : ""];
    if (!m) return null;
    const s = (m.nakup + m.prodej) / 2;
    return na === "CZK" ? s : 1 / s;
  }

  // Kolik dostanu po poplatcích. czkZaNa = hodnota 1 jednotky NA v Kč (poplatky a limity jsou v Kč).
  function presExchange({ castka, kurz, z, na, czkZaNa }) {
    const hrube = castka * kurz, hodnota = hrube * czkZaNa, eur = z === "EUR" || na === "EUR";
    const [mez, sazba] = eur ? [EXCHANGE.sepaZdarmaOd, EXCHANGE.sepa] : [EXCHANGE.zahraniciZdarmaOd, EXCHANGE.zahranici];
    const poplatek = castka > 0 && hodnota < mez ? sazba : 0;
    return { kurz, hrube, poplatek: poplatek / czkZaNa, dostanu: Math.max(0, hrube - poplatek / czkZaNa), zdarmaOd: mez };
  }
  function presRevolut({ castka, kurz, tarif, vikend, czkZaNa }) {
    const t = REVOLUT[tarif] || REVOLUT.standard, hrube = castka * kurz, hodnota = hrube * czkZaNa;
    const nadLimit = (Math.max(0, hodnota - t.limit) * t.nadLimit) / 100, zaVikend = vikend ? (hodnota * t.vikend) / 100 : 0;
    const poplatek = (nadLimit + zaVikend) / czkZaNa;
    return { kurz, hrube, poplatek, dostanu: hrube - poplatek, tarif: t, nadLimit: nadLimit > 0, vikend: zaVikend > 0 };
  }

  // ---------- hlídání ----------
  // typ "kurz": 1 Z je aspoň hodnota NA; typ "percentil": lepší než hodnota % dnů za poslední rok.
  // Stejné pravidlo počítá databáze ve funkci kur_vyhodnot().
  function hlidaniSplneno(h, r) {
    if (!r.length) return null;
    if (h.typ === "kurz") return r[r.length - 1].k >= Number(h.hodnota);
    const p = percentil(r, r.length - 1);
    return p == null ? null : p >= Number(h.hodnota);
  }

  // Kdy nejdřív přijde odložený e-mail: podmínka se splnila znovu do 7 dnů od posledního upozornění.
  // Stejných 7 dní má databáze ve funkci kur_vyhodnot(). Když se nic neodkládá, vrátí null.
  function odlozenyEmail(h) {
    if (!h.aktivni || !h.splneno_od || !h.upozorneno) return null;
    const naposledy = vPraze(new Date(h.upozorneno)).den;
    return naposledy < h.splneno_od ? posunDny(naposledy, 7) : null;
  }

  return {
    MENY, ROK, PRAH_DOBRY, PRAH_SLABY, EXCHANGE, REVOLUT,
    naText, posunDny, jeVikend, vPraze, ocekavanyDen, cislo, mista,
    rada, odData, percentil, hodnoceni, verdikt, poMesicich, zkouska,
    kurzExchange, stredExchange, presExchange, presRevolut, hlidaniSplneno, odlozenyEmail,
  };
});
