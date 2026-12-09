// inject-ig.js — Instagram, MAIN world, document_start.
// IG post verisini iki kaynaktan NON-INVASIVE yakalar:
//   1) fetch/XHR  -> /graphql/query, /api/v1/...  (sonraki sayfalar)
//   2) JSON.parse -> SSR ile gömülü ilk sayfa (fetch'le gelmez)
// Çıkardığı metrik+medya URL'lerini izole content-ig.js'e CustomEvent ile yollar.
(function () {
  "use strict";

  var EV = "TTS_IG";
  var _parse = JSON.parse;

  function num(v) { v = Number(v); return isNaN(v) ? 0 : v; }

  /* ⚠ ALAN YOKSA 0 DEĞİL null. Instagram aynı gönderiyi iki ayrı biçimde
     gönderiyor: birinde `view_count` var `taken_at` yok, diğerinde tersi.
     Eksiği 0 yazarsak sonra gelen paket öncekinin gerçek verisini siliyor —
     ölçüldü: bir dışa aktarmada 75/75 tarih boştu, diğerinde 48/48
     görüntülenme boştu, tam birbirinin tersi. null olunca `merge` atlıyor. */
  function say(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  function vidUrl(n) {
    if (n.video_versions && n.video_versions[0]) return n.video_versions[0].url;
    if (n.carousel_media) {
      for (var i = 0; i < n.carousel_media.length; i++) {
        var c = n.carousel_media[i];
        if (c.video_versions && c.video_versions[0]) return c.video_versions[0].url;
      }
    }
    return "";
  }
  function imgUrl(n) {
    if (n.image_versions2 && n.image_versions2.candidates && n.image_versions2.candidates[0])
      return n.image_versions2.candidates[0].url;
    if (n.carousel_media && n.carousel_media[0] && n.carousel_media[0].image_versions2 &&
        n.carousel_media[0].image_versions2.candidates)
      return n.carousel_media[0].image_versions2.candidates[0].url;
    return "";
  }

  // Instagram's numeric id. Sometimes it arrives as "<pk>_<ownerId>", so keep
  // only the part before the underscore. This is what lets the content script
  // re-resolve a media item later instead of trusting whatever the grid sent.
  function pkOf(n) {
    var raw = n.pk != null ? n.pk : (n.id != null ? n.id : "");
    return String(raw).split("_")[0];
  }

  function metrics(n) {
    return {
      code: String(n.code),
      pk: pkOf(n),
      l: say(n.like_count),
      c: say(n.comment_count),
      p: say(n.view_count != null ? n.view_count : n.play_count),
      m: say(n.taken_at),
      mt: n.media_type != null ? n.media_type : null,  // 1 foto, 2 video, 8 carousel
      pt: n.product_type || "",  // "clips" = reel
      dl: vidUrl(n),             // video indirme URL'si (varsa)
      img: imgUrl(n)             // foto/thumbnail URL'si
    };
  }

  function walk(o, d, acc, ctr) {
    if (!o || typeof o !== "object" || d > 10 || ctr.n > 6000) return;
    ctr.n++;
    if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) walk(o[i], d + 1, acc, ctr); return; }
    if (o.code && (o.like_count != null || o.comment_count != null || o.media_type != null)) {
      try { acc.push(metrics(o)); } catch (e) {}
    }
    for (var k in o) {
      if (k === "carousel_media") continue; // alt medyaları ayrı node sayma
      var v = o[k];
      if (v && typeof v === "object") walk(v, d + 1, acc, ctr);
    }
  }

  function collect(root) {
    var acc = [];
    walk(root, 0, acc, { n: 0 });
    if (acc.length) {
      try { window.dispatchEvent(new CustomEvent(EV, { detail: acc })); } catch (e) {}
    }
  }

  function fromText(t) {
    try {
      if (typeof t === "string" && t.indexOf("like_count") !== -1 && t.indexOf("\"code\"") !== -1) {
        collect(_parse(t));
      }
    } catch (e) {}
  }

  // 1) JSON.parse hook (SSR gömülü veri). Ucuz ön-filtre: string'de işaretler var mı.
  JSON.parse = function (str) {
    var out = _parse.apply(this, arguments);
    try {
      if (typeof str === "string" && str.length > 200 &&
          str.indexOf("like_count") !== -1 && str.indexOf("\"code\"") !== -1) {
        collect(out);
      }
    } catch (e) {}
    return out;
  };

  // 2) fetch hook (graphql/api — res.json() native parse kullanır, JSON.parse'a düşmez)
  var _fetch = window.fetch;
  window.fetch = function (input) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var p = _fetch.apply(this, arguments);
    if (url.indexOf("graphql") !== -1 || url.indexOf("/api/v1/") !== -1) {
      p.then(function (r) { try { r.clone().text().then(fromText); } catch (e) {} }).catch(function () {});
    }
    return p;
  };

  // 3) XHR hook (yedek)
  var _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { this.__u = u; return _open.apply(this, arguments); };
  var _send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    var x = this;
    if (x.__u && (String(x.__u).indexOf("graphql") !== -1 || String(x.__u).indexOf("/api/v1/") !== -1)) {
      x.addEventListener("load", function () { try { fromText(x.responseText); } catch (e) {} });
    }
    return _send.apply(this, arguments);
  };
})();
