// ================================================================
//  KARANLIK LABİRENT — röle sunucusu (v4.2)
//  Kullanım:  npm install ws   →   node sunucu.js [port]
//  Varsayılan port: 8765. İstemci "ws://SUNUCU:8765" adresine bağlanır.
//
//  Protokol (istemci → sunucu):
//    {t:"kur",     ad, maks}     oda kur (maks: 2-10 gerçek oyuncu, v4.2)
//    {t:"katilim", kod, ad}      odaya katıl
//    {t:"yayin",   v}            odadaki HERKESE ilet
//    {t:"ozel",    kime, v}      odadaki TEK kişiye ilet
//  Sunucu → istemci:
//    {t:"kuruldu", kod}
//    {t:"lobi",    oyuncular:[ad...], host, maks}
//    {t:"hata",    neden}
//    {t:"mesaj",   kimden, v}
// ================================================================
"use strict";
const { WebSocketServer } = require("ws");

const PORT = parseInt(process.env.PORT, 10) || parseInt(process.argv[2], 10) || 8765; // Render/Railway: env PORT
const wss = new WebSocketServer({ port: PORT });

// kod → { host:ad, maks:int, uyeler: Map(ad → ws) }
const odalar = new Map();

function gonder(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (e) {}
  }
}
function lobiYayinla(kod) {
  const oda = odalar.get(kod);
  if (!oda) return;
  const paket = {
    t: "lobi",
    oyuncular: [...oda.uyeler.keys()],
    host: oda.host,
    maks: oda.maks, // v4.2 (B): istemci lobide kontenjanı gösterir
  };
  for (const ws of oda.uyeler.values()) gonder(ws, paket);
}
function odadanCikar(ws) {
  const { oda: kod, ad } = ws.bilgi || {};
  if (!kod) return;
  const oda = odalar.get(kod);
  if (!oda) return;
  if (oda.uyeler.get(ad) === ws) oda.uyeler.delete(ad);
  ws.bilgi = null;
  if (oda.uyeler.size === 0) { odalar.delete(kod); return; }
  if (oda.host === ad) { // host düştü → ilk üye yeni host olur
    oda.host = oda.uyeler.keys().next().value;
  }
  lobiYayinla(kod);
}

wss.on("connection", (ws) => {
  ws.canli = true;
  ws.on("pong", () => { ws.canli = true; });

  ws.on("message", (veri) => {
    let m;
    try { m = JSON.parse(veri); } catch (e) { return; }
    if (!m || typeof m.t !== "string") return;

    // ---- ODA KUR ----
    if (m.t === "kur") {
      const ad = String(m.ad || "").slice(0, 12).trim();
      if (!ad) return gonder(ws, { t: "hata", neden: "Geçersiz ad." });
      if (ws.bilgi) odadanCikar(ws);
      let kod;
      const K = "ABCDEFGHJKLMNPRSTUVYZ23456789";
      do {
        kod = "";
        for (let i = 0; i < 6; i++) kod += K[(Math.random() * K.length) | 0];
      } while (odalar.has(kod));
      // v4.2 (B): 2-10 arası gerçek oyuncu üst sınırı — kalan roller istemcide bot olur
      const maks = Math.min(10, Math.max(2, parseInt(m.maks, 10) || 10));
      odalar.set(kod, { host: ad, maks, uyeler: new Map([[ad, ws]]) });
      ws.bilgi = { oda: kod, ad };
      gonder(ws, { t: "kuruldu", kod });
      lobiYayinla(kod);
      return;
    }

    // ---- ODAYA KATIL ----
    if (m.t === "katilim") {
      const kod = String(m.kod || "").toUpperCase().trim();
      const ad = String(m.ad || "").slice(0, 12).trim();
      const oda = odalar.get(kod);
      if (!ad)  return gonder(ws, { t: "hata", neden: "Geçersiz ad." });
      if (!oda) return gonder(ws, { t: "hata", neden: "Oda bulunamadı: " + kod });
      if (oda.uyeler.has(ad))
        return gonder(ws, { t: "hata", neden: "Bu ad odada zaten var: " + ad });
      if (oda.uyeler.size >= oda.maks) // v4.2 (B): dinamik kontenjan
        return gonder(ws, { t: "hata", neden: "Oda dolu (" + oda.maks + " oyuncu) — kalan roller AI botlarda." });
      if (ws.bilgi) odadanCikar(ws);
      oda.uyeler.set(ad, ws);
      ws.bilgi = { oda: kod, ad };
      lobiYayinla(kod);
      return;
    }

    // ---- RÖLE: YAYIN / ÖZEL ----
    const { oda: kod, ad } = ws.bilgi || {};
    if (!kod) return;
    const oda = odalar.get(kod);
    if (!oda) return;

    if (m.t === "yayin") {
      const paket = { t: "mesaj", kimden: ad, v: m.v };
      for (const [uAd, uWs] of oda.uyeler) if (uAd !== ad) gonder(uWs, paket);
    } else if (m.t === "ozel") {
      const hedef = oda.uyeler.get(String(m.kime || ""));
      if (hedef) gonder(hedef, { t: "mesaj", kimden: ad, v: m.v });
    }
  });

  ws.on("close", () => odadanCikar(ws));
  ws.on("error", () => {});
});

// 30 sn'de bir kopuk bağlantıları temizle
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.canli) { try { ws.terminate(); } catch (e) {} continue; }
    ws.canli = false;
    try { ws.ping(); } catch (e) {}
  }
}, 30000);

console.log("🌲 Karanlık Labirent röle sunucusu ws://0.0.0.0:" + PORT + " üzerinde dinliyor.");
