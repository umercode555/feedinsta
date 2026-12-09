// content.js — isolated world, document_start.
// Sıralama toolbar'ını grid'in ÜSTÜNE inline ekler (referans eklenti gibi),
// hem profil hem keşfet (explore) hem de diğer ızgara sayfalarında çalışır.
// Yakalanan istatistiklerle yüklü grid'i seçilen metriğe göre yeniden dizer.
(function () {
  "use strict";

  var EV_STATS = "TTS_STATS";
  var STORE_KEY = "tts"; // chrome.storage.local anahtarı (popup ile paylaşılır)
  // Ayarlar platform-bazlı saklanır: tts = { tiktok:{...}, instagram:{...} }
  var PLATFORM = /(^|\.)instagram\.com$/.test(location.hostname) ? "instagram" : "tiktok";

  // Desteklenen ızgara konteynerleri (sırayla ilk bulunan kullanılır).
  var GRID_SELECTORS = [
    '[data-e2e="user-post-item-list"]',  // profil > Videolar
    '[data-e2e="explore-item-list"]',     // keşfet (explore)
    '[data-e2e="user-repost-item-list"]', // profil > Repost
    '[data-e2e="user-liked-item-list"]',  // profil > Beğeniler
    '[data-e2e="user-favorite-item-list"]'// profil > Favoriler
  ];

  var stats = new Map(); // id -> {p,l,c,s,b,m,d}
  var med = { p: 0, l: 0, n: 0 }; // profildeki tipik (medyan) değerler: "kaç kat" için
  var dlBtns = new Map(); // id -> indirme butonu (MAIN world hata bildirimi icin)

  // Ayarlar (popup ile chrome.storage.local üzerinden paylaşılır).
  // field "" = sıralama devre dışı (varsayılan: sadece rozet/indirme, grid'e dokunma).
  var cfg = { field: "", dir: "desc", info: true, dl: true, toolbar: true, filter: "all" };

  // subs: $1 gibi yer tutucular icin. Eski cagrilar subs vermiyor, sorun degil.
  function g(key, subs) { try { return chrome.i18n.getMessage(key, subs) || key; } catch (e) { return key; } }

  var FIELDS = [
    { v: "", t: g("fieldOff") },
    { v: "m", t: g("fieldDate") },
    { v: "p", t: g("fieldViews") },
    { v: "l", t: g("fieldLikes") },
    { v: "c", t: g("fieldComments") },
    { v: "s", t: g("fieldShares") },
    { v: "b", t: g("fieldSaves") },
    { v: "d", t: g("fieldDuration") }
  ];

  function loadCfg(cb) {
    try {
      chrome.storage.local.get(STORE_KEY, function (r) {
        var all = (r && r[STORE_KEY]) || {};
        var v = all[PLATFORM];
        if (v) for (var k in v) cfg[k] = v[k];
        if (cb) cb();
      });
    } catch (e) { if (cb) cb(); }
  }
  function saveCfg() {
    try {
      chrome.storage.local.get(STORE_KEY, function (r) {
        var all = (r && r[STORE_KEY]) || {};
        all[PLATFORM] = cfg;
        chrome.storage.local.set({ tts: all });
      });
    } catch (e) {}
  }

  // MAIN world istatistik yolladıkça topla + yeniden sırala.
  window.addEventListener(EV_STATS, function (e) {
    var arr = e.detail || [];
    for (var i = 0; i < arr.length; i++) stats.set(arr[i].id, arr[i]);
    scheduleSort();
  });

  // MAIN world baytları çekemediyse butonu işaretle (sessiz kalmasın).
  window.addEventListener("TTS_DL_FAIL", function () {
    var id = document.documentElement.getAttribute("data-tts-dl-fail") || "";
    document.documentElement.removeAttribute("data-tts-dl-fail");
    var btn = dlBitir(id);
    if (btn) dlFailed(btn);
  });

  // Baytlar geldi: dosyayı EKLENTİ yazsın (sayfanın indirmesi engellenebiliyor).
  window.addEventListener("TTS_DL_OK", function (e) {
    var d = (e && e.detail) || {};
    /* Bekçi BURADA DURDURULMUYOR. Son adım (eklentinin dosyayı yazması) hâlâ
       önümüzde; saati şimdi iptal edersek cevap kaybolduğunda buton sonsuza
       kadar "işleniyor" kalır — canlıda tam olarak bu oldu. */
    var btn = dlBtns.get(d.id);
    if (!d.data) { var b0 = dlBitir(d.id); if (b0) dlFailed(b0); return; }
    try {
      chrome.runtime.sendMessage(
        { type: "FR_BYTES_DOWNLOAD", data: d.data, filename: d.id + ".mp4" },
        function (res) {
          var b = dlBitir(d.id) || btn;
          if (!b) return;
          if (chrome.runtime.lastError || !res || !res.ok) dlFailed(b);
          else b.classList.remove("busy");
        }
      );
    } catch (err) { var b1 = dlBitir(d.id); if (b1) dlFailed(b1); }
  });

  function findGrid() {
    for (var i = 0; i < GRID_SELECTORS.length; i++) {
      var g = document.querySelector(GRID_SELECTORS[i]);
      if (g) return g;
    }
    return null;
  }

  function idOf(unit) {
    var a = unit.querySelector('a[href*="/video/"]');
    if (!a) return null;
    var m = (a.getAttribute("href") || "").match(/\/video\/(\d+)/);
    return m ? m[1] : null;
  }

  // ---- Sıralama (CSS order — DOM taşımadan) ----
  // TikTok grid'i zaten display:grid; çocuklara `order` vererek sıralarız.
  // DOM hiç taşınmaz → React'le savaş yok, tıklama bozulmaz, "Devre dışı"da
  // order temizlenince anında doğal sıraya döner.
  /* Süzgeç (Premium): yalnız display ile saklar, DOM'a dokunmaz. Kapı etki
     noktasında: FRX.etkinSuzgec ücretsizde her zaman 'all' döner. Verisi
     bilinmeyen hücre SAKLANMAZ (FRX.gecer). Kendi sakladığımızı işaretliyoruz
     ki sayfanın kendi display'ini sıfırlamayalım. */
  function suzgeUygula(units) {
    var suz = FRX.etkinSuzgec(cfg.filter);
    for (var i = 0; i < units.length; i++) {
      var u = units[i];
      var id = idOf(u);
      var s = id && stats.get(id);
      var gizle = suz !== "all" && !FRX.gecer(s, suz, med);
      if (gizle) {
        if (u.style.display !== "none") { u.style.display = "none"; u.setAttribute("data-frx-h", "1"); }
      } else if (u.hasAttribute("data-frx-h")) {
        u.style.display = ""; u.removeAttribute("data-frx-h");
      }
    }
  }

  function sortGrid() {
    var grid = findGrid();
    if (!grid) return;
    var units = Array.prototype.slice.call(grid.children);
    suzgeUygula(units);
    if (!cfg.field) { // Devre dışı → order temizle, doğal sıraya dön
      for (var i = 0; i < units.length; i++) units[i].style.order = "";
      return;
    }
    if (units.length < 2) return;

    var sign = cfg.dir === "asc" ? 1 : -1;
    function val(u) {
      var id = idOf(u);
      var s = id && stats.get(id);
      // Kayıt var ama O ALAN bilinmiyorsa yine "verisi yok": 0 sayılsaydı
      // bilinmeyenler gerçek sıfırlarla karışır, sıralama yanlış olurdu.
      return (s && s[cfg.field] != null) ? s[cfg.field] : null;
    }
    var arr = units.map(function (u, i) { return { u: u, v: val(u), i: i }; });
    // Verisi olmayan hücreler yön ne olursa olsun HER ZAMAN sona → tepe stabil.
    arr.sort(function (a, b) {
      var an = a.v === null, bn = b.v === null;
      if (an !== bn) return an ? 1 : -1;
      if (an) return a.i - b.i;
      var d = (a.v - b.v) * sign; return d !== 0 ? d : (a.i - b.i);
    });
    arr.forEach(function (o, rank) {
      var s = String(rank);
      if (o.u.style.order !== s) o.u.style.order = s;
    });
  }

  var raf = 0;
  function scheduleSort() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(function () { med = FRX.medyanlar(stats); sortGrid(); decorate(); });
  }

  // Grid değişimini izle (scroll'da/kategori değişiminde yeni videolar gelince).
  // Kendi yeniden-dizmemiz sırasında observer durdurulduğu + sortGrid zaten
  // sıralıysa erken çıktığı için döngü oluşmaz.
  var obs = new MutationObserver(function () { scheduleSort(); });
  var observedGrid = null;
  function observe(grid) {
    if (observedGrid === grid) return;
    if (observedGrid) obs.disconnect();
    obs.observe(grid, { childList: true });
    observedGrid = grid;
  }

  // ---- Hepsini yükle (Premium): ortak parça (fr-ortak.js) ilerleme kartını çizer ----
  function toggleAutoScroll(btn) {
    FRX.hepsiniYukle({
      say: function () { var g = findGrid(); return g ? g.children.length : 0; },
      bitince: function () { btn.classList.remove("on"); }
    });
    if (FRX.yukleniyor()) btn.classList.add("on"); else btn.classList.remove("on");
  }

  // ---- Toolbar ----
  function injectStyle() {
    if (document.getElementById("tts-style")) return;
    var s = document.createElement("style");
    s.id = "tts-style";
    s.textContent =
      "#tts-bar{display:flex;align-items:center;justify-content:center;gap:10px;" +
      // Yanlardaki 104px İKON BLOĞUNA AYRILMIŞ YER. İkonlar mutlak konumlu;
      // ortadaki içerik serbest bırakılınca dar pencerede altlarına giriyordu
      // (ölçüldü: 700px'te Malayalamca 56px çakışma). Padding iki yanda eşit,
      // böylece içerik hem ortalı kalıyor hem ikonlara değemiyor.
      "width:100%;box-sizing:border-box;padding:13px 20px;margin:0 0 12px;flex-wrap:wrap;gap:12px 14px;" +
      "background:linear-gradient(90deg,#f6f1ff,#eef3ff);border-radius:10px;" +
      "font:600 14px/1.2 'Segoe UI',Tahoma,sans-serif;color:#2b2b3a;position:relative}" +
      "#tts-bar .lbl{color:#3a3a4a}" +
      "#tts-bar select{appearance:none;-webkit-appearance:none;cursor:pointer;" +
      "padding:7px 30px 7px 14px;border:none;border-radius:20px;background:#dfe6ff;" +
      "color:#1f2a55;font:inherit;background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%231f2a55' stroke-width='3'><path d='M6 9l6 6 6-6'/></svg>\");" +
      "background-repeat:no-repeat;background-position:right 12px center}" +
      "#tts-bar select:hover{background-color:#cdd8ff}" +
      "#tts-bar .tts-icons{position:static;margin-left:auto;display:flex;gap:14px;align-items:center}" +
      "#tts-bar .tts-ic.locked::after{content:\"\";width:12px;height:12px;margin-left:-1px;flex:none;" +
      "background:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23e2b455'><path d='M3 18 2 7l5 4 5-7 5 7 5-4-1 11H3zm0 2h18v2H3z'/></svg>\") center/contain no-repeat}" +
      "#tts-bar .tts-ic{cursor:pointer;color:#16a085;width:22px;height:22px;display:flex;align-items:center;justify-content:center;border:none;background:none;padding:0}" +
      "#tts-bar .tts-ic:hover{color:#0e6b57}" +
      "#tts-bar .tts-ic.on{color:#fe2c55}" +
      // Dışa aktaracak veri yokken kısa süre yanan uyarı rengi. `on`dan
      // ayrı bir renk: o "otomatik kaydırma açık" demek, bu ise bir uyarı.
      "#tts-bar .tts-ic.warn{color:#e8a33d}" +
      "#tts-bar .tts-ic svg{width:20px;height:20px}" +
      // Etiketli ikon (CSV): sabit 22px genişlik yazıya yetmiyor.
      "#tts-bar .tts-ic.lbl{width:auto;gap:5px;padding:0 2px;font:700 12px/1 inherit}" +
      // Kaç öğenin ölçüldüğü — dışa aktarmanın ne indireceğini önceden söyler.
      // Yer kalmazsa KISALAN tek öğe sayaç olsun: etiket ve açılır listeler
      // işlevsel, sayaç bilgilendirme. Tam metin title'da duruyor.
      "#tts-bar .lbl,#tts-bar select{flex:none}" +
      "#tts-bar .tts-filter{max-width:190px;text-overflow:ellipsis}" +
      "#tts-bar .tts-count{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;" +
      "white-space:nowrap;color:#6b6b80;font-weight:600;font-size:12.5px}" +
      /* --- karanlık tema ---
         TikTok karanlık modu varsayılan gibi kullanıyor; açık renk şerit
         siyah sayfanın ortasında yapıştırılmış duruyordu. Tema sayfanın
         kendi arka planından okunuyor, işaretleme değişse de tutar. */
      "#tts-bar.dark{background:linear-gradient(90deg,#17171f,#15161d);color:#e9e9f2}" +
      "#tts-bar.dark .lbl{color:#a9a9bd}" +
      "#tts-bar.dark .tts-count{color:#8c8ca1}" +
      "#tts-bar.dark select{background-color:#272735;color:#e9e9f2;" +
      "background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23e9e9f2' stroke-width='3'><path d='M6 9l6 6 6-6'/></svg>\")}" +
      "#tts-bar.dark select:hover{background-color:#32324a}" +
      // --- video bilgi rozeti (kurumsal koyu cam, alt alta dikey) ---
      ".tts-badge{position:absolute;top:6px;left:6px;z-index:30;display:flex;" +
      "flex-direction:column;gap:3px;pointer-events:none;color:#fff;" +
      "font-family:-apple-system,'Segoe UI',Roboto,Tahoma,sans-serif;font-weight:700;" +
      "font-size:10px;line-height:1;font-style:normal;letter-spacing:.2px;" +
      "-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}" +
      ".tts-badge .b-i{display:inline-flex;align-items:center;gap:5px;" +
      "width:-moz-fit-content;width:fit-content;padding:2px 7px;border-radius:7px;" +
      "background:rgba(20,22,30,.74);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);" +
      "border:1px solid rgba(255,255,255,.1);box-shadow:0 2px 6px rgba(0,0,0,.28)}" +
      ".tts-badge i{font-style:normal}" +
      ".tts-badge svg{width:11px;height:11px;flex:none;opacity:.95}" +
      ".tts-badge .b-p svg{color:#7eb0ff}" +
      ".tts-badge .b-l svg{color:#ff8095}" +
      ".tts-badge .b-c svg{color:#b89bff}" +
      ".tts-badge .b-x{background:rgba(20,22,30,.74);color:#9fe9df;padding:2px 7px}" +
      ".tts-badge .b-x.hot{background:linear-gradient(135deg,#fe2c55,#c4163c);color:#fff;border-color:rgba(255,255,255,.25)}" +
      // --- indirme butonu (kurumsal koyu cam, sağ-üst) ---
      ".tts-dl{position:absolute;top:6px;right:6px;z-index:31;width:28px;height:28px;" +
      "display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;" +
      "border-radius:8px;background:rgba(20,22,30,.74);color:#fff;" +
      "-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);" +
      "border:1px solid rgba(255,255,255,.12);box-shadow:0 2px 6px rgba(0,0,0,.28);transition:.15s}" +
      ".tts-dl:hover{background:rgba(46,50,66,.95);transform:translateY(-1px)}" +
      ".tts-dl svg{width:15px;height:15px}" +
      ".tts-dl.busy{opacity:.45;pointer-events:none}" +
      ".tts-dl.bad{background:rgba(220,38,38,.95);color:#fff}";
    document.documentElement.appendChild(s);
  }

  // ---- Video bilgi rozetleri ----
  var ICON = {
    p: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    l: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7-4.55-9.5-8.5C.6 9.2 2.2 5.6 5.6 5.6c2 0 3.4 1.4 4.4 2.9 1-1.5 2.4-2.9 4.4-2.9 3.4 0 5 3.6 3.1 6.9C19 16.45 12 21 12 21z"/></svg>',
    c: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 21l2-5.5A8.5 8.5 0 1 1 21 11.5z"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>'
  };

  /* Bilinmeyen "0" DEĞİL "–" gösterir. Binlerce izlenmesi olan bir videonun
     üstünde "0" yazması, veriyi henüz almadığımızı söylemiyor — yalan
     söylüyor. Çizgi, kullanıcıya "bu sayı henüz gelmedi" der. */
  function fmt(n) {
    if (n === null || n === undefined) return "–";
    try {
      return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
    } catch (e) { return String(n); }
  }
  function idFromHref(a) {
    var m = (a.getAttribute("href") || "").match(/\/video\/(\d+)/);
    return m ? m[1] : null;
  }

  function ensureRel(el) {
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
  }

  // ÖNEMLİ: rozet/butonu video <a> linkinin İÇİNE koymak TikTok'un tıkla-aç
  // davranışını bozuyor. Onun yerine kapağı saran üst div'e (anchor'ın kardeşi
  // olarak) koyuyoruz; overlay üstte, link altta normal tıklanır.
  function hostOf(cover) {
    return cover.parentElement || cover;
  }

  function paintBadge(host, s) {
    var b = host.querySelector(":scope > .tts-badge");
    if (!b) {
      b = document.createElement("div");
      b.className = "tts-badge";
      b.innerHTML =
        '<span class="b-i b-p">' + ICON.p + "<i></i></span>" +
        '<span class="b-i b-l">' + ICON.l + "<i></i></span>" +
        '<span class="b-i b-c">' + ICON.c + "<i></i></span>" +
        '<span class="b-i b-x"><i></i></span>';
      host.appendChild(b);
    }
    var xc = b.querySelector(".b-x");
    var kat = FRX.kat(s, med);
    xc.style.display = (kat == null || kat < FRX.KAT_GOSTER) ? "none" : "";
    xc.classList.toggle("hot", kat != null && kat >= FRX.KAT_ESIGI);
    xc.querySelector("i").textContent = FRX.katYaz(kat);
    xc.title = (kat == null || kat < FRX.KAT_GOSTER) ? "" : g("frxTimesTitle", FRX.katYaz(kat));
    b.querySelector(".b-p i").textContent = fmt(s.p);
    b.querySelector(".b-l i").textContent = fmt(s.l);
    b.querySelector(".b-c i").textContent = fmt(s.c);
  }

  /* Bir indirmenin defterini kapatır: listeden düşürür, bekçi saatini
     durdurur, butonu döndürür (başkası kapattıysa null). */
  function dlBitir(id) {
    var btn = dlBtns.get(id);
    if (!btn) return null;
    dlBtns["delete"](id);
    if (btn.__frSaat) { clearTimeout(btn.__frSaat); btn.__frSaat = 0; }
    return btn;
  }

  /* Butonu KIRMIZIYA boyar ve sebebi başlığa yazar.
     Sessiz dönmek en kötüsü: kullanıcı tıklıyor, hiçbir şey olmuyor, eklenti
     bozuk sanıyor. (Instagram tarafında bu yol vardı, TikTok'ta yoktu —
     canlı ölçümde yeni yüklenmiş bir videoda tam olarak bu yaşandı.) */
  function dlFailed(btn) {
    btn.classList.remove("busy");
    btn.classList.add("bad");
    btn.title = g("dlUnavailable");
    setTimeout(function () { btn.classList.remove("bad"); btn.title = g("dlVideo"); }, 4000);
  }

  /* MAIN world'den baytları iste. Buton "busy" kalır; cevap TTS_DL_OK ya da
     TTS_DL_FAIL ile geliyor, ikisi de butonu serbest bırakıyor. Sabit süreli
     bir zamanlayıcıyla serbest bırakmak yalan söylerdi: iş bitmeden buton
     "oldu" görünürdü. */
  function sayfadanIndir(id, url) {
    // URL'yi attribute köprüsüyle MAIN world'e geçir (CustomEvent detail'i
    // izole->MAIN her zaman güvenilir taşınmaz; attribute paylaşılan DOM'da kesin çalışır).
    document.documentElement.setAttribute("data-tts-dl", JSON.stringify({ url: url, name: id }));
    window.dispatchEvent(new CustomEvent("TTS_DL"));
  }

  function paintDownload(host, cover) {
    if (host.querySelector(":scope > .tts-dl")) return;
    var btn = document.createElement("button");
    btn.className = "tts-dl";
    btn.type = "button";
    btn.title = g("dlVideo");
    btn.innerHTML = ICON.dl;
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (btn.classList.contains("busy")) return;
      var id = idFromHref(cover);
      var st = id && stats.get(id);
      if (!st || !st.dl) { dlFailed(btn); return; }
      btn.classList.remove("bad");
      btn.classList.add("busy");
      dlBtns.set(id, btn);
      /* Bekçi: hiçbir cevap gelmezse buton sonsuza kadar dönmesin.
         Burada KIRMIZI YAKMIYORUZ bilerek — gerçek başarısızlıkların hepsinin
         (adres yok, bayt çekilemedi, indirme kesildi) kendi kırmızı yolu var.
         Buraya düşmek "izini kaybettik" demek; indirme büyük ihtimalle
         sürüyor, kırmızı yakmak yalan olurdu. */
      if (btn.__frSaat) clearTimeout(btn.__frSaat);
      btn.__frSaat = setTimeout(function () {
        var b = dlBitir(id);
        if (b) b.classList.remove("busy");
      }, 180000);

      /* İş bölümü: baytları MAIN world çekiyor (CDN yalnız sayfa
         kimliğiyle veriyor), dosyayı EKLENTİ yazıyor (sayfanın indirmesi
         bu sitede kalıcı olarak engellenmiş durumda olabiliyor).
         Ayrıntılı gerekçe inject.js'te. */
      sayfadanIndir(id, st.dl);
    });
    host.appendChild(btn);
  }

  function decorate() {
    var grid = findGrid();
    if (!grid) return;
    var units = grid.children;
    for (var i = 0; i < units.length; i++) {
      var cover = units[i].querySelector('a[href*="/video/"]');
      if (!cover) continue;
      var id = idFromHref(cover);
      if (!id) continue;
      var s = stats.get(id);
      if (!s) continue;
      var host = hostOf(cover);
      ensureRel(host);
      if (cfg.info) paintBadge(host, s); else removeChild(host, ".tts-badge");
      if (cfg.dl) paintDownload(host, cover); else removeChild(host, ".tts-dl");
    }
    sayiyiTazele();   // kaç öğenin verisi geldiyse çubukta o yazsın
  }

  function removeChild(host, sel) {
    var e = host.querySelector(":scope > " + sel);
    if (e) e.remove();
  }

  function mkSelect(options, current, onChange) {
    var sel = document.createElement("select");
    options.forEach(function (o) {
      var op = document.createElement("option");
      op.value = o.v; op.textContent = o.t;
      if (o.v === current) op.selected = true;
      sel.appendChild(op);
    });
    sel.addEventListener("change", function () { onChange(sel.value); });
    return sel;
  }

  function mkIcon(title, svgPath, onClick, label) {
    var b = document.createElement("button");
    b.className = "tts-ic" + (label ? " lbl" : "");
    b.title = title;
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + svgPath + "</svg>" +
      (label ? "<span>" + label + "</span>" : "");
    b.addEventListener("click", function () { onClick(b); });
    return b;
  }

  /* Sayfanın temasını KENDİ arka planından okur. TikTok `data-theme`
     kullanıyor, Instagram başka bir işaret; ikisi de değişebilir. Arka
     planın parlaklığı her ikisinde de doğru cevabı veriyor ve site
     işaretlemesini yeniden adlandırsa bile tutar. */
  function karanlikMi() {
    try {
      // Sayfa yüklenirken body arka planı SAYDAM olabiliyor (ölçüldü).
      // Alfa 0'ı siyah sanmak, açık temalı bir sayfayı karanlık ilan eder;
      // bu yüzden saydam olanı atlayıp bir üst öğeye bakıyoruz.
      var hedef = [document.body, document.documentElement];
      for (var i = 0; i < hedef.length; i++) {
        if (!hedef[i]) continue;
        var m = (getComputedStyle(hedef[i]).backgroundColor || "").match(/[\d.]+/g);
        if (!m || m.length < 3) continue;
        if (m.length > 3 && +m[3] === 0) continue;
        return (0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2]) / 255 < 0.5;
      }
      return false;   // bilinmiyorsa açık tema: mevcut görünüm korunur
    } catch (e) { return false; }
  }

  /* Ölçülmüş öğe sayısı — dışa aktarmanın ne indireceğiyle AYNI sayı. */
  function sayiyiTazele() {
    var bar = document.getElementById("tts-bar");
    if (!bar) return;
    var el = bar.querySelector(".tts-count");
    if (!el) return;
    var grid = findGrid();
    var n = 0;
    if (grid) for (var i = 0; i < grid.children.length; i++) {
      var id = idOf(grid.children[i]);
      if (id && stats.get(id)) n++;
    }
    // Dar pencerede metin kısalıyor (… ile). Tam hâli title'da kalsın ki
    // kısalan yazı bilgiyi tamamen kaybettirmesin.
    el.textContent = el.title = n ? g("countVideos", String(n)) : "";
  }

  /* Dışa aktarma kısa süre uyarı rengine döner ve ipucunu değiştirir.
     Sessizce hiçbir şey yapmamak, kullanıcıya "çalışmadı" demez. */
  function uyar(btn) {
    var eski = btn.title;
    btn.title = g("csvNoData");
    btn.classList.add("warn");
    setTimeout(function () { btn.classList.remove("warn"); btn.title = eski; }, 1800);
  }

  /* Ekranda ne görünüyorsa o sırayla dışa aktarır.
     İstatistiği olmayan hücre dosyaya YAZILMAZ: bağlantısını biliyoruz ama
     sayılarını bilmiyoruz, boş sayı sütunları veriymiş gibi durur. */
  function disaAktar(btn) {
    var grid = findGrid();
    var hucreler = grid ? FRCsv.gorunenSira(Array.prototype.slice.call(grid.children)) : [];

    var basliklar = ["#", "URL", "Views", "Likes", "Comments", "Shares", "Saves", "Duration (s)", "Upload date"];
    var satirlar = [];

    for (var i = 0; i < hucreler.length; i++) {
      var u = hucreler[i];
      if (u.style.display === "none") continue;   // süzgeçle saklanan dosyaya girmez
      var id = idOf(u);
      var s = id && stats.get(id);
      if (!s) continue;

      // Bağlantı zaten hücrenin içinde ve kullanıcı adını taşıyor; veri
      // modeline yazar alanı eklemeye gerek yok.
      var url = "";
      try {
        var a = u.querySelector('a[href*="/video/"]');
        if (a) url = new URL(a.getAttribute("href"), location.origin).href;
      } catch (e) {}

      satirlar.push([satirlar.length + 1, url, s.p, s.l, s.c, s.s, s.b, s.d, FRCsv.tarih(s.m)]);
    }

    if (!satirlar.length) return uyar(btn);
    FRCsv.kaydet(FRCsv.dosyaAdi("feedrank-tiktok"), FRCsv.metin(basliklar, satirlar),
      function (ok) { if (!ok) uyar(btn); });
  }

  function buildBar() {
    var bar = document.createElement("div");
    bar.id = "tts-bar";

    var lbl = document.createElement("span");
    lbl.className = "lbl";
    lbl.textContent = g("toolbarSort");
    bar.appendChild(lbl);

    var fsel = mkSelect(FIELDS, cfg.field, function (v) {
      cfg.field = v; saveCfg(); scheduleSort();
    });
    fsel.className = "tts-field";
    bar.appendChild(fsel);

    var dsel = mkSelect(
      [{ v: "desc", t: g("dirDesc") }, { v: "asc", t: g("dirAsc") }],
      cfg.dir,
      function (v) { cfg.dir = v; saveCfg(); scheduleSort(); }
    );
    dsel.className = "tts-dir";
    bar.appendChild(dsel);

    var zl = document.createElement("span");
    zl.className = "lbl";
    zl.textContent = g("frxFilter");
    bar.appendChild(zl);
    var zsel = mkSelect(FRX.suzgecSecenekleri(), cfg.filter, function (v) {
      if (v !== "all" && !FRX.premium) {
        zsel.value = cfg.filter || "all";
        FRX.premiumKutusu("frxPremFilter");
        return;
      }
      cfg.filter = v; saveCfg(); scheduleSort();
    });
    zsel.className = "tts-filter";
    bar.appendChild(zsel);

    var cnt = document.createElement("span");
    cnt.className = "tts-count";
    bar.appendChild(cnt);

    var icons = document.createElement("div");
    icons.className = "tts-icons";
    // Hepsini yükle (Premium): ilerleme kartı + Durdur
    var yb = mkIcon(g("frxLoadAllTitle"),
      '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      function (b) { toggleAutoScroll(b); }, g("frxLoadAll"));
    yb.classList.add("tts-load");
    if (!FRX.premium) yb.classList.add("locked");
    icons.appendChild(yb);
    // CSV dışa aktarma — otomatik kaydırmanın yanında, çünkü sırası bu:
    // önce hepsini yükle, sonra indir.
    // Yazısız ikon keşfedilmiyordu. "CSV" 57 dilde aynı yazılıyor, bu yüzden
    // görünen etiket çeviri gerektirmiyor; ipucu yine çevrili.
    icons.appendChild(mkIcon(g("toolbarExport"),
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
      function (b) { disaAktar(b); }, "CSV"));
    bar.appendChild(icons);

    return bar;
  }

  var authed = false;
  function cleanup() {
    var bar = document.getElementById("tts-bar"); if (bar) bar.remove();
    var grid = findGrid();
    if (grid) [].forEach.call(grid.children, function (u) {
      u.style.order = "";
      var b = u.querySelector(".tts-badge"); if (b) b.remove();
      var d = u.querySelector(".tts-dl"); if (d) d.remove();
    });
  }

  // Toolbar'ı (ayar açıksa) aktif grid'in hemen üstüne yerleştir.
  function place() {
    var grid = findGrid();
    if (!grid) return;
    if (!authed) { cleanup(); return; } // giriş yoksa eklenti çalışmaz
    injectStyle();
    var bar = document.getElementById("tts-bar");
    if (cfg.toolbar) {
      if (!bar) bar = buildBar();
      // Her yerleştirmede yeniden okunuyor: kullanıcı temayı açıkken
      // değiştirebilir ve çubuk tek seferlik bir kararla yanlış kalır.
      bar.classList.toggle("dark", karanlikMi());
      if (bar.nextElementSibling !== grid) grid.parentNode.insertBefore(bar, grid);
    } else if (bar) {
      bar.remove();
    }
    observe(grid);
    scheduleSort();
  }

  // Ayar değişince (popup veya sayfa) her şeyi yeniden uygula.
  function applyAll() {
    var bar = document.getElementById("tts-bar");
    if (bar) {
      var fs = bar.querySelector(".tts-field"); if (fs) fs.value = cfg.field;
      var ds = bar.querySelector(".tts-dir"); if (ds) ds.value = cfg.dir;
      var zs = bar.querySelector(".tts-filter");
      if (zs) {
        var sec = FRX.suzgecSecenekleri();
        for (var i = 0; i < zs.options.length && i < sec.length; i++) zs.options[i].textContent = sec[i].t;
        zs.value = FRX.etkinSuzgec(cfg.filter);
      }
      var lb = bar.querySelector(".tts-load");
      if (lb) lb.classList.toggle("locked", !FRX.premium);
    }
    place();
    scheduleSort();
  }

  try {
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area !== "local") return;
      if (ch.auth_token) {
        authed = !!ch.auth_token.newValue;
        if (authed) place(); else cleanup();
      }
      if (ch.tts && ch.tts.newValue) {
        var v = ch.tts.newValue[PLATFORM];
        if (v) { for (var k in v) cfg[k] = v[k]; applyAll(); }
      }
    });
  } catch (e) {}

  function init() {
    if (!document.body) { return requestAnimationFrame(init); }
    try {
      FRX.hazir(function () {
        authed = FRX.authed;
        loadCfg(function () { FRX.stil(); place(); });
      });
      FRX.degisince(function () { authed = FRX.authed; applyAll(); });
    } catch (e) { loadCfg(function () { place(); }); }
    setInterval(place, 800); // SPA gezinmesinde grid değişince yeniden bağlan
  }
  init();
})();
