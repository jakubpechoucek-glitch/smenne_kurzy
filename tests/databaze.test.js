// Databázová část proti místnímu Postgresu (nic se nestahuje ani neposílá, internet je falešný).
// Potřebuje nainstalovaný Postgres. Pouští se:  node --test tests/databaze.test.js
const { test, before, after } = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const { spawn, execFileSync } = require("child_process");
const V = require("../js/vypocty.js");

const PG = "/usr/lib/postgresql/" + fs.readdirSync("/usr/lib/postgresql").sort((a, b) => a - b).pop() + "/bin/";
const SLOZKA = fs.mkdtempSync("/var/tmp/kurzy-"), PORT = 5500 + Math.floor(Math.random() * 400);
const jako = process.getuid() ? {} : { uid: +execFileSync("id", ["-u", "postgres"]), gid: +execFileSync("id", ["-g", "postgres"]) };
let pg;

function sql(dotaz, kdo) {
  const uvod = kdo === undefined ? "" : `set request.jwt.claims = '${JSON.stringify(kdo ? { email: kdo } : {})}'; set role ${kdo ? "authenticated" : "anon"}; `;
  return execFileSync("psql", ["-h", SLOZKA, "-p", PORT, "-U", "postgres", "-d", "postgres", "-XqAt", "-v", "ON_ERROR_STOP=1", "-c", uvod + dotaz],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const soubor = (f) => execFileSync("psql", ["-h", SLOZKA, "-p", PORT, "-U", "postgres", "-d", "postgres", "-Xq", "-v", "ON_ERROR_STOP=1", "-f", path.join(__dirname, f)], { stdio: ["ignore", "ignore", "pipe"] });
const selze = (dotaz, kdo, co) => assert.throws(() => sql(dotaz, kdo), (e) => co.test(String(e.stderr)), dotaz);
const text = (s) => "'" + s.replace(/'/g, "''") + "'";
const odpoved = (zacatek, status, obsah) => sql(`insert into extensions.odpovedi values (${text(zacatek)}, ${status}, ${text(obsah)}) on conflict (zacatek) do update set status = excluded.status, content = excluded.content`);
const CNB = "https://www.cnb.cz/", EX = "https://www.exchange.cz/", RESEND = "https://api.resend.com/";
const ROBIN = "robin@example.com";

const dnes = V.vPraze(new Date()).den, cesky = (d) => d.split("-").reverse().join(".");
const pracovni = []; for (let d = dnes; pracovni.length < 300; d = V.posunDny(d, -1)) if (!V.jeVikend(d)) pracovni.unshift(d);
const eur = pracovni.map((_, i) => +(24 + 0.8 * Math.sin(i / 17) + 0.05 * ((i * 7919) % 13) / 13).toFixed(3));
const c = (n) => String(n).replace(".", ",");
// Hlavička se uprostřed změní, jako když ČNB v průběhu roku přestane vyhlašovat některou měnu
const cnbText = (posledni) => ["Datum|1 EUR|100 PHP|1 RUB|1 USD", ...pracovni.slice(0, 100).map((d, i) => `${cesky(d)}|${c(eur[i])}|35,500|0,300|22,100`),
  "Datum|1 EUR|100 PHP|1 USD", ...pracovni.slice(100).map((d, i) => `${cesky(d)}|${c(i === 199 ? posledni ?? eur[299] : eur[i + 100])}|35,600|22,200`)].join("\r\n") + "\r\n";
const exText = (nakup, prodej) => `<table class="ratelist" data-type="valuty"><tr data-curr="EUR"><td>1</td><td class="highlight buy"><span>1,000</span></td><td class="highlight sell"><span>2,000</span></td></tr></table>
  <table class="ratelist" data-type="devizy"> <caption data-prefix="Orientační kurzy z">11:03:00</caption>
  <tr data-curr="EUR"> <td class="flag"></td> <td>Euro</td> <td>1</td> <td class="curr">EUR</td> <td class="highlight buy notranslate deviza" data-tend="1"><span>${nakup}</span></td> <td class="highlight sell notranslate deviza" data-tend="1"><span>${prodej}</span></td> </tr>
  <tr data-curr="HUF"> <td class="flag"></td> <td>Maďarský forint</td> <td>100</td> <td class="curr">HUF</td> <td class="highlight buy x"><span>6,590</span></td> <td class="highlight sell x"><span>6,790</span></td> </tr></table>`;

before(async () => {
  if (jako.uid) fs.chownSync(SLOZKA, jako.uid, jako.gid);
  execFileSync(PG + "initdb", ["-D", SLOZKA + "/data", "-E", "UTF8", "--locale=C.UTF-8", "-A", "trust", "-U", "postgres"], { ...jako, cwd: SLOZKA, stdio: "ignore" });
  pg = spawn(PG + "postgres", ["-D", SLOZKA + "/data", "-p", PORT, "-k", SLOZKA, "-c", "listen_addresses=", "-c", "fsync=off"], { ...jako, cwd: SLOZKA, stdio: "ignore" });
  for (let i = 0; ; i++) { try { sql("select 1"); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  soubor("zaklad-databaze.sql"); soubor("../supabase/schema.sql");
  odpoved(CNB, 200, cnbText()); odpoved(EX, 200, exText("23,900", "24,100"));
});
after(async () => { if (pg) { const konec = new Promise((r) => pg.on("exit", r)); pg.kill("SIGINT"); await konec; } fs.rmSync(SLOZKA, { recursive: true, force: true }); });

test("cizí ani nepřihlášený se k ničemu nedostane", () => {
  for (const t of ["kur_platformy", "kur_hlidani", "kur_stav", "kur_nastaveni"]) {
    selze(`select * from ${t}`, null, /permission denied/);
    assert.strictEqual(sql(`select count(*) from ${t}`, "cizi@example.com"), "0");
  }
  selze("select kur_aktualizuj('cnb')", null, /permission denied/);
  selze("select kur_aktualizuj('cnb')", "cizi@example.com", /Jen pro členy rodiny/);
  selze("insert into kur_hlidani (z, na, typ, hodnota) values ('EUR','CZK','kurz',24)", "cizi@example.com", /row-level security/);
});

test("vnitřní funkce z prohlížeče volat nejde ani členům", () => {
  for (const f of ["kur_kontrola()", "kur_nacti('cnb')", "kur_stahni_url('https://example.com')", "kur_posli_email('a@example.com','x','y')", "kur_rozesli()", "kur_vyhodnot()"]) selze("select " + f, ROBIN, /permission denied/);
});

test("ČNB: načte měny včetně PHP, zvládne změnu hlavičky a neopakuje pokus do 10 minut", () => {
  assert.strictEqual(sql("select kur_aktualizuj('cnb')", ROBIN), "");
  assert.strictEqual(sql("select count(*) from akc_kurzy where mena = 'EUR'"), "300");
  assert.strictEqual(sql("select distinct kurz from akc_kurzy where mena = 'PHP' order by 1"), "0.355000\n0.356000");
  assert.strictEqual(sql("select count(*) from akc_kurzy where mena = 'RUB'"), "0");
  const pocet = () => sql("select count(*) from extensions.odeslano where adresa like 'https://www.cnb%'"), pred = pocet();
  sql("select kur_aktualizuj('cnb')", ROBIN); assert.strictEqual(pocet(), pred);
});

test("Exchange: vezme jen devizový lístek a přepočte množství", () => {
  assert.strictEqual(sql("select kur_aktualizuj('exchange')", ROBIN), "");
  assert.strictEqual(sql("select mena, nakup, prodej, cas_listku from kur_platformy order by 1", ROBIN), "EUR|23.900000|24.100000|11:03:00\nHUF|0.065900|0.067900|11:03:00");
});

test("výpadek nebo změna stránky se zapíše jako chyba a dobrá data zůstanou", () => {
  for (const [stav, obsah, chyba] of [[503, "", /kódem 503/], [200, "<html>nový vzhled</html>", /nenašel kurz eura/], [200, exText("2,390", "2,410"), /moc daleko/]]) {
    odpoved(EX, stav, obsah); sql("update kur_stav set pokus = null where zdroj = 'exchange'");
    assert.match(sql("select kur_aktualizuj('exchange')", ROBIN), chyba);
    assert.match(sql("select chyba from kur_stav where zdroj = 'exchange'", ROBIN), chyba);
    assert.strictEqual(sql("select nakup from kur_platformy where mena = 'EUR'"), "23.900000");
  }
  odpoved(EX, 200, exText("23,900", "24,100")); sql("select kur_nacti('exchange')");
  assert.strictEqual(sql("select chyba is null from kur_stav where zdroj = 'exchange'"), "t");
});

test("hlídání: kdo ho založil určuje databáze a stav nejde podvrhnout", () => {
  sql("insert into kur_hlidani (z, na, typ, hodnota) values ('EUR','CZK','kurz',30)", ROBIN);
  assert.strictEqual(sql("select zadal, email from kur_hlidani"), "Robin|" + ROBIN);
  selze("insert into kur_hlidani (z, na, typ, hodnota, email) values ('EUR','CZK','kurz',30,'obet@example.com')", ROBIN, /permission denied/);
  selze("update kur_hlidani set email = 'obet@example.com'", ROBIN, /permission denied/);
  selze("insert into kur_hlidani (z, na, typ, hodnota) values ('EUR','EUR','kurz',30)", ROBIN, /kur_hlidani_par/);
  selze("insert into kur_hlidani (z, na, typ, hodnota) values ('EUR','CZK','percentil',100)", ROBIN, /kur_hlidani_procenta/);
  sql("delete from kur_hlidani", ROBIN);
});

test("hlídání podle procent počítá stejně jako aplikace, pro přímý, obrácený i křížový pár", () => {
  const meny = {}; for (const m of ["EUR", "USD", "PHP"]) meny[m] = sql(`select datum, kurz from akc_kurzy where mena = '${m}' order by 1`).split("\n").map((r) => ({ d: r.split("|")[0], k: +r.split("|")[1] }));
  for (const [z, na] of [["EUR", "CZK"], ["CZK", "EUR"], ["EUR", "USD"], ["PHP", "EUR"]]) {
    const r = V.rada(meny, z, na), p = V.percentil(r, r.length - 1);
    for (const hodnota of [Math.max(0.5, p - 0.2), Math.min(99.9, p + 0.2)]) {
      sql(`insert into kur_hlidani (z, na, typ, hodnota) values ('${z}','${na}','percentil',${hodnota})`, ROBIN); sql("select kur_vyhodnot()");
      assert.strictEqual(sql("select splneno_od is not null from kur_hlidani") === "t", V.hlidaniSplneno({ typ: "percentil", hodnota }, r), `${z}/${na} ${hodnota} (${p})`);
      sql("delete from kur_hlidani");
    }
  }
});

test("e-mail: pošle se jednou při splnění, bez klíče počká a po chybě to zkusí znovu", () => {
  const poslano = () => +sql("select count(*) from extensions.odeslano where adresa like 'https://api.resend%'"), kontrola = (kurz) => { odpoved(CNB, 200, cnbText(kurz)); sql("select kur_kontrola()"); };
  sql("insert into kur_hlidani (z, na, typ, hodnota) values ('EUR','CZK','kurz',25.5)", ROBIN);
  kontrola(25.2); assert.strictEqual(sql("select splneno_od is null, ceka_na_email from kur_hlidani"), "t|f");
  kontrola(25.6); assert.strictEqual(sql("select splneno_kurz, ceka_na_email from kur_hlidani"), "25.600000|t"); assert.strictEqual(poslano(), 0);
  assert.strictEqual(sql("select kur_email_zapojen()", ROBIN), "f");
  sql("insert into vault.decrypted_secrets values ('kurzy_resend_klic', 'tajne')"); assert.strictEqual(sql("select kur_email_zapojen()", ROBIN), "t");
  odpoved(RESEND, 403, "jen na vlastní adresu"); kontrola(25.6);
  assert.match(sql("select chyba_emailu from kur_hlidani", ROBIN), /Resend 403: jen na vlastní adresu/);
  odpoved(RESEND, 200, "{}"); kontrola(25.6); kontrola(25.6);
  assert.strictEqual(poslano(), 2); assert.strictEqual(sql("select ceka_na_email, upozorneno is not null, chyba_emailu is null from kur_hlidani"), "f|t|t");
  const telo = JSON.parse(sql("select telo from extensions.odeslano order by n desc limit 1".replace("order", "where adresa like 'https://api.resend%' order")));
  assert.deepStrictEqual(telo.to, [ROBIN]); assert.strictEqual(telo.subject, "Dobrý kurz: 1 EUR = 25,600 CZK"); assert.match(telo.html, /hodnoty, kterou hlídáš: 25,5\./); assert.match(telo.html, /vykupuje za 23,900 Kč/);
  // kolísání kolem hranice nesmí posílat e-mail pořád dokola; po týdnu už ano
  kontrola(25.2); kontrola(25.6); assert.strictEqual(poslano(), 2);
  kontrola(25.2); sql("update kur_hlidani set upozorneno = now() - interval '8 days'"); kontrola(25.6); assert.strictEqual(poslano(), 3);
  // splní se znovu do 7 dnů: upozornění se odloží, ale nezahodí; přijde sedmý den, a to jen jednou
  const stav = () => sql("select splneno_od is not null, ceka_na_email from kur_hlidani"), pred = (dni) => sql(`update kur_hlidani set upozorneno = now() - interval '${dni} days'`);
  kontrola(25.2); pred(3); kontrola(25.6); assert.strictEqual(stav(), "t|f"); assert.strictEqual(poslano(), 3);
  pred(6); kontrola(25.6); assert.strictEqual(poslano(), 3);
  pred(7); kontrola(25.6); assert.strictEqual(poslano(), 4); kontrola(25.6); assert.strictEqual(poslano(), 4);
  // odložené upozornění nepřijde, když podmínka mezitím přestane platit
  kontrola(25.2); pred(3); kontrola(25.6); kontrola(25.2); pred(8); kontrola(25.2); assert.strictEqual(poslano(), 4);
  // když kurz zůstává dobrý celé týdny, další e-mail za totéž splnění nechodí
  kontrola(25.6); assert.strictEqual(poslano(), 5);
  sql("update kur_hlidani set splneno_od = splneno_od - 20, upozorneno = now() - interval '15 days'"); kontrola(25.6); assert.strictEqual(poslano(), 5);
  // změna hodnoty začíná znovu, vypnuté hlídání mlčí
  sql("update kur_hlidani set hodnota = 25.4", ROBIN); assert.strictEqual(sql("select splneno_od is null and upozorneno is null from kur_hlidani"), "t");
  sql("update kur_hlidani set aktivni = false", ROBIN); kontrola(25.6); assert.strictEqual(poslano(), 5);
  assert.strictEqual(sql("select count(*) from kur_stav where chyba is null and uspech is not null"), "3");
});
