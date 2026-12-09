// content-ig.js — Instagram, isolated world, document_start.
// inject-ig.js'in yakaladığı verilerle: bilgi rozetleri, indirme butonları,
// CSS-order ile sıralama (DOM taşımadan) ve grid üstü sıralama çubuğu.
// Ayarlar chrome.storage.local tts.instagram'dan; TikTok koduna dokunmaz.
(function () {
  "use strict";

  var EV = "TTS_IG";
  var STORE_KEY = "tts";

  var data = new Map(); // code -> {l,c,p,m,mt,pt,dl,img}
  var med = { p: 0, l: 0, n: 0 }; // profildeki tipik (medyan) değerler: "kaç kat" için
  // field "" = sıralama devre dışı (varsayılan: sadece rozet/indirme).
  var cfg = { field: "", dir: "desc", info: true, dl: true, toolbar: true, filter: "all" };

  // subs: $1 gibi yer tutucular icin. Eski cagrilar subs vermiyor, sorun degil.
  function g(key, subs) { try { return chrome.i18n.getMessage(key, subs) || key; } catch (e) { return key; } }

  var FIELDS = [
    { v: "", t: g("fieldOff") },
    { v: "l", t: g("fieldLikes") }, { v: "c", t: g("fieldComments") },
    { v: "p", t: g("fieldViews") }, { v: "m", t: g("fieldDate") }
  ];

  var ICON = {
    p: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    l: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7-4.55-9.5-8.5C.6 9.2 2.2 5.6 5.6 5.6c2 0 3.4 1.4 4.4 2.9 1-1.5 2.4-2.9 4.4-2.9 3.4 0 5 3.6 3.1 6.9C19 16.45 12 21 12 21z"/></svg>',
    c: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 21l2-5.5A8.5 8.5 0 1 1 21 11.5z"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>'
  };

  // ---------- ayarlar ----------
  function loadCfg(cb) {
    try {
      chrome.storage.local.get(STORE_KEY, function (r) {
        var v = r && r[STORE_KEY] && r[STORE_KEY].instagram;
        if (v) for (var k in v) cfg[k] = v[k];
        if (cb) cb();
      });
    } catch (e) { if (cb) cb(); }
  }
  function saveCfg() {
    try {
      chrome.storage.local.get(STORE_KEY, function (r) {
        var all = (r && r[STORE_KEY]) || {};
        all.instagram = cfg;
        chrome.storage.local.set({ tts: all });
      });
    } catch (e) {}
  }

  // ---------- veri ----------
  /**
   * Fold a new record into what we already know about a post.
   *
   * The same post arrives in several payloads and they are not equally rich:
   * a profile-grid response may carry like/comment counts but no video URL,
   * while a detail response carries both. Replacing wholesale let the thinner
   * payload erase a video URL we had already resolved, which is how a Reel
   * ended up downloading its thumbnail. Empty values never overwrite; 0 is a
   * real count and does.
   */
  function merge(prev, next) {
    if (!prev) return next;
    var out = {}, k;
    for (k in prev) out[k] = prev[k];
    for (k in next) {
      var v = next[k];
      if (v === "" || v === null || v === undefined) continue;
      out[k] = v;
    }
    return out;
  }

  window.addEventListener(EV, function (e) {
    var arr = e.detail || [];
    var changed = false;
    for (var i = 0; i < arr.length; i++) {
      var d = arr[i];
      if (d && d.code) { data.set(d.code, merge(data.get(d.code), d)); changed = true; }
    }
    if (changed) schedule();
  });

  // ---------- yardımcılar ----------
  /* Bilinmeyen "0" DEĞİL "–". "0 beğeni" ile "beğeni sayısı henüz gelmedi"
     aynı şey değil; ikisini aynı göstermek kullanıcıya yalan söylüyor. */
  function fmt(n) {
    if (n === null || n === undefined) return "–";
    try { return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n); }
    catch (e) { return String(n); }
  }
  function codeFromHref(a) {
    var m = (a.getAttribute("href") || "").match(/\/(p|reel)\/([^/]+)/);
    return m ? m[2] : null;
  }

  // ---------- grid ----------
  // Sadece çok-sütunlu profil/grid sayfalarında çalış. Home feed (dikey, tek
  // sütun) ve tek-post modalı (grid değil) ASLA eşleşmemeli → layout bozulmaz.
  function rowHasMultiPostCells(row) {
    if (!row || row.children.length < 2) return false;
    var withLinks = 0;
    for (var i = 0; i < row.children.length; i++) {
      var c = row.children[i];
      if (c.querySelector && c.querySelector('a[href*="/p/"], a[href*="/reel/"]')) {
        if (++withLinks >= 2) return true;
      }
    }
    return false;
  }
  // Bu sayfalarda ASLA çalışma: ana sayfa (/) ve global reels feed'i (/reels/...).
  // (Kullanıcı reels grid'i /{kullanıcı}/reels/ farklıdır; o /reels/ ile başlamaz.)
  function excludedPage() {
    var p = location.pathname;
    return p === "/" || /^\/reels\//.test(p);
  }
  function gridParts() {
    if (excludedPage()) return null;
    var a = document.querySelector('main a[href*="/p/"], main a[href*="/reel/"]');
    if (!a) return null;
    // Tercih: IG grid satırı (_ac7v). Çok-sütunlu olduğunu da doğrula.
    var row = a.closest("._ac7v");
    if (row && rowHasMultiPostCells(row) && row.parentElement) return { cont: row.parentElement };
    // Yapısal yedek (sınıf adı değişse bile): hücre→satır, satır çok-sütunlu mu?
    var cell = a.parentElement;
    row = cell && cell.parentElement;
    if (rowHasMultiPostCells(row) && row.parentElement) return { cont: row.parentElement };
    return null;
  }
  function allCells(cont) {
    var out = [];
    for (var i = 0; i < cont.children.length; i++) {
      var row = cont.children[i];
      for (var j = 0; j < row.children.length; j++) out.push(row.children[j]);
    }
    return out;
  }
  function cellCode(cell) {
    var a = cell.querySelector('a[href*="/p/"], a[href*="/reel/"]');
    return a ? codeFromHref(a) : null;
  }
  function ensureRel(el) { if (getComputedStyle(el).position === "static") el.style.position = "relative"; }
  function rm(host, sel) { var e = host.querySelector(":scope > " + sel); if (e) e.remove(); }

  // ---------- grid modu (display:contents + grid) → CSS order ile sıralama ----------
  var perRow = 5, gapPx = 4;
  function setupGrid(cont) {
    var maxN = 0, maxRow = null;
    for (var i = 0; i < cont.children.length; i++) {
      var n = cont.children[i].children.length;
      if (n > maxN) { maxN = n; maxRow = cont.children[i]; }
    }
    if (maxRow && maxN >= 2) {
      perRow = maxN;
      var r0 = maxRow.children[0].getBoundingClientRect();
      var r1 = maxRow.children[1].getBoundingClientRect();
      var g = Math.round(r1.left - r0.right);
      if (g >= 0 && g < 40) gapPx = g;
    }
    cont.style.display = "grid";
    cont.style.gridTemplateColumns = "repeat(" + perRow + ",minmax(0,1fr))";
    cont.style.gridGap = gapPx + "px";
    cont.dataset.tigGrid = "1";
  }
  function ensureContents(cont) {
    for (var i = 0; i < cont.children.length; i++) {
      var r = cont.children[i];
      if (r.style.display !== "contents") r.style.display = "contents";
    }
  }
  // Sıralama kapatılınca IG'nin native layout'unu geri ver (grid/contents/order temizle).
  function resetGrid(cont) {
    delete cont.dataset.tigGrid;
    cont.style.display = ""; cont.style.gridTemplateColumns = ""; cont.style.gridGap = "";
    for (var i = 0; i < cont.children.length; i++) {
      cont.children[i].style.display = "";
      for (var j = 0; j < cont.children[i].children.length; j++) cont.children[i].children[j].style.order = "";
    }
  }

  // ---------- sıralama (order) ----------
  /* Ücretsiz önizleme: ilk 25 gönderi (DOM sırası = yüklenme sırası) işlenir.
     Premium'da hepsi. Kapı BURADA (etki noktası), çubuktaki yazı değil. */
  function islenenSinir(n) { return FRX.premium ? n : Math.min(n, FRX.UCRETSIZ_IG_SINIR); }

  /* Süzgeç (Premium): yalnız display ile saklar. Kendi sakladığımızı
     işaretliyoruz ki sayfanın kendi display'ini sıfırlamayalım. Verisi
     bilinmeyen hücre SAKLANMAZ (FRX.gecer). */
  function suzgeUygula(cells) {
    var suz = FRX.etkinSuzgec(cfg.filter);
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      var code = cellCode(c);
      var d = code && data.get(code);
      var gizle = suz !== "all" && !FRX.gecer(d, suz, med);
      if (gizle) {
        if (c.style.display !== "none") { c.style.display = "none"; c.setAttribute("data-frx-h", "1"); }
      } else if (c.hasAttribute("data-frx-h")) {
        c.style.display = ""; c.removeAttribute("data-frx-h");
      }
    }
  }

  function sortGrid() {
    var g = gridParts(); if (!g) return;
    var cont = g.cont;
    suzgeUygula(allCells(cont));
    if (!cfg.field) {                              // Devre dışı → native layout
      if (cont.dataset.tigGrid) resetGrid(cont);
      return;
    }
    if (!cont.dataset.tigGrid) setupGrid(cont);
    ensureContents(cont);
    var tum = allCells(cont);
    var sinir = islenenSinir(tum.length);
    var cells = tum.slice(0, sinir);
    var kilitli = tum.slice(sinir);
    var sign = cfg.dir === "asc" ? 1 : -1;
    var arr = cells.map(function (c, i) {
      var code = cellCode(c); var d = code && data.get(code);
      // Kayıt var ama O ALAN bilinmiyorsa yine "verisi yok" — 0 sayılsaydı
      // bilinmeyenler gerçek sıfırlarla karışırdı.
      return { c: c, v: (d && d[cfg.field] != null) ? d[cfg.field] : null, i: i };
    });
    // Verisi olmayan hücreler yön ne olursa olsun HER ZAMAN sona → tepe stabil kalır.
    arr.sort(function (a, b) {
      var an = a.v === null, bn = b.v === null;
      if (an !== bn) return an ? 1 : -1;
      if (an) return a.i - b.i;
      var d = (a.v - b.v) * sign; return d !== 0 ? d : (a.i - b.i);
    });
    arr.forEach(function (o, rank) {
      var s = String(rank);
      if (o.c.style.order !== s) o.c.style.order = s;
    });
    // Ücretsiz sınırın ötesindekiler sıralanmaz: doğal sırayla en sona.
    kilitli.forEach(function (c, i) {
      var s = String(cells.length + i);
      if (c.style.order !== s) c.style.order = s;
    });
  }

  // ---------- rozetler + indirme ----------
  function paintBadge(cell, d) {
    var b = cell.querySelector(":scope > .tig-badge");
    if (!b) {
      b = document.createElement("div");
      b.className = "tig-badge";
      b.innerHTML =
        '<span class="b-i b-p">' + ICON.p + "<i></i></span>" +
        '<span class="b-i b-l">' + ICON.l + "<i></i></span>" +
        '<span class="b-i b-c">' + ICON.c + "<i></i></span>" +
        '<span class="b-i b-x"><i></i></span>';
      cell.appendChild(b);
    }
    var xc = b.querySelector(".b-x");
    var kat = FRX.kat(d, med);
    xc.style.display = (kat == null || kat < FRX.KAT_GOSTER) ? "none" : "";
    xc.classList.toggle("hot", kat != null && kat >= FRX.KAT_ESIGI);
    xc.querySelector("i").textContent = FRX.katYaz(kat);
    xc.title = (kat == null || kat < FRX.KAT_GOSTER) ? "" : g("frxTimesTitle", FRX.katYaz(kat));
    // Görüntülenme çipi her zaman kuruluyor, gerektiğinde gizleniyor.
    // Eskiden yalnız ilk boyamada ve `d.p > 0` ise kuruluyordu: sayı
    // sonradan geldiğinde çip hiç oluşmadığı için ekranda hiç görünmüyordu.
    b.querySelector(".b-p").style.display = (d.p == null) ? "none" : "";
    b.querySelector(".b-p i").textContent = fmt(d.p);
    b.querySelector(".b-l i").textContent = fmt(d.l);
    b.querySelector(".b-c i").textContent = fmt(d.c);
  }

  // ---------- medya çözümleme ----------

  var IG_APP_ID = "936619743392459";
  var inflight = new Map(); // code -> Promise, so a double click costs one request

  function gf(key, fallback) {
    try { return chrome.i18n.getMessage(key) || fallback; } catch (e) { return fallback; }
  }

  function bestVideo(node) {
    var vs = node && node.video_versions, i;
    if (vs && vs.length) {
      var best = vs[0];
      for (i = 1; i < vs.length; i++) {
        if ((vs[i].width || 0) * (vs[i].height || 0) > (best.width || 0) * (best.height || 0)) best = vs[i];
      }
      return best.url || "";
    }
    var cm = node && node.carousel_media;
    if (cm) for (i = 0; i < cm.length; i++) { var u = bestVideo(cm[i]); if (u) return u; }
    return "";
  }

  function bestImage(node) {
    var c = node && node.image_versions2 && node.image_versions2.candidates, i;
    if (c && c.length) return c[0].url || "";
    var cm = node && node.carousel_media;
    if (cm) for (i = 0; i < cm.length; i++) { var u = bestImage(cm[i]); if (u) return u; }
    return "";
  }

  /**
   * Ask Instagram for the media as it stands right now.
   *
   * What the profile grid carries is not a contract - it has changed more than
   * once, and a grid payload that omits video_versions is indistinguishable
   * from a photo to anything reading it. On top of that, CDN URLs expire within
   * hours, so a URL captured at page load can already be dead when the user
   * clicks. One request at click time costs little and is the version of this
   * that keeps working when the grid shape changes again.
   */
  function fetchMedia(pk) {
    return fetch("/api/v1/media/" + encodeURIComponent(pk) + "/info/", {
      credentials: "include",
      headers: { "x-ig-app-id": IG_APP_ID }
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      var it = j && j.items && j.items[0];
      if (!it) throw new Error("empty");
      return { video: bestVideo(it), image: bestImage(it) };
    });
  }

  // Whatever the grid captured stays as a fallback, never as the preferred
  // answer: it is the stale half of the pair.
  function resolveMedia(rec) {
    var key = rec.code;
    if (inflight.has(key)) return inflight.get(key);

    var p = (rec.pk ? fetchMedia(rec.pk) : Promise.reject(new Error("no pk")))
      .catch(function () { return { video: "", image: "" }; })
      .then(function (m) {
        return { video: m.video || rec.dl || "", image: m.image || rec.img || "" };
      });

    inflight.set(key, p);
    p.then(function () { inflight["delete"](key); }, function () { inflight["delete"](key); });
    return p;
  }

  function dlFailed(btn) {
    btn.classList.remove("busy");
    btn.classList.add("bad");
    btn.title = gf("dlUnavailable", "Video link unavailable. Reload the page and try again.");
    setTimeout(function () { btn.classList.remove("bad"); btn.title = gf("dlGeneric", "Download"); }, 4000);
  }

  function paintDl(cell, d) {
    if (cell.querySelector(":scope > .tig-dl")) return;
    if (!d.dl && !d.img && !d.pk) return;
    var btn = document.createElement("button");
    btn.className = "tig-dl";
    btn.type = "button";
    btn.title = g("dlGeneric");
    btn.innerHTML = ICON.dl;
    btn.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      if (btn.classList.contains("busy")) return;

      var code = cellCode(cell); var dd = code && data.get(code); if (!dd) return;
      var isVideoPost = dd.mt === 2 || dd.pt === "clips";

      btn.classList.remove("bad");
      btn.classList.add("busy");

      resolveMedia(dd).then(function (m) {
        var url = "", ext = "";

        // A video wins whenever one exists - that also covers carousels that
        // mix photos and clips.
        if (m.video) { url = m.video; ext = ".mp4"; }
        else if (isVideoPost) {
          // Handing back a .jpg here is what made this look like it worked
          // while doing the wrong thing. Fail loudly instead.
          return dlFailed(btn);
        }
        else if (m.image) { url = m.image; ext = ".jpg"; }
        else return dlFailed(btn);

        try {
          chrome.runtime.sendMessage(
            { type: "TTS_IG_DOWNLOAD", url: url, filename: "ig_" + code + ext },
            function (res) {
              btn.classList.remove("busy");
              if (!res || !res.ok) dlFailed(btn);
            }
          );
        } catch (err) { dlFailed(btn); }
      }, function () { dlFailed(btn); });
    });
    cell.appendChild(btn);
  }

  function decorate() {
    var g = gridParts(); if (!g) return;
    var cells = allCells(g.cont);
    var sinir = islenenSinir(cells.length);
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i]; var code = cellCode(cell);
      if (i >= sinir) { rm(cell, ".tig-badge"); rm(cell, ".tig-dl"); continue; }
      if (!code) continue;
      var d = data.get(code); if (!d) continue;
      ensureRel(cell);
      if (cfg.info) paintBadge(cell, d); else rm(cell, ".tig-badge");
      if (cfg.dl) paintDl(cell, d); else rm(cell, ".tig-dl");
    }
    sayiyiTazele();   // kaç gönderinin verisi geldiyse çubukta o yazsın
  }

  var raf = 0;
  function schedule() { cancelAnimationFrame(raf); raf = requestAnimationFrame(function () { med = FRX.medyanlar(data); sortGrid(); decorate(); }); }

  // grid değişimini izle (scroll'da yeni satırlar / sekme değişimi)
  var obs = new MutationObserver(function () { schedule(); });
  var observed = null;
  function observe() {
    var g = gridParts();
    if (g && observed !== g.cont) {
      if (observed) obs.disconnect();
      obs.observe(g.cont, { childList: true });
      observed = g.cont;
    }
  }

  // ---------- stiller ----------
  function injectStyle() {
    if (document.getElementById("tig-style")) return;
    var s = document.createElement("style");
    s.id = "tig-style";
    s.textContent =
      ".tig-badge{position:absolute;top:6px;left:6px;z-index:30;display:flex;flex-direction:column;gap:3px;" +
      "pointer-events:none;color:#fff;font:700 10px/1 -apple-system,'Segoe UI',Roboto,sans-serif;" +
      "letter-spacing:.2px;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}" +
      ".tig-badge .b-i{display:inline-flex;align-items:center;gap:5px;width:fit-content;padding:2px 7px;border-radius:7px;" +
      "background:rgba(20,22,30,.74);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);" +
      "border:1px solid rgba(255,255,255,.1);box-shadow:0 2px 6px rgba(0,0,0,.28)}" +
      ".tig-badge i{font-style:normal}" +
      ".tig-badge svg{width:11px;height:11px;flex:none;opacity:.95}" +
      ".tig-badge .b-p svg{color:#7eb0ff}.tig-badge .b-l svg{color:#ff8095}.tig-badge .b-c svg{color:#b89bff}" +
      ".tig-badge .b-x{color:#ffd0e6}.tig-badge .b-x.hot{background:linear-gradient(135deg,#ee2a7b,#6228d7);color:#fff;border-color:rgba(255,255,255,.25)}" +
      ".tig-dl{position:absolute;top:6px;right:6px;z-index:31;width:28px;height:28px;display:flex;align-items:center;" +
      "justify-content:center;padding:0;cursor:pointer;border-radius:8px;background:rgba(20,22,30,.74);color:#fff;" +
      "-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.12);" +
      "box-shadow:0 2px 6px rgba(0,0,0,.28);transition:.15s}" +
      ".tig-dl:hover{background:rgba(46,50,66,.95);transform:translateY(-1px)}" +
      ".tig-dl svg{width:15px;height:15px}.tig-dl.busy{opacity:.45;pointer-events:none}" +
      // A failed download used to be indistinguishable from a successful one.
      ".tig-dl.bad{background:rgba(220,38,38,.95);color:#fff}" +
      // toolbar
      "#tig-bar{display:flex;align-items:center;justify-content:center;gap:14px;width:100%;box-sizing:border-box;" +
      // Yanlardaki 104px IKON BLOGUNA AYRILMIS YER — dar pencerede ortadaki
      // icerik ikonlarin altina giriyordu (olculdu).
      "padding:13px 20px;margin:0 0 14px;flex-wrap:wrap;row-gap:12px;background:linear-gradient(90deg,#fff6fb,#f3f0ff);border-radius:14px;" +
      "border:1px solid #efe6f4;font:600 13px/1.2 -apple-system,'Segoe UI',sans-serif;color:#2b2b3a;position:relative}" +
      "#tig-bar b{background:linear-gradient(135deg,#f9ce34,#ee2a7b,#6228d7);-webkit-background-clip:text;-webkit-text-fill-color:transparent}" +
      "#tig-bar select{appearance:none;-webkit-appearance:none;cursor:pointer;padding:7px 30px 7px 14px;border:none;" +
      "border-radius:20px;background:#f0e6f7;color:#3a1f55;font:inherit;font-weight:700;" +
      "background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%233a1f55' stroke-width='3'><path d='M6 9l6 6 6-6'/></svg>\");" +
      "background-repeat:no-repeat;background-position:right 12px center}" +
      "#tig-bar select:hover{background-color:#e7d8f2}" +
      // İki ikon oldu: tek ikonu sağa mutlak konumlamak artık üst üste
      // bindiriyordu, ikisi de bir kapsayıcıya alındı.
      "#tig-bar .tig-icons{position:static;margin-left:auto;display:flex;gap:14px;align-items:center}" +
      "#tig-bar .tig-ic.locked::after{content:\"\";width:12px;height:12px;margin-left:-1px;flex:none;" +
      "background:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23e2b455'><path d='M3 18 2 7l5 4 5-7 5 7 5-4-1 11H3zm0 2h18v2H3z'/></svg>\") center/contain no-repeat}" +
      "#tig-bar .tig-filter{max-width:190px;text-overflow:ellipsis}" +
      "#tig-bar .tig-note{display:inline-flex;align-items:center;gap:10px;flex:0 1 auto;min-width:0;font-weight:600;font-size:12.5px;color:#7a4b00}" +
      "#tig-bar .tig-unlock{cursor:pointer;border:0;border-radius:14px;padding:7px 14px;font:inherit;font-weight:700;color:#241a05;background:linear-gradient(135deg,#e9bf5c,#c99532)}" +
      "#tig-bar .tig-note[hidden]{display:none}" +
      "#tig-bar.dark .tig-note{color:#e2b455}" +
      "#tig-bar .tig-ic{cursor:pointer;color:#ee2a7b;width:22px;height:22px;display:flex;" +
      "align-items:center;justify-content:center;border:none;background:none;padding:0}" +
      "#tig-bar .tig-ic.on{color:#6228d7}#tig-bar .tig-ic svg{width:20px;height:20px}" +
      // Dışa aktaracak veri yokken kısa süre yanan uyarı rengi. `on`dan ayrı
      // renk: o "otomatik kaydırma açık" demek, bu ise bir uyarı.
      "#tig-bar .tig-ic.warn{color:#e8a33d}" +
      // Etiketli ikon (CSV): sabit 22px genişlik yazıya yetmiyor.
      "#tig-bar .tig-ic.lbl{width:auto;gap:5px;padding:0 2px;font:700 12px/1 inherit}" +
      // Kaç öğenin ölçüldüğü — dışa aktarmanın indireceğiyle aynı sayı.
      "#tig-bar b,#tig-bar select{flex:none}" +
      // Yer kalmazsa KISALAN tek oge sayac olsun.
      "#tig-bar .tig-count{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;" +
      "white-space:nowrap;color:#6b6b80;font-weight:600;font-size:12.5px}" +
      /* --- karanlık tema ---
         Instagram karanlık modu yaygın; açık pembe şerit siyah sayfada
         yapıştırılmış duruyordu. Tema sayfanın kendi arka planından
         okunuyor, işaretleme değişse de tutar. */
      "#tig-bar.dark{background:linear-gradient(90deg,#17131c,#141320);color:#e9e9f2;border-color:#2b2436}" +
      "#tig-bar.dark .tig-count{color:#8c8ca1}" +
      "#tig-bar.dark select{background-color:#292134;color:#ece4f5;" +
      "background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23ece4f5' stroke-width='3'><path d='M6 9l6 6 6-6'/></svg>\")}" +
      "#tig-bar.dark select:hover{background-color:#352a44}";
    document.documentElement.appendChild(s);
  }

  // ---------- hepsini yükle (Premium): ortak parça ilerleme kartını çizer ----------
  function toggleAuto(btn) {
    FRX.hepsiniYukle({
      say: function () { var gp = gridParts(); return gp ? allCells(gp.cont).length : 0; },
      bitince: function () { btn.classList.remove("on"); }
    });
    if (FRX.yukleniyor()) btn.classList.add("on"); else btn.classList.remove("on");
  }

  // ---------- toolbar ----------
  function mkSelect(opts, cur, cls, onCh) {
    var sel = document.createElement("select");
    sel.className = cls;
    opts.forEach(function (o) {
      var op = document.createElement("option");
      op.value = o.v; op.textContent = o.t;
      if (o.v === cur) op.selected = true;
      sel.appendChild(op);
    });
    sel.addEventListener("change", function () { onCh(sel.value); });
    return sel;
  }
  function buildBar() {
    var bar = document.createElement("div");
    bar.id = "tig-bar";
    var b = document.createElement("b"); b.textContent = g("toolbarSort"); bar.appendChild(b);
    bar.appendChild(mkSelect(FIELDS, cfg.field, "tig-field", function (v) { cfg.field = v; saveCfg(); schedule(); }));
    bar.appendChild(mkSelect([{ v: "desc", t: g("dirDesc") }, { v: "asc", t: g("dirAsc") }], cfg.dir, "tig-dir",
      function (v) { cfg.dir = v; saveCfg(); schedule(); }));
    var zl = document.createElement("b"); zl.className = "tig-flbl"; zl.textContent = g("frxFilter"); bar.appendChild(zl);
    var zsel = mkSelect(FRX.suzgecSecenekleri(), cfg.filter, "tig-filter", function (v) {
      if (v !== "all" && !FRX.premium) {
        zsel.value = cfg.filter || "all";
        FRX.premiumKutusu("frxPremFilter");
        return;
      }
      cfg.filter = v; saveCfg(); schedule();
    });
    bar.appendChild(zsel);

    var cnt = document.createElement("span");
    cnt.className = "tig-count";
    bar.appendChild(cnt);

    // Ücretsiz önizleme notu: yalnız sınırın ötesinde gönderi varsa görünür.
    var nt = document.createElement("span");
    nt.className = "tig-note";
    nt.hidden = true;
    var nty = document.createElement("span");
    nty.textContent = g("frxIgFree", String(FRX.UCRETSIZ_IG_SINIR));
    var ntb = document.createElement("button");
    ntb.type = "button";
    ntb.className = "tig-unlock";
    ntb.textContent = g("frxIgUnlock");
    ntb.addEventListener("click", function () { FRX.premiumKutusu("frxPremIg", String(FRX.UCRETSIZ_IG_SINIR)); });
    nt.appendChild(nty); nt.appendChild(ntb);
    bar.appendChild(nt);

    var icons = document.createElement("div");
    icons.className = "tig-icons";

    var ic = mkIcon(g("frxLoadAllTitle"),
      '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      function () { toggleAuto(ic); }, g("frxLoadAll"));
    ic.classList.add("tig-load");
    if (!FRX.premium) ic.classList.add("locked");
    icons.appendChild(ic);

    // CSV dışa aktarma — önce hepsini yükle, sonra indir; sıra bu.
    // Yazısız ikon keşfedilmiyordu; "CSV" 57 dilde aynı yazıldığı için
    // görünen etiket çeviri istemiyor, ipucu yine çevrili.
    icons.appendChild(mkIcon(g("toolbarExport"),
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
      function (b) { disaAktar(b); }, "CSV"));

    bar.appendChild(icons);
    return bar;
  }

  function mkIcon(title, svgPath, onClick, label) {
    var b = document.createElement("button");
    b.className = "tig-ic" + (label ? " lbl" : "");
    b.type = "button";
    b.title = title;
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + svgPath + "</svg>" +
      (label ? "<span>" + label + "</span>" : "");
    b.addEventListener("click", function () { onClick(b); });
    return b;
  }

  /* Sayfanın temasını KENDİ arka planından okur — Instagram'ın tema
     işaretlemesine bağlanmıyoruz, o değişebilir; parlaklık değişmez. */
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

  /* Ölçülmüş gönderi sayısı — dışa aktarmanın indireceğiyle AYNI sayı. */
  function sayiyiTazele() {
    var bar = document.getElementById("tig-bar");
    if (!bar) return;
    var el = bar.querySelector(".tig-count");
    if (!el) return;
    var gp = gridParts();
    var n = 0;
    if (gp) {
      var cells = allCells(gp.cont);
      var sinir = islenenSinir(cells.length);
      for (var i = 0; i < sinir; i++) {
        var code = cellCode(cells[i]);
        if (code && data.get(code)) n++;
      }
      var nt = bar.querySelector(".tig-note");
      if (nt) nt.hidden = FRX.premium || cells.length <= FRX.UCRETSIZ_IG_SINIR;
    }
    // Dar pencerede metin kısalıyor (… ile); tam hâli title'da kalıyor.
    el.textContent = el.title = n ? g("countPosts", String(n)) : "";
  }

  function uyar(btn) {
    var eski = btn.title;
    btn.title = g("csvNoData");
    btn.classList.add("warn");
    setTimeout(function () { btn.classList.remove("warn"); btn.title = eski; }, 1800);
  }

  /* Ekranda görünen sırayla dışa aktarır. Verisi olmayan hücre yazılmaz.
     Bağlantı koddan kuruluyor: gönderi adresi her zaman /p/<code>/. */
  var MEDYA = { 1: "photo", 2: "video", 8: "carousel" };

  function disaAktar(btn) {
    var gp = gridParts();
    var hepsi = gp ? allCells(gp.cont) : [];
    var hucreler = FRCsv.gorunenSira(hepsi.slice(0, islenenSinir(hepsi.length)));

    var basliklar = ["#", "URL", "Type", "Likes", "Comments", "Views", "Upload date"];
    var satirlar = [];

    for (var i = 0; i < hucreler.length; i++) {
      if (hucreler[i].style.display === "none") continue;   // süzgeçle saklanan dosyaya girmez
      var code = cellCode(hucreler[i]);
      var d = code && data.get(code);
      if (!d) continue;

      var tur = d.pt === "clips" ? "reel" : (MEDYA[d.mt] || "");
      satirlar.push([
        satirlar.length + 1,
        "https://www.instagram.com/p/" + code + "/",
        tur, d.l, d.c, d.p, FRCsv.tarih(d.m)
      ]);
    }

    if (!satirlar.length) return uyar(btn);
    FRCsv.kaydet(FRCsv.dosyaAdi("feedrank-instagram"), FRCsv.metin(basliklar, satirlar),
      function (ok) { if (!ok) uyar(btn); });
  }

  function placeBar() {
    var g = gridParts(); if (!g) return;
    var bar = document.getElementById("tig-bar");
    if (cfg.toolbar) {
      if (!bar) bar = buildBar();
      // Her yerleştirmede yeniden okunuyor: kullanıcı temayı açıkken
      // değiştirebilir, tek seferlik karar yanlış kalır.
      bar.classList.toggle("dark", karanlikMi());
      if (bar.nextElementSibling !== g.cont) g.cont.parentNode.insertBefore(bar, g.cont);
    } else if (bar) { bar.remove(); }
  }

  // ---------- ana döngü ----------
  var authed = false;

  /* ⚠ INSTAGRAM TARAFININ TAMAMI PREMIUM (bölüşüm rakiple birebir:
     TikTok bedava, Instagram ücretli).

     Kapı BURADA, popup'ta değil. Popup'taki örtü yalnızca ayarı
     DEĞİŞTİRMEYİ engelliyor; zaten kayıtlı olan bir ayarı durduramaz.
     Mevcut kullanıcıların Instagram ayarları açık olduğu için görsel
     kilit tek başına hiçbir şey yapmazdı. */
  var premium = false;
  function igCleanup() {
    var bar = document.getElementById("tig-bar"); if (bar) bar.remove();
    var els = document.querySelectorAll(".tig-badge,.tig-dl");
    for (var i = 0; i < els.length; i++) els[i].remove();
    var g = gridParts(); if (g && g.cont.dataset.tigGrid) resetGrid(g.cont);
  }
  function tick() {
    if (!document.querySelector("main")) return;
    injectStyle();
    if (!authed) { igCleanup(); return; }   // giriş yoksa eklenti çalışmaz
    // Grid yoksa (ana sayfa, reels feed, tek-post modalı, DM...) temizle.
    if (!gridParts()) {
      var bar = document.getElementById("tig-bar");
      if (bar) bar.remove();
      return;
    }
    placeBar();
    observe();
    schedule();
  }

  function applyAll() {
    var bar = document.getElementById("tig-bar");
    if (bar) {
      var f = bar.querySelector(".tig-field"); if (f) f.value = cfg.field;
      var d = bar.querySelector(".tig-dir"); if (d) d.value = cfg.dir;
      var zs = bar.querySelector(".tig-filter");
      if (zs) {
        var sec = FRX.suzgecSecenekleri();
        for (var i = 0; i < zs.options.length && i < sec.length; i++) zs.options[i].textContent = sec[i].t;
        zs.value = FRX.etkinSuzgec(cfg.filter);
      }
      var lb = bar.querySelector(".tig-load");
      if (lb) lb.classList.toggle("locked", !FRX.premium);
    }
    tick();
  }

  try {
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area !== "local") return;
      if (ch.auth_token) {
        authed = !!ch.auth_token.newValue;
        if (authed) tick(); else igCleanup();
      }
      // Ödeme biter bitmez açılsın: popup üyeliği tazeleyip buraya yazıyor,
      // kullanıcıdan sayfayı yenilemesini beklemiyoruz.
      if (ch.membership) {
        premium = !!(ch.membership.newValue && String(ch.membership.newValue.turu).toLowerCase() === "premium");
        applyAll();
      }
      if (ch.tts && ch.tts.newValue && ch.tts.newValue.instagram) {
        var v = ch.tts.newValue.instagram;
        for (var k in v) cfg[k] = v[k];
        applyAll();
      }
    });
  } catch (e) {}

  /* Ödeme sayfası bir WEB sayfası; bittiğinde eklentiye haber veren bir yol
     yok. Üyelik yalnız popup açılınca sunucudan tazeleniyordu — parayı ödeyip
     doğruca Instagram'a dönen kullanıcı kilidi açık görmüyordu ve haklı olarak
     "ödedim, çalışmıyor" diyordu.

     Burada sayfa başına BİR kez sunucuya soruyoruz. Zaten premium olanı
     rahatsız etmiyor; depo değişirse onChanged kilidi anında açıyor. */
  var SORGU_ARASI = 120000;   // 2 dk: her sayfa yüklemesinde sunucuyu dövmesin
  function uyeligiTazele() {
    if (!authed || premium) return;
    try {
      chrome.storage.local.get(["uyelikSonSorgu"], function (r) {
        var son = (r && r.uyelikSonSorgu) || 0;
        if (Date.now() - son < SORGU_ARASI) return;
        chrome.storage.local.set({ uyelikSonSorgu: Date.now() });
        chrome.runtime.sendMessage({ action: "checkLoginStatus" }, function () { void chrome.runtime.lastError; });
      });
    } catch (e) {}
  }

  function init() {
    if (!document.body) { return requestAnimationFrame(init); }
    try {
      FRX.hazir(function () {
        authed = FRX.authed;
        premium = FRX.premium;
        loadCfg(function () { FRX.stil(); tick(); });
        uyeligiTazele();
      });
      FRX.degisince(function () { authed = FRX.authed; premium = FRX.premium; applyAll(); });
    } catch (e) { loadCfg(function () { tick(); }); }
    setInterval(tick, 1000);
  }
  init();
})();
