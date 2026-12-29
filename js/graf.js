// Kreslení: čárový graf kurzu a stupnice „kde je dnešní kurz za poslední rok“. Bez knihoven, čisté SVG.
window.Graf = (function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", V = window.Vypocty;
  function prvek(jmeno, atr, text) {
    const e = document.createElementNS(NS, jmeno);
    for (const [k, v] of Object.entries(atr || {})) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  }
  const MES = ["led", "úno", "bře", "dub", "kvě", "čvn", "čvc", "srp", "zář", "říj", "lis", "pro"];

  // Hezké kroky osy: 1, 2 nebo 5 krát mocnina deseti
  function dilky(min, max, pocet) {
    const hruby = (max - min) / pocet, m = 10 ** Math.floor(Math.log10(hruby)), krok = [1, 2, 5, 10].find((x) => x * m >= hruby) * m, v = [];
    for (let i = Math.ceil(min / krok - 1e-9); i * krok <= max + 1e-9; i++) v.push(i * krok);
    return { v, mist: Math.max(0, -Math.floor(Math.log10(krok) + 1e-9)) };
  }

  // n = { rada, prumer, hranice: [k], cislo(k), den(d), jednotka }; popisky vodorovných čar jsou v legendě nad grafem
  function cara(misto, n) {
    const { rada, cislo, den } = n;
    function kresli() {
      const S = misto.clientWidth, H = S < 560 ? 230 : 300; if (!S) return;
      misto.replaceChildren();
      let min = Infinity, max = -Infinity; for (const x of rada) { min = Math.min(min, x.k); max = Math.max(max, x.k); }
      if (max - min < max * 1e-4) { min *= 0.999; max *= 1.001; }
      const okraj = (max - min) * 0.1; min -= okraj; max += okraj;
      const osa = dilky(min, max, 4), popis = (k) => k.toLocaleString("cs-CZ", { minimumFractionDigits: osa.mist, maximumFractionDigits: osa.mist });
      const vlevo = Math.max(...osa.v.map((k) => popis(k).length)) * 7.4 + 10, vpravo = 10, nahore = 10, dole = 24;
      const t = rada.map((x) => Date.parse(x.d)), t0 = t[0], t1 = t[t.length - 1];
      const X = (i) => vlevo + ((t[i] - t0) / (t1 - t0 || 1)) * (S - vlevo - vpravo), Y = (k) => nahore + ((max - k) / (max - min)) * (H - nahore - dole);
      const svg = prvek("svg", { width: S, height: H, viewBox: `0 0 ${S} ${H}`, tabindex: 0, role: "img", class: "graf-svg",
        "aria-label": `Vývoj kurzu od ${den(rada[0].d)} do ${den(rada[rada.length - 1].d)}. Šipkami vlevo a vpravo projdeš jednotlivé dny.` });
      for (const k of osa.v) {
        svg.append(prvek("line", { x1: vlevo, x2: S - vpravo, y1: Y(k), y2: Y(k), class: "mrizka" }), prvek("text", { x: vlevo - 8, y: Y(k) + 4, "text-anchor": "end", class: "osa" }, popis(k)));
      }
      // popisky času: podle délky období měsíce, nebo roky
      const dnu = (t1 - t0) / 864e5, mist = Math.floor((S - vlevo) / 62), krokM = [1, 2, 3, 6, 12].find((k) => dnu / 30.4 / k <= mist) || 12; let predchozi = "";
      rada.forEach((x, i) => {
        const [r, m] = x.d.split("-").map(Number), klic = x.d.slice(0, 7);
        if (klic === predchozi) return; const prvni = !predchozi; predchozi = klic;
        if (prvni || (m - 1) % krokM || X(i) > S - 30) return;
        svg.append(prvek("text", { x: X(i), y: H - 6, "text-anchor": "middle", class: "osa" }, krokM === 12 || (m === 1 && dnu > 200) ? r : MES[m - 1]));
      });
      const vodorovna = (k, trida) => { if (k >= min && k <= max) svg.append(prvek("line", { x1: vlevo, x2: S - vpravo, y1: Y(k), y2: Y(k), class: "hranice " + trida })); };
      vodorovna(n.prumer, "prumer"); for (const k of n.hranice || []) vodorovna(k, "hlidana");
      const cesta = rada.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(x.k).toFixed(1)).join("");
      svg.append(prvek("path", { d: `${cesta}L${X(rada.length - 1).toFixed(1)} ${H - dole}L${vlevo} ${H - dole}Z`, class: "plocha-grafu" }), prvek("path", { d: cesta, class: "cara" }));
      const posledni = rada.length - 1; svg.append(prvek("circle", { cx: X(posledni), cy: Y(rada[posledni].k), r: 4.5, class: "bod" }));

      // zaměřovač s popiskem
      const svisla = prvek("line", { y1: nahore, y2: H - dole, class: "zamerovac", visibility: "hidden" }), bod = prvek("circle", { r: 4.5, class: "bod", visibility: "hidden" }); svg.append(svisla, bod);
      const bublina = document.createElement("div"); bublina.className = "bublina"; bublina.hidden = true;
      const hodnota = document.createElement("strong"), kdy = document.createElement("span"); bublina.append(hodnota, kdy); let vybrany = posledni;
      const ukaz = (i) => { vybrany = i; const x = X(i), y = Y(rada[i].k);
        for (const [a, h] of [["x1", x], ["x2", x], ["visibility", "visible"]]) svisla.setAttribute(a, h); for (const [a, h] of [["cx", x], ["cy", y], ["visibility", "visible"]]) bod.setAttribute(a, h);
        hodnota.textContent = cislo(rada[i].k) + "\u00a0" + n.jednotka; kdy.textContent = den(rada[i].d); bublina.hidden = false;
        const s = bublina.offsetWidth; bublina.style.left = Math.min(Math.max(x - s / 2, 0), S - s) + "px"; bublina.style.top = (y > H / 2 ? nahore : H - dole - bublina.offsetHeight - 6) + "px"; };
      const schovej = () => { bublina.hidden = true; svisla.setAttribute("visibility", "hidden"); bod.setAttribute("visibility", "hidden"); };
      const najdi = (e) => { const x = e.clientX - svg.getBoundingClientRect().left, cil = t0 + ((x - vlevo) / (S - vlevo - vpravo)) * (t1 - t0); let a = 0, b = posledni; while (b - a > 1) { const s = (a + b) >> 1; if (t[s] < cil) a = s; else b = s; } ukaz(Math.abs(t[a] - cil) < Math.abs(t[b] - cil) ? a : b); };
      svg.addEventListener("pointermove", najdi); svg.addEventListener("pointerdown", najdi); svg.addEventListener("pointerleave", schovej); svg.addEventListener("blur", schovej);
      svg.addEventListener("keydown", (e) => { const o = { ArrowLeft: -1, ArrowRight: 1, PageUp: -20, PageDown: 20 }[e.key]; if (!o) return; e.preventDefault(); ukaz(Math.min(posledni, Math.max(0, vybrany + o))); });
      misto.append(svg, bublina);
    }
    return hlidejSirku(misto, kresli);
  }

  // Každý obchodní den posledního roku je jedna čárka; vpravo jsou lepší kurzy. Hustá místa = obvyklý kurz.
  function stupnice(misto, h, cislo, den) {
    function kresli() {
      const S = misto.clientWidth; if (!S) return; misto.replaceChildren();
      const V_ = 8, rozsah = h.max.k - h.min.k || 1, X = (k) => V_ + ((k - h.min.k) / rozsah) * (S - 2 * V_), x = X(h.kurz);
      const svg = prvek("svg", { width: S, height: 72, viewBox: `0 0 ${S} 72`, role: "img", "aria-label": `Dnešní kurz ${cislo(h.kurz)} na stupnici od nejhoršího ${cislo(h.min.k)} po nejlepší ${cislo(h.max.k)} za poslední rok` });
      svg.append(prvek("rect", { x: 0, y: 26, width: S, height: 36, rx: 6, class: "st-pas" }));
      for (const d of h.okno) svg.append(prvek("line", { x1: X(d.k), x2: X(d.k), y1: 31, y2: 57, class: "st-den" }));
      svg.append(prvek("line", { x1: X(h.prumer), x2: X(h.prumer), y1: 26, y2: 62, class: "st-prumer" }));
      svg.append(prvek("rect", { x: Math.min(Math.max(x - 2.5, 0), S - 5), y: 18, width: 5, height: 50, rx: 2.5, class: "st-dnes" }));
      const kotva = x < 40 ? "start" : x > S - 40 ? "end" : "middle"; svg.append(prvek("text", { x: kotva === "start" ? 0 : kotva === "end" ? S : x, y: 12, "text-anchor": kotva, class: "st-popis" }, "dnes"));
      if (Math.abs(X(h.prumer) - x) > 56) svg.append(prvek("text", { x: X(h.prumer), y: 20, "text-anchor": "middle", class: "st-popis slabsi" }, "průměr"));
      misto.append(svg);
      const p = document.createElement("div"); p.className = "st-kraje";
      for (const [popis, b] of [["nejhorší", h.min], ["nejlepší", h.max]]) { const s = document.createElement("span"), k = document.createElement("b"); k.textContent = cislo(b.k); s.append(k, ` ${popis}, ${den(b.d)}`); p.append(s); }
      misto.append(p);
    }
    return hlidejSirku(misto, kresli);
  }

  function hlidejSirku(misto, kresli) {
    let sirka = 0; const o = new ResizeObserver(() => { if (misto.clientWidth !== sirka) { sirka = misto.clientWidth; kresli(); } });
    o.observe(misto); sirka = misto.clientWidth; kresli(); return () => o.disconnect();
  }
  return { cara, stupnice };
})();
