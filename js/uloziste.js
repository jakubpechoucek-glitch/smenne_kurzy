// Směnné kurzy – odkud se berou data. Aplikace volá jen tyhle funkce, takže je jedno,
// jestli za nimi je paměť (ukázka) nebo rodinná databáze.
//   nactiMenu(mena)       → [{ d, k }] kurzy ČNB v Kč za jednotku, od nejstaršího
//   nactiExchange()       → { listek: { EUR: { nakup, prodej } }, cas, nacteno } nebo null
//   nactiOstatni()        → { hlidani: [], stav: { cnb, exchange, hlidani }, tarif, email }
//   aktualizuj(zdroj)     → text chyby, nebo null; zdroj "cnb" | "exchange"
//   pridejHlidani(h), upravHlidani(id, zmeny), smazHlidani(id), ulozTarif(tarif)
// Chyba z databáze má navíc e.duvod: prihlaseni | spojeni | pristup | odmitnuto
window.Uloziste = (function () {
  "use strict";
  const kopie = (x) => JSON.parse(JSON.stringify(x));

  function pamet(data) {
    let dalsi = 1;
    return {
      async nactiMenu(m) { return data.meny[m] || []; },
      async nactiExchange() { return kopie(data.exchange); },
      async nactiOstatni() { return kopie({ hlidani: data.hlidani, stav: data.stav, tarif: data.tarif, email: data.email }); },
      async aktualizuj() { return null; },
      async pridejHlidani(h) { data.hlidani.push({ ...h, id: "x" + dalsi++, aktivni: true, zadal: data.ja, vytvoreno: new Date().toISOString() }); },
      async upravHlidani(id, zmeny) { Object.assign(data.hlidani.find((x) => x.id === id), zmeny); },
      async smazHlidani(id) { data.hlidani = data.hlidani.filter((x) => x.id !== id); },
      async ulozTarif(t) { data.tarif = t; },
    };
  }

  // client = přihlášený klient z /rozcestnik/auth.js
  function databaze(client) {
    const LIMIT = 20000, STRANKA = 1000;                       // ms, řádky (víc jich databáze najednou nevydá)
    async function dotaz(q) {
      const r = await q.abortSignal(AbortSignal.timeout(LIMIT));
      if (!r.error) return r;
      const s = r.status, kod = r.error.code || "";
      const duvod = s === 401 || /^PGRST30/.test(kod) ? "prihlaseni" : !s || s >= 500 || s === 429 ? "spojeni" : s === 403 ? "pristup" : "odmitnuto";
      throw Object.assign(new Error(`${r.error.message} (${s} ${kod})`), { duvod });
    }
    return {
      async nactiMenu(m) {
        const strana = (i) => dotaz(client.from("akc_kurzy").select("datum,kurz", { count: "exact" }).eq("mena", m).order("datum").range(i * STRANKA, (i + 1) * STRANKA - 1));
        const [a, b] = await Promise.all([strana(0), strana(1).catch((e) => { if (/416|PGRST103/.test(e.message)) return { data: [] }; throw e; })]);
        const radky = [...a.data, ...b.data];
        for (let i = 2; radky.length < a.count; i++) { const { data } = await strana(i); if (!data.length) break; radky.push(...data); }
        return radky.map((x) => ({ d: x.datum, k: Number(x.kurz) }));
      },
      async nactiExchange() {
        const { data } = await dotaz(client.from("kur_platformy").select("mena,datum,nakup,prodej,cas_listku,nacteno").eq("platforma", "exchange").order("datum", { ascending: false }).limit(40));
        if (!data.length) return null;
        const posledni = data.filter((x) => x.datum === data[0].datum);
        return { listek: Object.fromEntries(posledni.map((x) => [x.mena, { nakup: Number(x.nakup), prodej: Number(x.prodej) }])), cas: posledni[0].cas_listku, nacteno: posledni[0].nacteno };
      },
      async nactiOstatni() {
        const [h, s, n, e] = await Promise.all([
          dotaz(client.from("kur_hlidani").select("id,z,na,typ,hodnota,aktivni,splneno_od,splneno_kurz,ceka_na_email,upozorneno,chyba_emailu,zadal,vytvoreno").order("vytvoreno")),
          dotaz(client.from("kur_stav").select("zdroj,pokus,uspech,chyba")),
          dotaz(client.from("kur_nastaveni").select("klic,hodnota")),
          dotaz(client.rpc("kur_email_zapojen")),
        ]);
        return { hlidani: h.data, stav: Object.fromEntries(s.data.map((x) => [x.zdroj, x])), tarif: n.data.find((x) => x.klic === "revolut_tarif")?.hodnota || "standard", email: e.data === true };
      },
      async aktualizuj(zdroj) { return (await dotaz(client.rpc("kur_aktualizuj", { co: zdroj }))).data || null; },
      async pridejHlidani({ z, na, typ, hodnota }) { await dotaz(client.from("kur_hlidani").insert({ z, na, typ, hodnota })); },
      async upravHlidani(id, zmeny) { await dotaz(client.from("kur_hlidani").update(zmeny).eq("id", id)); },
      async smazHlidani(id) { await dotaz(client.from("kur_hlidani").delete().eq("id", id)); },
      async ulozTarif(t) { await dotaz(client.from("kur_nastaveni").update({ hodnota: t }).eq("klic", "revolut_tarif")); },
    };
  }

  return { pamet, databaze };
})();
