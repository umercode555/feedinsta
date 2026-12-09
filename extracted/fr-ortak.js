/* ==========================================================================
   FeedRank — iki platformun ortak sayfa-içi parçası (izole dünya)

   content.js (TikTok) ve content-ig.js (Instagram) AYNI izole `window`u
   paylaşır; csv.js gibi bu dosya da onlardan ÖNCE yüklenir ve `window.FRX`
   olarak tek tanım verir. İkisinde de kopya yok.

   İçerik:
     - Üyelik durumu (depodan, canlı): FRX.premium / FRX.authed
     - "Kaç kat" hesabı: bir gönderi, profildeki tipik (medyan) gönderinin
       kaç katı. Aynı ölçüt grubunda hesaplanır (izlenme grubu / beğeni grubu).
     - Süzgeç: tümü | en iyiler (2 kat ve üstü) | son 7/30/90 gün.
       Tümü dışındakiler PREMIUM; kapı etki noktasında (FRX.etkinSuzgec),
       seçim kutusunu gizlemek kapı değildir.
     - "Hepsini yükle": otomatik kaydırma + canlı ilerleme kartı + Durdur.
     - Premium'a özel kutu (SweetAlert tarzı, kütüphanesiz).
   ⚠ Premium kararı SUNUCUDA doğrulanmıyor (kabul edilmiş sınır, bkz.
     uyelik-odeme.md bölüm 4): depodaki `membership.turu` popup açılışında
     sunucudan tazelenir.
   ========================================================================== */
(function (w) {
  'use strict';

  var SUZGEC_SIRASI = ['all', 'top', '7', '30', '90'];
  var KAT_ESIGI = 2;            // "en iyiler" ve vurgulu rozet eşiği
  var KAT_GOSTER = 1.5;         // bunun altındaki gönderide rozet çıkmaz (sıradan gönderiyi süslemek gürültü)
  var UCRETSIZ_IG_SINIR = 25;   // Instagram'da ücretsiz önizleme: ilk 25 gönderi

  function g(key, subs) {
    try { return chrome.i18n.getMessage(key, subs) || key; } catch (e) { return key; }
  }

  var FRX = { authed: false, premium: false, UCRETSIZ_IG_SINIR: UCRETSIZ_IG_SINIR, KAT_ESIGI: KAT_ESIGI, KAT_GOSTER: KAT_GOSTER };
  var dinleyen = [];

  /* ---------------------------------------------------------------- üyelik */
  function durumOku(r) {
    FRX.authed = !!(r && r.auth_token);
    FRX.premium = !!(r && r.membership && String(r.membership.turu).toLowerCase() === 'premium');
  }
  FRX.hazir = function (cb) {
    try {
      chrome.storage.local.get(['auth_token', 'membership'], function (r) { durumOku(r); cb && cb(); });
    } catch (e) { cb && cb(); }
  };
  FRX.degisince = function (fn) { dinleyen.push(fn); };
  try {
    chrome.storage.onChanged.addListener(function (ch, alan) {
      if (alan !== 'local' || !(ch.auth_token || ch.membership)) return;
      chrome.storage.local.get(['auth_token', 'membership'], function (r) {
        durumOku(r);
        for (var i = 0; i < dinleyen.length; i++) { try { dinleyen[i](); } catch (e) {} }
      });
    });
  } catch (e) {}

  /* ------------------------------------------------------------- kaç kat */
  /* Ölçüt grubu: izlenmesi bilinen gönderi 'p', yalnız beğenisi bilinen 'l'.
     Fotoğraf gönderisinin beğenisini video izlenmesiyle kıyaslamak anlamsız;
     bu yüzden her grubun KENDİ medyanı var. */
  function grup(k) {
    if (!k) return null;
    if (k.p != null) return { g: 'p', v: k.p };
    if (k.l != null) return { g: 'l', v: k.l };
    return null;
  }
  function medyan(dizi) {
    if (!dizi.length) return 0;
    var s = dizi.slice().sort(function (a, b) { return a - b; });
    var o = s.length >> 1;
    return s.length % 2 ? s[o] : (s[o - 1] + s[o]) / 2;
  }
  /* kayitlar: Map ya da dizi (her öğe {p,l,m...}). Dönen: {p: medyan, l: medyan} */
  FRX.medyanlar = function (kayitlar) {
    var p = [], l = [];
    var ekle = function (k) { var x = grup(k); if (x) (x.g === 'p' ? p : l).push(x.v); };
    if (kayitlar && typeof kayitlar.forEach === 'function') kayitlar.forEach(ekle);
    return { p: medyan(p), l: medyan(l), n: p.length + l.length };
  };
  /* Bir gönderinin kaç kat olduğu; hesaplanamıyorsa null.
     Medyan 0 ise (çoğu gönderi 0) oran anlamsız: null. En az 5 gönderi lazım,
     3 gönderilik profilde "4 kat" demek gürültüdür. */
  FRX.kat = function (k, med) {
    var x = grup(k);
    if (!x || !med || med.n < 5) return null;
    var m = med[x.g];
    if (!(m > 0)) return null;
    return x.v / m;
  };
  FRX.katYaz = function (kat) {
    if (kat == null) return '';
    return (kat >= 10 ? Math.round(kat) : Math.round(kat * 10) / 10) + '×';
  };

  /* ---------------------------------------------------------------- süzgeç */
  FRX.suzgecSecenekleri = function () {
    var ek = function (anahtar, premiumMu) {
      var t = g(anahtar);
      return premiumMu && !FRX.premium ? g('frxPremiumOpt', t) : t;
    };
    return [
      { v: 'all', t: g('frxFilterAll') },
      { v: 'top', t: ek('frxFilterTop', true) },
      { v: '7', t: ek('frxFilter7', true) },
      { v: '30', t: ek('frxFilter30', true) },
      { v: '90', t: ek('frxFilter90', true) }
    ];
  };
  /* Etki noktasındaki kapı: ücretsizde her zaman 'all'. */
  FRX.etkinSuzgec = function (secim) {
    if (!FRX.premium) return 'all';
    return SUZGEC_SIRASI.indexOf(secim) >= 0 ? secim : 'all';
  };
  /* Bu kayıt süzgeçten geçiyor mu? Verisi olmayan kayıt (tarih/kat bilinmiyor)
     SAKLANMAZ ama gizlenmez de: bilinmeyeni yok saymak kullanıcının
     gönderisini sebepsiz yere ortadan kaldırır. */
  FRX.gecer = function (k, suzgec, med) {
    if (suzgec === 'all') return true;
    if (suzgec === 'top') {
      var kat = FRX.kat(k, med);
      return kat == null ? true : kat >= KAT_ESIGI;
    }
    var gun = parseInt(suzgec, 10);
    if (!gun || !k || !k.m) return true;
    return k.m >= (Date.now() / 1000) - gun * 86400;
  };

  /* ------------------------------------------------------------------ stil */
  var STIL = [
    '.frx-ov{position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;',
    'background:rgba(8,10,18,.55);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);',
    'animation:frx-fade .18s ease both;font-family:"Inter Tight",system-ui,-apple-system,"Segoe UI",sans-serif}',
    '.frx-box{width:min(380px,calc(100vw - 32px));box-sizing:border-box;padding:26px 24px 22px;border-radius:18px;',
    'background:#15161d;color:#eceef6;border:1px solid rgba(255,255,255,.1);text-align:center;',
    'box-shadow:0 24px 60px rgba(0,0,0,.5);animation:frx-pop .34s cubic-bezier(.2,1.3,.4,1) both}',
    '.frx-ic{width:60px;height:60px;margin:0 auto 14px;border-radius:50%;display:flex;align-items:center;justify-content:center;',
    'background:linear-gradient(135deg,#2a2210,#3a2e12);border:2px solid #e2b455;color:#f2c45f;',
    'box-shadow:0 0 0 6px rgba(226,180,85,.1)}',
    '.frx-ic svg{width:28px;height:28px}',
    '.frx-box .frx-t{margin:0 0 6px!important;font-size:19px!important;font-weight:700!important;letter-spacing:-.2px!important;color:#f3f4fa!important;',
    'font-family:inherit!important;line-height:1.25!important;text-transform:none!important}',
    '.frx-box .frx-p{margin:0 0 16px!important;font-size:14px!important;line-height:1.45!important;color:#a9adc2!important}',
    /* aylık / yıllık kartlar */
    '.frx-plans{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 16px;text-align:start}',
    '.frx-plan{position:relative;display:flex;flex-direction:column;gap:3px;min-width:0;cursor:pointer;box-sizing:border-box;',
    'padding:11px 12px;border:1.5px solid rgba(255,255,255,.12);border-radius:13px;background:#1b1c26;color:#eceef6;',
    'font-family:inherit;text-align:start;transition:border-color .15s,background .15s,box-shadow .15s,transform .15s}',
    '.frx-plan:hover{transform:translateY(-1px);border-color:rgba(226,180,85,.55)}',
    '.frx-plan[aria-checked="true"]{border-color:#e2b455;background:rgba(226,180,85,.1);box-shadow:0 0 0 3px rgba(226,180,85,.16)}',
    '.frx-plan.soon{cursor:default;border-style:dashed;opacity:.8}.frx-plan.soon:hover{transform:none;border-color:rgba(255,255,255,.12)}',
    '.frx-ph{display:flex;align-items:center;justify-content:space-between;gap:6px}',
    '.frx-pn{font-size:11px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;color:#a9adc2}',
    '.frx-po{flex:none;padding:2px 7px;border-radius:999px;background:linear-gradient(135deg,#e9bf5c,#c99532);color:#241a05;font-size:10px;font-weight:700;white-space:nowrap}',
    '.frx-pp{font-size:20px;font-weight:700;letter-spacing:-.02em;line-height:1.15;color:#fff}',
    '.frx-pp.s{font-size:15px;color:#a9adc2;padding:3px 0}',
    '.frx-ps{min-height:15px;font-size:11.5px;line-height:1.3;color:#a9adc2}',
    '.frx-plan.bone{min-height:78px}.frx-plan.bone i{display:block;height:12px;border-radius:7px;background:rgba(255,255,255,.09);animation:frx-pulse 1.1s ease-in-out infinite}',
    '.frx-plan.bone i:nth-child(2){height:20px;width:75%}.frx-plan.bone i:first-child{width:50%}',
    '@keyframes frx-pulse{50%{opacity:.4}}',
    '.frx-b:disabled{opacity:.45;cursor:default;transform:none}',
    '.frx-row{display:flex;gap:10px}',
    '.frx-b{flex:1;cursor:pointer;border:0;border-radius:11px;padding:11px 12px;font-weight:600;font-size:14px;line-height:1.2;',
    'font-family:inherit;transition:transform .15s,box-shadow .15s,background .15s}',
    '.frx-b:hover{transform:translateY(-1px)}.frx-b:active{transform:scale(.97)}',
    '.frx-go{background:linear-gradient(135deg,#e9bf5c,#c99532);color:#241a05;box-shadow:0 6px 16px rgba(201,149,50,.35)}',
    '.frx-no{background:#242636;color:#cfd2e4}',
    '@keyframes frx-fade{from{opacity:0}to{opacity:1}}',
    '@keyframes frx-pop{from{opacity:0;transform:translateY(10px) scale(.92)}to{opacity:1;transform:none}}',
    /* ilerleme kartı */
    '.frx-card{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483645;',
    'width:min(420px,calc(100vw - 24px));box-sizing:border-box;padding:14px 16px 14px;border-radius:16px;',
    'background:#15161d;color:#eceef6;border:1px solid rgba(255,255,255,.1);box-shadow:0 18px 44px rgba(0,0,0,.5);',
    'font-family:"Inter Tight",system-ui,-apple-system,"Segoe UI",sans-serif;animation:frx-up .3s ease both}',
    '@keyframes frx-up{from{opacity:0;transform:translate(-50%,14px)}to{opacity:1;transform:translate(-50%,0)}}',
    '.frx-top{display:flex;align-items:center;gap:12px}',
    '.frx-ring{flex:none;width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,255,255,.12);',
    'border-top-color:#2ad3c1;animation:frx-spin .9s linear infinite}',
    '.frx-card.done .frx-ring{animation:none;border-color:#2ad3c1;display:flex;align-items:center;justify-content:center}',
    '.frx-main{flex:1;min-width:0}',
    '.frx-h{font-size:14px;font-weight:700;margin:0 0 2px}',
    '.frx-s{font-size:12.5px;color:#a9adc2;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.frx-stop{flex:none;cursor:pointer;border:0;border-radius:10px;padding:8px 14px;background:#fe2c55;color:#fff;',
    'font-weight:700;font-size:13px;line-height:1;font-family:inherit}.frx-stop:hover{filter:brightness(1.1)}',
    '.frx-bar{position:relative;height:5px;margin-top:12px;border-radius:5px;background:rgba(255,255,255,.1);overflow:hidden}',
    '.frx-bar i{position:absolute;top:0;bottom:0;left:-40%;width:40%;border-radius:5px;',
    'background:linear-gradient(90deg,#2ad3c1,#fe2c55);animation:frx-slide 1.2s ease-in-out infinite}',
    '.frx-card.done .frx-bar i{left:0;width:100%;animation:none}',
    '@keyframes frx-slide{from{left:-40%}to{left:100%}}@keyframes frx-spin{to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion:reduce){.frx-ov,.frx-box,.frx-card,.frx-bar i,.frx-ring{animation:none!important}}'
  ].join('');

  FRX.stil = function () {
    if (document.getElementById('frx-style')) return;
    var s = document.createElement('style');
    s.id = 'frx-style';
    s.textContent = STIL;
    (document.head || document.documentElement).appendChild(s);
  };

  var TAC = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 18 2 7l5 4 5-7 5 7 5-4-1 11H3zm0 2h18v2H3z"/></svg>';
  var TIK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17.5 19 7"/></svg>';

  function dugme(sinif, yazi, tikla) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'frx-b ' + sinif;
    b.textContent = yazi;
    b.addEventListener('click', tikla);
    return b;
  }

  /* ------------------------------------------------------- premium kutusu */
  FRX.premiumKutusu = function (anahtar, ek) {
    FRX.stil();
    if (document.getElementById('frx-ov')) return;
    var ov = document.createElement('div');
    ov.id = 'frx-ov';
    ov.className = 'frx-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    var kutu = document.createElement('div');
    kutu.className = 'frx-box';
    var ic = document.createElement('div');
    ic.className = 'frx-ic';
    ic.innerHTML = TAC;   // sabit, kendi SVG'miz
    var t = document.createElement('h3');
    t.className = 'frx-t';
    t.textContent = g('frxPremTitle');
    var p = document.createElement('p');
    p.className = 'frx-p';
    p.textContent = g(anahtar || 'frxPremBody', ek);
    var satir = document.createElement('div');
    satir.className = 'frx-row';
    var secili = 'yearly';
    var planlar = document.createElement('div');
    planlar.className = 'frx-plans';
    var git;
    var para = function (v) { return '$' + (Math.round(v * 100) / 100).toFixed(2); };
    var metin = function (sinif, yazi) { var e = document.createElement('span'); e.className = sinif; e.textContent = yazi; return e; };
    var iskelet = function () {
      var c = document.createElement('div');
      c.className = 'frx-plan bone';
      c.appendChild(document.createElement('i')); c.appendChild(document.createElement('i')); c.appendChild(document.createElement('i'));
      return c;
    };
    var kart = function (id, ad, buyuk, kucuk, rozet, yakinda) {
      var c = document.createElement(yakinda ? 'div' : 'button');
      if (!yakinda) c.type = 'button';
      c.className = 'frx-plan' + (yakinda ? ' soon' : '');
      c.dataset.plan = id;
      var bas = document.createElement('span');
      bas.className = 'frx-ph';
      bas.appendChild(metin('frx-pn', ad));
      if (rozet) bas.appendChild(metin('frx-po', rozet));
      c.appendChild(bas);
      c.appendChild(metin('frx-pp' + (yakinda ? ' s' : ''), buyuk));
      c.appendChild(metin('frx-ps', kucuk || ''));
      if (!yakinda) {
        c.setAttribute('role', 'radio');
        c.addEventListener('click', function () { secili = id; isaretle(); });
      }
      return c;
    };
    var isaretle = function () {
      var hepsi = planlar.querySelectorAll('button.frx-plan');
      for (var i = 0; i < hepsi.length; i++) hepsi[i].setAttribute('aria-checked', hepsi[i].dataset.plan === secili ? 'true' : 'false');
    };
    var kapat = function () { ov.remove(); document.removeEventListener('keydown', esc, true); };
    var esc = function (e) { if (e.key === 'Escape') kapat(); };
    document.addEventListener('keydown', esc, true);
    satir.appendChild(dugme('frx-no', g('frxPremLater'), kapat));
    git = dugme('frx-go', g('frxPremGo'), function () {
      try {
        chrome.runtime.sendMessage({ action: 'openPlan', plan: secili }, function (r) {
          void chrome.runtime.lastError;
          if (r && r.ok === false) { p.textContent = g('frxPremSignIn'); return; }
          kapat();
        });
      } catch (e) { kapat(); }
    });
    satir.appendChild(git);
    planlar.appendChild(iskelet()); planlar.appendChild(iskelet());
    /* Fiyatlar arka plandan gelir (sayfa kendi başına istek atmaz).
       Fiyat yoksa kartlar "yakında" der ve ödeme düğmesi kapanır; ulaşılamazsa
       kartlar saklanır, düğme varsayılan planla çalışır. */
    try {
      chrome.runtime.sendMessage({ action: 'getPrices' }, function (r) {
        void chrome.runtime.lastError;
        if (!ov.isConnected) return;
        planlar.textContent = '';
        if (!r || !r.ok) { planlar.remove(); return; }
        if (!(r.monthly > 0 || r.yearly > 0)) {
          planlar.appendChild(kart('monthly', g('planMonthly'), g('planSoon'), '', '', true));
          planlar.appendChild(kart('yearly', g('planYearly'), g('planSoon'), '', '', true));
          git.disabled = true;
          return;
        }
        if (r.yearly > 0) {
          var ay = r.yearly / 12;
          var tasarruf = r.monthly > 0 ? Math.round((1 - ay / r.monthly) * 100) : 0;
          planlar.appendChild(kart('yearly', g('planYearly'), g('priceMonth', para(ay)), g('priceBilledYearly', para(r.yearly)),
            tasarruf > 0 ? g('planSave', String(tasarruf)) : '', false));
        }
        if (r.monthly > 0) planlar.appendChild(kart('monthly', g('planMonthly'), g('priceMonth', para(r.monthly)), '', '', false));
        planlar.className = 'frx-plans' + (planlar.children.length === 1 ? ' one' : '');
        if (planlar.children.length === 1) planlar.style.gridTemplateColumns = '1fr';
        secili = r.yearly > 0 ? 'yearly' : 'monthly';
        isaretle();
      });
    } catch (e) { planlar.remove(); }
    kutu.appendChild(ic); kutu.appendChild(t); kutu.appendChild(p); kutu.appendChild(planlar); kutu.appendChild(satir);
    ov.appendChild(kutu);
    ov.addEventListener('click', function (e) { if (e.target === ov) kapat(); });
    document.documentElement.appendChild(ov);
  };

  /* ------------------------------------------------------ hepsini yükle */
  /* secenek: { say: () => kaç gönderi yüklendi, basla?: () => void } .
     Premium değilse kutu açar, false döner. Çalışıyorsa durdurur (aç/kapa). */
  var yukleme = null;
  FRX.yukleniyor = function () { return !!yukleme; };
  FRX.hepsiniYukle = function (secenek) {
    if (yukleme) { yukleme.durdur(); return true; }
    if (!FRX.premium) { FRX.premiumKutusu('frxPremLoadAll'); return false; }
    FRX.stil();

    var card = document.createElement('div');
    card.className = 'frx-card';
    card.setAttribute('role', 'status');
    card.innerHTML =
      '<div class="frx-top"><div class="frx-ring"></div><div class="frx-main"><p class="frx-h"></p><div class="frx-s"></div></div></div>' +
      '<div class="frx-bar"><i></i></div>';
    var halka = card.querySelector('.frx-ring');
    var baslik = card.querySelector('.frx-h');
    var alt = card.querySelector('.frx-s');
    var dur = document.createElement('button');
    dur.type = 'button';
    dur.className = 'frx-stop';
    dur.textContent = g('frxStop');
    card.querySelector('.frx-top').appendChild(dur);
    document.documentElement.appendChild(card);

    var t0 = Date.now(), bos = 0, sonYuk = 0, sonSay = -1, zaman = null, bitti = false;
    var sure = function () {
      var sn = Math.floor((Date.now() - t0) / 1000);
      return Math.floor(sn / 60) + ':' + (sn % 60 < 10 ? '0' : '') + (sn % 60);
    };
    baslik.textContent = g('frxLoading');

    function kapat(sebep) {
      if (bitti) return;
      bitti = true;
      clearInterval(zaman);
      var n = secenek.say();
      if (sebep === 'bitti') {
        card.classList.add('done');
        halka.innerHTML = TIK;
        halka.style.color = '#2ad3c1';
        baslik.textContent = g('frxLoaded', String(n));
        alt.textContent = g('frxLoadedHint');
        dur.remove();
        try { window.scrollTo(0, 0); } catch (e) {}
        setTimeout(function () { card.remove(); }, 4500);
      } else {
        card.remove();
      }
      yukleme = null;
      if (secenek.bitince) { try { secenek.bitince(sebep, n); } catch (e) {} }
    }
    dur.addEventListener('click', function () { kapat('durdu'); });
    yukleme = { durdur: function () { kapat('durdu'); } };

    zaman = setInterval(function () {
      var h = document.documentElement.scrollHeight;
      window.scrollTo(0, h);
      var n = secenek.say();
      alt.textContent = g('frxCounter', [String(n), sure()]);
      /* Ne sayfa uzadı ne yeni gönderi geldi: ~3 sn üst üste → son. */
      if (h === sonYuk && n === sonSay) { if (++bos >= 9) kapat('bitti'); }
      else { bos = 0; sonYuk = h; sonSay = n; }
    }, 350);
    return true;
  };

  w.FRX = FRX;
})(window);
