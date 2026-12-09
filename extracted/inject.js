// inject.js — MAIN world (sayfanın kendi JS context'i), document_start.
// Görevi: TikTok'un /api/post/item_list/ fetch yanıtını NON-INVASIVE şekilde
// klonlayıp her videonun istatistiklerini çıkarmak ve izole content script'e
// CustomEvent ile yollamak. Yanıtın kendisine DOKUNMAZ — TikTok'un akışını
// bozmamak için (response.url/headers bağımlılıkları riskli). Asıl sıralama
// content.js'te güvenli DOM-reorder ile yapılır.
//
// Not: Yanıtı yeniden inşa edip React'e sıralı verme yöntemi de mümkün ama
// kırılgan; referans eklenti bu yüzden webpack interception kullanıyor. MVP'de
// kanıtlanmış DOM-reorder yolunu seçtik.
(function () {
  "use strict";

  // "item_list" içeren tüm akış endpoint'lerini yakala:
  // /api/post/item_list (profil), /api/explore/item_list (keşfet),
  // /api/prefetch/explore/item_list, /api/repost/item_list, arama vb.
  var API_MATCH = "item_list";
  var EV_STATS = "TTS_STATS"; // MAIN -> isolated

  /* İndirme tavanı — TAHMİN DEĞİL, ÖLÇÜM (28 Eki 2026).
     Baytlar eklentiye chrome.runtime.sendMessage ile gidiyor ve o uç
     64 MiB'ı aşan mesajı reddediyor ("Message exceeded maximum allowed size
     of 64MiB"). data: URL base64 olduğu için ham boyut 4/3 şişiyor, yani
     gerçek sınır ~48 MB. 45 MB'lık dosya uçtan uca indi (47.190.780 bayt),
     80 MB'lık istek daha gönderilirken reddedildi.
     Önceki 120 MB sayısı uydurmaydı: üstündeki her video önce tamamen
     indiriliyor, sonra sessizce çöpe gidiyordu. */
  var TAVAN = 45 * 1024 * 1024;

  function num(v) {
    v = Number(v);
    return isNaN(v) ? 0 : v;
  }

  /* ⚠ ALAN YOKSA 0 DEĞİL null.
     TikTok ve Instagram aynı gönderiyi birden fazla biçimde gönderiyor;
     birinde görüntülenme var tarih yok, diğerinde tersi. Eksik alanı 0
     yazarsak, sonra gelen paket öncekinin GERÇEK verisini siliyor — çünkü
     0 "sıfır" gibi görünüyor, "bilmiyorum" gibi değil. İki dışa aktarma
     dosyası bunu birebir ispatladı: biri tarihleri, diğeri görüntülenmeleri
     kaybetmişti. null olunca birleştirme adımı o alanı atlıyor. */
  function say(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  // En iyi video indirme URL'sini bul (playAddr; yoksa bitrateInfo varyantları).
  function videoUrl(it) {
    var v = it.video || {};
    if (typeof v.playAddr === "string" && v.playAddr) return v.playAddr;
    var bi = v.bitrateInfo;
    if (Array.isArray(bi)) {
      for (var i = 0; i < bi.length; i++) {
        var pa = bi[i] && bi[i].PlayAddr;
        if (pa && pa.UrlList && pa.UrlList.length) return pa.UrlList[pa.UrlList.length - 1];
      }
    }
    if (typeof v.downloadAddr === "string") return v.downloadAddr;
    return "";
  }

  function metrics(it) {
    var st = it.stats || it.statsV2 || {};
    return {
      id: String(it.id),
      p: say(st.playCount),       // görüntülenme
      l: say(st.diggCount),       // beğeni
      c: say(st.commentCount),    // yorum
      s: say(st.shareCount),      // paylaşım
      b: say(st.collectCount),    // kaydetme
      m: say(it.createTime),      // yüklenme zamanı (unix)
      d: it.video ? say(it.video.duration) : null, // süre (sn)
      dl: videoUrl(it)            // video indirme URL'si
    };
  }

  // İndirme isteği: izole content script URL'yi <html data-tts-dl> attribute'una
  // yazıp "TTS_DL" event'i yollar; biz MAIN world'de (sayfa kimlik bilgileriyle)
  // blob'u çekip <a download> ile indiririz. (Attribute köprüsü iki dünya arasında
  // CustomEvent detail'inden daha güvenilir.)
  window.addEventListener("TTS_DL", function () {
    var d = {};
    try { d = JSON.parse(document.documentElement.getAttribute("data-tts-dl") || "{}"); } catch (e) {}
    document.documentElement.removeAttribute("data-tts-dl");
    var url = d.url;
    if (!url) return;
    /* ⚠ BURADA YALNIZ BAYTLAR ÇEKİLİYOR, DOSYA YAZILMIYOR.
       İki şey birden ölçüldü (27 Eki 2026):
       1. `<a download>` SAYFANIN indirmesi sayılıyor. Chrome bir sekmede
          siteye tek otomatik indirme hakkı veriyor; ikincisinde çıkan izin
          balonu yanıtlanmazsa site için indirme KALICI olarak kapanıyor.
          Kullanıcının tarayıcısında tiktok.com tam olarak bu hâldeydi:
          sayfadan tetiklenen hiçbir indirme artık inmiyor, hata da vermiyor.
       2. Ham CDN adresini chrome.downloads'a vermek de çözmüyor: CDN
          isteğin kaynağına bakıyor, eklentinin isteği reddediliyor.
       Kalan tek yol: baytları SAYFA kimliğiyle burada çek (200 ölçüldü),
       eklentiye ver, dosyayı o yazsın. */
    fetch(url, { credentials: "include" })
      .then(function (r) {
        if (!r.ok) throw new Error("http " + r.status);
        /* Tavanı BAYTLARI ÇEKMEDEN uygula: Content-Length varsa burada
           kesiyoruz, yoksa aşağıdaki blob kontrolü yakalıyor. Aksi hâlde
           40 MB'lık bir videoyu baştan sona indirip sonra atıyorduk. */
        var uzunluk = Number(r.headers.get("content-length") || 0);
        if (uzunluk > TAVAN) throw new Error("cok buyuk");
        return r.blob();
      })
      .then(function (blob) {
        if (blob.size > TAVAN) throw new Error("cok buyuk");
        return new Promise(function (coz, red) {
          var fr = new FileReader();
          fr.onload = function () { coz(fr.result); };
          fr.onerror = function () { red(fr.error || new Error("okunamadi")); };
          fr.readAsDataURL(blob);
        });
      })
      .then(function (dataUrl) {
        window.dispatchEvent(new CustomEvent("TTS_DL_OK", { detail: { id: d.name || "", data: dataUrl } }));
      })
      .catch(function () {
        document.documentElement.setAttribute("data-tts-dl-fail", d.name || "");
        window.dispatchEvent(new CustomEvent("TTS_DL_FAIL"));
      });
  });

  function handle(text) {
    try {
      var data = JSON.parse(text);
      // TikTok akış yanıtlarında dizi genelde itemList; bazı uçlarda items.
      var list = (data && (data.itemList || data.items)) || null;
      if (Array.isArray(list) && list.length) {
        var out = [];
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          if (it && it.id) out.push(metrics(it));
        }
        if (out.length) {
          window.dispatchEvent(new CustomEvent(EV_STATS, { detail: out }));
        }
      }
    } catch (e) {}
  }

  // fetch hook (TikTok web item_list çağrılarını fetch ile yapıyor)
  var _fetch = window.fetch;
  window.fetch = function (input) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var p = _fetch.apply(this, arguments);
    if (url.indexOf(API_MATCH) !== -1) {
      p.then(function (res) {
        try { res.clone().text().then(handle); } catch (e) {}
      }).catch(function () {});
    }
    return p;
  };

  // XHR hook (yedek — bazı çağrılar XHR ile gelebilir)
  var _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__tts_url = url;
    return _open.apply(this, arguments);
  };
  var _send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    if (xhr.__tts_url && String(xhr.__tts_url).indexOf(API_MATCH) !== -1) {
      xhr.addEventListener("load", function () {
        try { handle(xhr.responseText); } catch (e) {}
      });
    }
    return _send.apply(this, arguments);
  };
})();
