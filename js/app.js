// Směnné kurzy – obrazovky a ovládání. Výpočty jsou ve vypocty.js, data v uloziste.js, kreslení v graf.js.
(function () {
  "use strict";
  const V = window.Vypocty, G = window.Graf;
  const DEMO = new URLSearchParams(location.search).has("demo");
  const OBRAZOVKY = { prehled: "Dnes", cekani: "Čekat?", hlidani: "Hlídání" };
  const OBDOBI = { "3m": ["3 měsíce", 91], "1r": ["1 rok", 365], "3r": ["3 roky", 1095], vse: ["Od 2020", 99999] };
  const ZNAK = { CZK: "Kč", EUR: "€", USD: "$", GBP: "£", PHP: "₱" };
  const NAZEV = { CZK: "koruna", EUR: "euro", USD: "dolar", GBP: "libra", PHP: "filipínské peso" };
  const VERDIKT = { dobry: "Dobrý kurz", prumerny: "Průměrný kurz", slaby: "Slabý kurz", neznamy: "Málo dat" };
  const MESICE = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];

  const $ = (s, k = document) => k.querySelector(s), $$ = (s, k = document) => [...k.querySelectorAll(s)];
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const c = (n, m) => n.toLocaleString("cs-CZ", { minimumFractionDigits: m, maximumFractionDigits: m });
  const kurz = (k) => c(k, V.mista(k));
  const penize = (n, mena) => { const mist = mena === "CZK" ? 0 : Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2; return c(+n.toFixed(mist) || 0, mist) + "\u00a0" + ZNAK[mena]; };
  const rozdil = (n, mena) => (n < 0 ? "−" : "+") + penize(Math.abs(n), mena);
  const procenta = (n, m = 2) => (n < -0.5 * 10 ** -m ? "−" : n > 0.5 * 10 ** -m ? "+" : "") + c(Math.abs(n), m) + "\u00a0%";
  const den = (d) => { const [r, m, x] = d.split("-").map(Number); return `${x}.\u00a0${m}.\u00a0${r}`; };
  const okamzik = (t) => new Date(t).toLocaleString("cs-CZ", { day: "numeric", month: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Europe/Prague" });

  let ulozeni, jmeno = "", aktualizuji = false, uklid = [];
  const D = { meny: {}, exchange: null, hlidani: [], stav: {}, tarif: "standard", email: false };
  const S = { obrazovka: "prehled", z: "EUR", na: "CZK", obdobi: "1r", castka: "1000", smer: "mam", revolut: "", maxDni: 90, typ: "kurz" };
  let rada = [], H = null, potize = {};

  // ---------- adresa: #prehled/EUR-CZK/1r ----------
  function zAdresy() {
    const [o, par, ob] = location.hash.slice(1).split("/"), [z, na] = (par || "").split("-");
    S.obrazovka = OBRAZOVKY[o] ? o : "prehled";
    // co v adrese chybí nebo nedává smysl, má výchozí hodnotu (jinak by tlačítko Zpět nechalo starý pár)
    const [novaZ, novaNa] = V.MENY.includes(z) && V.MENY.includes(na) && z !== na ? [z, na] : ["EUR", "CZK"];
    if (novaZ !== S.z || novaNa !== S.na) S.revolut = "";
    S.z = novaZ; S.na = novaNa;
    if (S.obrazovka === "prehled") S.obdobi = OBDOBI[ob] ? ob : "1r";
  }
  const adresa = (o = S.obrazovka, z = S.z, na = S.na, ob = S.obdobi) => `#${o}/${z}-${na}` + (o === "prehled" ? "/" + ob : "");
  const jdi = (h) => { if (location.hash === h) prekresli(); else location.hash = h; };

  // ---------- chyby ----------
  function textChyby(e) {
    if (e?.duvod === "prihlaseni") return "Přihlášení vypršelo. Vrať se na Rozcestník a přihlas se znovu.";
    if (e?.duvod === "spojeni" || e?.name === "TypeError") return "Databáze neodpovídá. Zkontroluj připojení a zkus to znovu.";
    if (e?.duvod === "pristup") return "Na tohle tvůj účet nemá oprávnění.";
    return "Něco se nepovedlo: " + (e?.message || e);
  }
  let casovac;
  function zprava(text, zle) {
    const p = $("#zprava"); p.textContent = text; p.className = zle ? "zle" : ""; p.hidden = false;
    clearTimeout(casovac); casovac = setTimeout(() => { p.hidden = true; }, zle ? 7000 : 3000);
  }
  async function zkus(prace, hotovo) {
    try { await prace(); if (hotovo) zprava(hotovo); return true; } catch (e) { console.error(e); zprava(textChyby(e), true); return false; }
  }

  // ---------- data ----------
  async function nactiPar() {
    const chybi = [S.z, S.na].filter((m) => m !== "CZK" && !D.meny[m]);
    const nove = await Promise.all(chybi.map((m) => ulozeni.nactiMenu(m))); chybi.forEach((m, i) => { D.meny[m] = nove[i]; });
  }
  async function nactiOstatni() { Object.assign(D, await ulozeni.nactiOstatni()); }

  // Na pozadí doplní čerstvé kurzy. Chyba zdroje nesmí zmizet: ukáže se v pruhu nad obsahem.
  async function aktualizuj() {
    if (DEMO || aktualizuji) return;
    const eur = D.meny.EUR || (await ulozeni.nactiMenu("EUR")), prace = [];
    if (!eur.length || eur[eur.length - 1].d < V.ocekavanyDen(new Date())) prace.push("cnb");
    if (!D.exchange || Date.now() - Date.parse(D.exchange.nacteno) > 15 * 60000) prace.push("exchange");
    if (!prace.length) return;
    aktualizuji = true; kresliPruh();
    await Promise.all(prace.map(async (z) => { try { potize[z] = await ulozeni.aktualizuj(z); } catch (e) { console.error(e); potize[z] = textChyby(e); } }));
    try {
      if (prace.includes("cnb")) { const m = Object.keys(D.meny), nove = await Promise.all(m.map((x) => ulozeni.nactiMenu(x))); m.forEach((x, i) => { D.meny[x] = nove[i]; }); }
      if (prace.includes("exchange")) D.exchange = await ulozeni.nactiExchange();
      await nactiOstatni();
    } catch (e) { console.error(e); potize.nacteni = textChyby(e); }
    aktualizuji = false; prekresli();
  }

  // ---------- horní panel ----------
  function kresliPanel() {
    const v = V.verdikt(H?.percentil), velky = S.obrazovka === "prehled", p3 = H && V.percentil(rada, rada.length - 1, 1095);
    const volby = (vybrana, jina) => V.MENY.map((m) => `<option value="${m}" ${m === vybrana ? "selected" : ""}>${m}${m === jina ? " (prohodit)" : ""}</option>`).join("");
    const panel = $("#panel"); panel.className = `panel ${v} ${velky ? "velky" : "maly"}`;
    panel.innerHTML = `<div class="sirka">
      <div class="horni"><a class="domu" href="/rozcestnik/">← Rozcestník</a>
        ${DEMO ? '<span class="kdo">Ukázka se smyšlenými kurzy</span>' : `<span class="kdo">${esc(jmeno)} <button type="button" class="odhlasit">Odhlásit</button></span>`}</div>
      <nav aria-label="Obrazovky">${Object.entries(OBRAZOVKY).map(([k, n]) => `<a href="${adresa(k)}" ${k === S.obrazovka ? 'aria-current="page"' : ""}>${n}${k === "hlidani" && D.hlidani.some((h) => h.aktivni && h.splneno_od) ? '<i class="tecka" title="Některé hlídání je splněné"></i>' : ""}</a>`).join("")}</nav>
      <div class="par"><h1 class="skryty">Směnné kurzy</h1>
        <label><span class="skryty">Mám měnu</span><select id="z">${volby(S.z, S.na)}</select></label>
        <button type="button" id="prohod" aria-label="Prohodit měny">⇄</button>
        <label><span class="skryty">Chci měnu</span><select id="na">${volby(S.na, S.z)}</select></label>
      </div>
      ${H ? `<div class="hlavni"><div class="cislo"><span class="za">1 ${esc(S.z)} =</span> <strong>${kurz(H.kurz)}</strong> <span class="mena">${ZNAK[S.na]}</span></div>
        <div class="soud"><h2>${VERDIKT[v]}</h2>
        <p>${H.percentil == null ? "Pro hodnocení zatím není dost dat." : `Lepší než <b>${c(Math.floor(H.percentil), 0)}\u00a0% dnů</b> za poslední rok${velky && p3 != null ? ` a ${c(Math.floor(p3), 0)}\u00a0% dnů za tři roky` : ""}.`} ${velky ? `<span class="zdroj">Kurz ČNB z ${den(H.den)}</span>` : ""}</p></div></div>
        ${velky ? '<div id="stupnice"></div>' : ""}` : '<p class="hlavni">Pro tenhle pár zatím nejsou kurzy.</p>'}
    </div>`;
    if (H && velky) uklid.push(G.stupnice($("#stupnice"), H, kurz, den));
    $("#z").onchange = (e) => (e.target.value === S.na ? jdi(adresa(S.obrazovka, S.na, S.z)) : jdi(adresa(S.obrazovka, e.target.value, S.na)));
    $("#na").onchange = (e) => (e.target.value === S.z ? jdi(adresa(S.obrazovka, S.na, S.z)) : jdi(adresa(S.obrazovka, S.z, e.target.value)));
    $("#prohod").onclick = () => jdi(adresa(S.obrazovka, S.na, S.z));
    const o = $(".odhlasit"); if (o) o.onclick = () => window.RodinaAuth.odhlasit();
  }

  function kresliPruh() {
    const p = $("#pruh"); if (!p) return;
    const radky = [];
    const kolik = H ? (Date.parse(V.ocekavanyDen(new Date())) - Date.parse(H.den)) / 864e5 : 0;
    if (potize.cnb) radky.push(`Kurz ČNB se nepodařilo aktualizovat, ukazuji poslední uložený. (${esc(potize.cnb)})`);
    else if (!aktualizuji && !DEMO && kolik > 5) radky.push(`Poslední kurz ČNB je z ${den(H.den)}, novější se zatím nenačetl.`);
    if (potize.exchange) radky.push(`Kurz Exchange se nepodařilo načíst. (${esc(potize.exchange)})`);
    if (potize.nacteni) radky.push(esc(potize.nacteni));
    p.innerHTML = aktualizuji ? "Načítám čerstvé kurzy…" : radky.join("<br>"); p.className = aktualizuji ? "pruh" : "pruh pozor"; p.hidden = !p.innerHTML;
  }

  // ---------- Dnes: kde směnit ----------
  // Pro „potřebuji X“ se hledá, kolik měny Z je potřeba dát, aby po poplatcích zbylo X
  function kolikDat(f, cil) {
    let a = 0, b = 1; while (f(b).dostanu < cil && b < 1e12) b *= 2;
    for (let i = 0; i < 60; i++) { const s = (a + b) / 2; if (f(s).dostanu < cil) a = s; else b = s; }
    return b;
  }
  function nabidky() {
    const czkZaNa = S.na === "CZK" ? 1 : V.rada(D.meny, S.na, "CZK").at(-1)?.k || 1, vikend = V.jeVikend(V.vPraze(new Date()).den);
    const cerstvy = D.exchange && Date.now() - Date.parse(D.exchange.nacteno) < 4 * 864e5 ? D.exchange.listek : null;
    const kEx = V.kurzExchange(cerstvy, S.z, S.na), trh = V.stredExchange(cerstvy, S.z, S.na) ?? H.kurz, opsany = V.cislo(S.revolut), kRe = opsany || trh;
    return {
      kEx, kRe, trh, opsany: !!opsany, vikend,
      exchange: kEx && ((castka) => V.presExchange({ castka, kurz: kEx, z: S.z, na: S.na, czkZaNa })),
      revolut: (castka) => V.presRevolut({ castka, kurz: kRe, tarif: D.tarif, vikend, czkZaNa }),
    };
  }
  // Od jaké částky vychází Exchange trvale líp než Revolut
  function zlom(n) {
    if (!n.exchange) return null;
    const kroky = Array.from({ length: 200 }, (_, i) => ((i + 1) * 5000) / (S.na === "CZK" ? H.kurz : V.rada(D.meny, S.z, "CZK").at(-1)?.k || 1));
    const lepsi = kroky.map((x) => n.exchange(x).dostanu > n.revolut(x).dostanu), i = lepsi.lastIndexOf(false);
    if (i === -1) return "Exchange vychází líp u každé částky.";
    if (i === lepsi.length - 1) return "Revolut vychází líp u každé běžné částky.";
    const x = kroky[i + 1], rad = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 1);
    return `Zhruba od ${penize(Math.round(x / rad) * rad, S.z)} vychází líp Exchange, pod tím Revolut.`;
  }

  function kresliVysledek() {
    const misto = $("#vysledek"), castka = V.cislo(S.castka); if (!misto) return;
    if (!castka) { misto.innerHTML = '<p class="tlum">Zadej částku, třeba 1000.</p>'; $("#poucka").innerHTML = ""; return; }
    const n = nabidky(), chci = S.smer === "chci", par = `${S.z}/${S.na}`;
    const spocti = (f) => { if (!f) return null; const x = chci ? kolikDat(f, castka) : castka, r = f(x); return { ...r, dam: x, hlavni: chci ? x : r.dostanu }; };
    const ex = spocti(n.exchange), re = spocti(n.revolut), mena = chci ? S.z : S.na, o = ex && re ? (chci ? re.hlavni - ex.hlavni : ex.hlavni - re.hlavni) : 0;
    const vyrazny = Math.abs(o) >= (mena === "CZK" ? 1 : 0.01);
    const poplatek = (r) => (r.poplatek >= 0.005 ? `poplatek ${penize(r.poplatek, S.na)}` : "bez poplatku");
    $("#v-exchange").innerHTML = ex ? `<b>${penize(ex.hlavni, mena)}</b><span>kurz ${kurz(n.kEx)}, ${poplatek(ex)}</span>` : `<b class="neni">není</b><span>${D.exchange ? `Exchange pár ${par} v lístku nemá` : "lístek se nenačetl"}</span>`;
    $("#v-revolut").innerHTML = `<b>${n.opsany ? "" : "≈\u00a0"}${penize(re.hlavni, mena)}</b><span>kurz ${kurz(n.kRe)}, ${poplatek(re)}</span>`;
    $("#r-exchange").classList.toggle("nej", vyrazny && o > 0); $("#r-revolut").classList.toggle("nej", vyrazny && o < 0);
    const zakladna = chci ? ex?.dam || re.dam : castka, zisk = (k) => zakladna * (H.kurz - k);
    misto.innerHTML = !ex ? "" : vyrazny ? `<p class="souhrn"><b>${o > 0 ? "Exchange" : "Revolut"} vychází líp o ${penize(Math.abs(o), mena)}.</b> ${zlom(n) || ""}</p>` : '<p class="souhrn"><b>Obě cesty vychází stejně.</b></p>';
    $("#poucka").innerHTML = `<div><span>proti ročnímu průměru</span><b>${rozdil(zisk(H.prumer), S.na)}</b></div><div><span>do nejlepšího dne v roce</span><b>${H.max.k - H.kurz < 1e-9 ? "je to dnes" : "chybí " + penize(-zisk(H.max.k), S.na)}</b></div><div><span>proti nejhoršímu dni</span><b>${rozdil(zisk(H.min.k), S.na)}</b></div>`;
  }

  const prumerZ = (r) => r.reduce((s, x) => s + x.k, 0) / r.length;
  const hlidaneHodnoty = () => D.hlidani.filter((h) => h.aktivni && h.typ === "kurz" && h.z === S.z && h.na === S.na).map((h) => Number(h.hodnota));

  function prehled() {
    if (!H) return '<p class="nacitam">Pro tenhle pár zatím nejsou kurzy.</p>';
    const ob = V.odData(rada, V.posunDny(H.den, -OBDOBI[S.obdobi][1])), mes = V.poMesicich(ob);
    let min = ob[0], max = ob[0]; for (const x of ob) { if (x.k < min.k) min = x; if (x.k > max.k) max = x; }
    const zmena = 100 * (H.kurz / ob[0].k - 1), okraj = (max.k - min.k) * 0.1, videt = hlidaneHodnoty().filter((k) => k >= min.k - okraj && k <= max.k + okraj);
    return `<div class="sloupce">
    <section class="karta" aria-labelledby="n-kde"><h2 id="n-kde">Kde směnit</h2>
      <div class="zadani"><div class="prepinac" role="group" aria-label="Co zadávám">
          <button type="button" data-smer="mam" aria-pressed="${S.smer === "mam"}">Mám</button><button type="button" data-smer="chci" aria-pressed="${S.smer === "chci"}">Potřebuji</button></div>
        <label class="castka"><span class="skryty">Částka</span><input id="castka" inputmode="decimal" autocomplete="off" value="${esc(S.castka)}"><span id="castka-mena">${S.smer === "mam" ? S.z : S.na}</span></label></div>
      <p class="tlum" id="co-ukazuji">${S.smer === "mam" ? `Kolik ${S.na} dostaneš po poplatcích:` : `Kolik ${S.z} na to budeš muset dát:`}</p>
      <div class="nabidka" id="r-exchange"><h3>Exchange</h3><div class="castky" id="v-exchange"></div><p>${D.exchange ? `lístek ${esc((D.exchange.cas || "").slice(0, 5))}, načteno ${okamzik(D.exchange.nacteno)}` : "bezhotovostní směna"}</p></div>
      <div class="nabidka" id="r-revolut"><h3>Revolut</h3><div class="castky" id="v-revolut"></div><label class="tarif">odhad pro tarif <select id="tarif">${["standard", "plus", "premium"].map((t) => `<option value="${t}" ${t === D.tarif ? "selected" : ""}>${V.REVOLUT[t].nazev}</option>`).join("")}</select></label></div>
      <div id="vysledek" aria-live="polite"></div>
      <details ${S.revolut ? "open" : ""}><summary>Zpřesnit kurzem z aplikace Revolut</summary>
        <label class="castka mala"><span>1 ${S.z} =</span><input id="revolut" inputmode="decimal" autocomplete="off" placeholder="${kurz(nabidky().trh)}" value="${esc(S.revolut)}"><span>${S.na}</span></label>
        <p class="tlum">Revolut svůj kurz veřejně neposkytuje. Bez opsání počítám se středem trhu${nabidky().vikend ? ", víkendovou přirážkou" : ""} a s ceníkem (${V.REVOLUT.platnost}), měsíční limit beru jako nevyčerpaný.</p></details>
      <p class="tlum drobne">Kurz Exchange je orientační. Závazný řeknou jen po telefonu <a href="tel:+420800225599">800 22 55 99</a>, v pracovní dny 9–17. Poplatky podle <a href="https://www.exchange.cz/doc/sazebnik" target="_blank" rel="noopener">sazebníku</a> od ${V.EXCHANGE.platnost}</p>
    </section>
    <section class="karta" aria-labelledby="n-graf"><div class="nadpis"><h2 id="n-graf">Vývoj kurzu</h2>
        <div class="prepinac" role="group" aria-label="Období">${Object.entries(OBDOBI).map(([k, [n]]) => `<a href="${adresa("prehled", S.z, S.na, k)}" ${k === S.obdobi ? 'aria-current="true"' : ""}>${n}</a>`).join("")}</div></div>
      <p class="legenda"><span class="l-prumer">průměr za období ${kurz(prumerZ(ob))}</span>${videt.length ? `<span class="l-hlidana">hlídáš ${videt.map(kurz).join(" a ")}</span>` : ""}</p>
      <div id="graf" class="graf"></div>
      <dl class="fakta"><div><dt>Nejlepší</dt><dd>${kurz(max.k)}<small>${den(max.d)}</small></dd></div><div><dt>Nejhorší</dt><dd>${kurz(min.k)}<small>${den(min.d)}</small></dd></div><div><dt>Změna za období</dt><dd>${procenta(zmena, 1)}<small>od ${den(ob[0].d)}</small></dd></div></dl>
      <h3>Co dnes dělá načasování</h3><div id="poucka" class="poucka"></div>
      <details><summary>Kurzy po měsících</summary><div class="tabulka"><table><thead><tr><th>Měsíc</th><th>Průměr</th><th>Nejhorší</th><th>Nejlepší</th></tr></thead><tbody>${mes.map((m) => `<tr><td>${MESICE[+m.mesic.slice(5) - 1]} ${m.mesic.slice(0, 4)}</td><td>${kurz(m.prumer)}</td><td>${kurz(m.min)}</td><td>${kurz(m.max)}</td></tr>`).join("")}</tbody></table></div></details>
    </section></div>`;
  }
  function ozivPrehled() {
    if (!H) return;
    const ob = V.odData(rada, V.posunDny(H.den, -OBDOBI[S.obdobi][1])), prumer = prumerZ(ob);
    uklid.push(G.cara($("#graf"), { rada: ob, prumer, cislo: kurz, den, jednotka: ZNAK[S.na],
      hranice: hlidaneHodnoty() }));
    kresliVysledek();
    $("#castka").oninput = (e) => { S.castka = e.target.value; kresliVysledek(); };
    $("#castka").onfocus = (e) => e.target.select();
    $("#revolut").oninput = (e) => { S.revolut = e.target.value; kresliVysledek(); };
    $$("[data-smer]").forEach((b) => { b.onclick = () => {
      if (S.smer === b.dataset.smer) return; const x = V.cislo(S.castka); S.smer = b.dataset.smer;
      if (x) S.castka = String(Math.round(S.smer === "chci" ? x * H.kurz : x / H.kurz)); prekresli(); $(`[data-smer=${S.smer}]`).focus(); }; });
    $("#tarif").onchange = (e) => { const t = e.target.value; D.tarif = t; kresliVysledek(); zkus(() => ulozeni.ulozTarif(t)); };
  }

  // ---------- Čekat? ----------
  function cekani() {
    const z = V.zkouska(rada, { maxDni: S.maxDni });
    if (!z) return '<p class="nacitam">Na zkoušku čekání je tu zatím moc krátká historie.</p>';
    const castka = (S.smer === "mam" ? V.cislo(S.castka) : (V.cislo(S.castka) || 0) / H.kurz) || 1000, vKc = (p) => rozdil((castka * H.kurz * p) / 100, S.na);
    const radky = [["Trefit nejlepší den", z.idealni, "to předem nikdo neví"], ["Směnit natřikrát", z.natrikrat, `hned, za ${Math.round(S.maxDni / 3)} a za ${Math.round((2 * S.maxDni) / 3)} dní`],
      ["Čekat na dobrý kurz", z.pravidlo, `až bude lepší než ${V.PRAH_DOBRY} % dnů za rok`], ["Trefit nejhorší den", z.nejhorsi, "když se čekání nepovede"], ["Směnit hned, ale s přirážkou 1 %", -1, "pro srovnání: horší směnárna"]];
    const nej = Math.max(...radky.map((r) => Math.abs(r[1])));
    const zaver = z.pravidlo > 0.1 ? "Čekání na dobrý kurz v průměru trochu pomohlo." : z.pravidlo < -0.1 ? "Čekání na dobrý kurz se v průměru nevyplatilo." : "Čekání na dobrý kurz v průměru nepomohlo ani neuškodilo.";
    return `<div class="sloupce cekat">
    <section class="karta"><h2>${zaver}</h2>
      <p>Z ${z.pocet} měsíců od ${den(z.od)} vyšlo čekání líp než směna hned <b>${z.pravidloLepsi}×</b> a hůř <b>${z.pravidloHorsi}×</b>. Jednou to vyneslo až ${procenta(z.pravidloMax, 1)}, jindy stálo ${procenta(z.pravidloMin, 1)}.</p>
      <div class="nadpis"><h3>Průměr proti směně hned</h3><div class="prepinac" role="group" aria-label="Jak dlouho nejvýš čekat">${[30, 90, 180].map((d) => `<button type="button" data-dni="${d}" aria-pressed="${d === S.maxDni}">${d} dní</button>`).join("")}</div></div>
      <ul class="pruhy">${radky.map(([n, p, pozn]) => `<li><div class="pr-text"><span>${n}<small>${pozn}</small></span><b>${procenta(p)}<small>${vKc(p)}</small></b></div><div class="osa-pruhu"><i class="${p < 0 ? "minus" : "plus"}" style="${p < 0 ? "right" : "left"}:50%;width:${Math.max(0.6, (48 * Math.abs(p)) / nej)}%"></i></div></li>`).join("")}</ul>
      <p class="tlum drobne">Částky platí pro ${penize(castka, S.z)}. Zkouška na kurzech ČNB: každý měsíc přijdou peníze k desátému dni a pravidlo vidí jen to, co bylo v ten den známé. Minulost nic nezaručuje.</p></section>
    <section class="karta"><h2>Co si z toho vzít</h2><ol class="rady">
      <li><b>Peníze, které brzy potřebuješ, směň, až je potřebuješ.</b> Na čekání se nedá spolehnout.</li>
      <li><b>Když nespěcháš, rozděl směnu na víc částí.</b> Průměrný výsledek je podobný, ale netrefíš celou částkou ten nejhorší den.</li>
      <li><b>Vždycky porovnej, kde směnit.</b> Dokonalé načasování by v průměru přineslo ${procenta(z.idealni, 1)}, ale předem ho netrefí nikdo. Přirážku a poplatky ovlivníš hned.</li>
      <li><b>Hlídání nastav jako příjemné překvapení.</b> Upozorní na dobrý kurz, ale neslibuje, že lepší nepřijde.</li></ol>
      <a class="tlacitko" href="${adresa("prehled")}">Porovnat Exchange a Revolut</a></section></div>`;
  }
  const ozivCekani = () => $$("[data-dni]").forEach((b) => { b.onclick = () => { S.maxDni = +b.dataset.dni; prekresli(); $(`[data-dni="${S.maxDni}"]`).focus(); }; });

  // ---------- Hlídání ----------
  const popisHlidani = (h) => (h.typ === "kurz" ? `aspoň ${kurz(Number(h.hodnota))}\u00a0${ZNAK[h.na]}` : `lepší než ${c(Number(h.hodnota), 0)}\u00a0% dnů za rok`);
  function stavHlidani(h) {
    if (!h.aktivni) return ["vypnuto", "Vypnuto"];
    const r = V.rada(D.meny, h.z, h.na), ted = r.length ? V.hlidaniSplneno(h, r) : h.splneno_od ? true : null;
    if (ted) return ["splneno", "Splněno" + (h.splneno_od ? " od " + den(h.splneno_od) : "")];
    if (ted == null) return ["ceka", "Čeká"];
    return ["ceka", h.typ === "kurz" ? `Čeká, chybí ${c(Number(h.hodnota) - r.at(-1).k, V.mista(Number(h.hodnota)))}` : `Čeká, dnes ${c(Math.floor(V.percentil(r, r.length - 1)), 0)}\u00a0%`];
  }
  function hlidani() {
    const st = D.stav.hlidani || {}, navrh = H ? kurz(H.kurz < H.max.k ? H.max.k : H.kurz * 1.005) : "";
    return `<div class="sloupce">
    <section class="karta"><h2>Hlídané kurzy</h2>
      ${D.hlidani.length ? `<ul class="seznam">${D.hlidani.map((h) => { const [t, s] = stavHlidani(h); return `<li class="${t}"><div><b>${esc(h.z)} → ${esc(h.na)}: ${popisHlidani(h)}</b>
        <span class="stitek">${s}</span>${h.chyba_emailu ? `<span class="zle-text">E-mail se nepodařilo poslat: ${esc(h.chyba_emailu)}</span>` : h.upozorneno ? `<span class="tlum">e-mail poslán ${okamzik(h.upozorneno)}${V.odlozenyEmail(h) ? `, další nejdřív ${den(V.odlozenyEmail(h))}` : ""}</span>` : ""}<span class="tlum">${esc(h.zadal || "")}</span></div>
        <div class="akce"><button type="button" data-vypni="${esc(h.id)}">${h.aktivni ? "Vypnout" : "Zapnout"}</button><button type="button" data-smaz="${esc(h.id)}">Smazat</button></div></li>`; }).join("")}</ul>` : '<p class="tlum">Zatím nic nehlídáš. Přidej první hlídání ve formuláři.</p>'}
      <p class="tlum drobne">${st.uspech ? `Naposledy zkontrolováno ${okamzik(st.uspech)}.` : "Pravidelná kontrola zatím neproběhla."} Kontroluje se v pracovní dny odpoledne, po vyhlášení kurzu ČNB.${st.chyba ? ` <span class="zle-text">Poslední kontrola skončila chybou: ${esc(st.chyba)}</span>` : ""}</p>
      ${D.email ? "" : '<p class="pruh pozor">E-maily zatím nejsou zapojené. Splněné hlídání uvidíš tady a jako tečku v menu.</p>'}
    </section>
    <section class="karta"><h2>Přidat hlídání ${S.z} → ${S.na}</h2>
      <form id="nove"><div class="prepinac" role="group" aria-label="Co hlídat"><button type="button" data-typ="kurz" aria-pressed="${S.typ === "kurz"}">Konkrétní kurz</button><button type="button" data-typ="percentil" aria-pressed="${S.typ === "percentil"}">Výjimečně dobrý kurz</button></div>
        ${S.typ === "kurz" ? `<label class="castka mala"><span>1 ${S.z} je aspoň</span><input id="hodnota" inputmode="decimal" autocomplete="off" required value="${navrh}"><span>${S.na}</span></label>`
          : `<label class="castka mala"><span>lepší než</span><select id="hodnota">${[75, 80, 90, 95].map((p) => `<option ${p === 90 ? "selected" : ""}>${p}</option>`).join("")}</select><span>% dnů za poslední rok</span></label>`}
        <p class="tlum" id="napoveda" aria-live="polite"></p><button class="tlacitko" type="submit">Hlídat</button></form>
      <h3>Hlídání přímo u Exchange</h3><p>Exchange umí sám poslat upozornění, jakmile jeho nákupní kurz překročí tvou hodnotu. <a href="https://www.exchange.cz/devizy-a-zahranicni-platby#hlidani-kurzu" target="_blank" rel="noopener">Nastavit na exchange.cz</a></p>
    </section></div>`;
  }
  function ozivHlidani() {
    const napoveda = () => {
      const x = V.cislo($("#hodnota").value), p = $("#napoveda"); if (!H || !x) { p.textContent = ""; return; }
      const okno = H.okno.length, h = { typ: S.typ, hodnota: x }, kolik = S.typ === "kurz" ? H.okno.filter((r) => r.k >= x).length : rada.reduce((s, r, i) => s + (i >= rada.length - okno && V.percentil(rada, i) >= x ? 1 : 0), 0);
      p.textContent = `Za poslední rok by to platilo v ${kolik} z ${okno} obchodních dnů.` + (V.hlidaniSplneno(h, rada) ? " Platí to i dnes." : "");
    };
    if ($("#hodnota")) { $("#hodnota").oninput = napoveda; napoveda(); }
    $$("[data-typ]").forEach((b) => { b.onclick = () => { S.typ = b.dataset.typ; prekresli(); $(`[data-typ=${S.typ}]`).focus(); }; });
    const znovu = async () => { await nactiOstatni(); prekresli(); };
    $("#nove").onsubmit = async (e) => {
      e.preventDefault(); const hodnota = V.cislo($("#hodnota").value); if (!hodnota) { zprava("Zadej kurz jako číslo, třeba 24,60.", true); return; }
      const b = $("#nove [type=submit]"); b.disabled = true; await zkus(async () => { await ulozeni.pridejHlidani({ z: S.z, na: S.na, typ: S.typ, hodnota }); await znovu(); }, "Hlídání přidáno"); b.disabled = false;
    };
    $$("[data-vypni]").forEach((b) => { b.onclick = () => zkus(async () => { await ulozeni.upravHlidani(b.dataset.vypni, { aktivni: !D.hlidani.find((h) => h.id === b.dataset.vypni).aktivni }); await znovu(); }); });
    $$("[data-smaz]").forEach((b) => { b.onclick = () => {
      if (!b.dataset.jiste) { b.dataset.jiste = 1; b.textContent = "Opravdu smazat?"; setTimeout(() => { delete b.dataset.jiste; b.textContent = "Smazat"; }, 4000); return; }
      zkus(async () => { await ulozeni.smazHlidani(b.dataset.smaz); await znovu(); }, "Hlídání smazáno"); }; });
  }

  // ---------- vykreslení ----------
  const KRESLI = { prehled: [prehled, ozivPrehled], cekani: [cekani, ozivCekani], hlidani: [hlidani, ozivHlidani] };
  function prekresli() {
    uklid.forEach((f) => f()); uklid = [];
    rada = V.rada(D.meny, S.z, S.na); H = V.hodnoceni(rada);
    kresliPanel(); const [telo, oziv] = KRESLI[S.obrazovka];
    $("#obsah").innerHTML = `<p id="pruh" class="pruh" hidden></p>` + telo(); kresliPruh(); oziv();
    document.title = (H ? `${kurz(H.kurz)} ${S.z}/${S.na} – ` : "") + "Směnné kurzy";
  }
  async function zmenaAdresy() {
    zAdresy();
    try { await nactiPar(); prekresli(); } catch (e) { console.error(e); zprava(textChyby(e), true); }
  }

  async function start() {
    zAdresy();
    if (DEMO) { const d = window.DemoData(); ulozeni = window.Uloziste.pamet(d); jmeno = d.ja; }
    else {
      if (!window.RodinaAuth) { $("#obsah").innerHTML = '<p class="nacitam">Nenačetlo se společné přihlášení z Rozcestníku. Zkus stránku obnovit, nebo otevři <a href="?demo">ukázku</a>.</p>'; return; }
      const s = await window.RodinaAuth.vyzadujPrihlaseni(); if (!s) return;
      ulozeni = window.Uloziste.databaze(window.RodinaAuth.client); jmeno = s.jmeno || "";
    }
    try { [, D.exchange] = await Promise.all([nactiPar(), ulozeni.nactiExchange(), nactiOstatni()]); }
    catch (e) {
      console.error(e); $("#obsah").innerHTML = `<div class="karta chyba"><h2>Kurzy se nenačetly</h2><p>${esc(textChyby(e))}</p><button type="button" class="tlacitko">Zkusit znovu</button></div>`; $("#obsah button").onclick = () => location.reload(); return;
    }
    prekresli(); window.addEventListener("hashchange", zmenaAdresy);
    aktualizuj(); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") aktualizuj(); });
  }
  start();
})();
