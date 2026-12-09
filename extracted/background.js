// background.js — service worker.

// Eklenti kaldırılınca geri-bildirim sayfasına yönlendir (addonschrome.com).
chrome.runtime.onInstalled.addListener(function (details) {
  try {
    chrome.runtime.setUninstallURL(
      "https://www.addonschrome.com/uninstall-feedback.html?id=" + chrome.runtime.id
    );
  } catch (e) {}

  // İlk kurulumda (güncellemede DEĞİL) karşılama/kurulum sayfasını aç.
  if (details && details.reason === "install") {
    try {
      chrome.tabs.create({
        url: "https://www.addonschrome.com/extensions/feedrank-instagram-tiktok-feed-sorter.html"
      });
    } catch (e) {}
  }
});

// ==================== GİRİŞ (Google OAuth) ====================
// launchWebAuthFlow ile token alınır → tüm Chromium tarayıcılarda çalışır
// (Chrome, Brave, Edge, Opera, Vivaldi).
var CLIENT_ID = "221938340359-rnaocpu4s92kllcois453g4dr03fpjd6.apps.googleusercontent.com";
var APP_ID = 24;
var LOGIN_API = "https://www.addonschrome.com/auth/login.php";

async function getTokenViaWebAuthFlow() {
  var redirectURL = chrome.identity.getRedirectURL();
  var scopes = encodeURIComponent("https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email");
  var authURL = "https://accounts.google.com/o/oauth2/v2/auth?client_id=" + CLIENT_ID +
    "&response_type=token&redirect_uri=" + encodeURIComponent(redirectURL) + "&scope=" + scopes;
  var responseUrl = await chrome.identity.launchWebAuthFlow({ url: authURL, interactive: true });
  var params = new URLSearchParams(new URL(responseUrl).hash.substring(1));
  var token = params.get("access_token");
  if (!token) throw new Error("No access token in response");
  return token;
}

async function processLoginWithToken(accessToken, retry) {
  retry = retry || 0;
  var resp = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { "Authorization": "Bearer " + String(accessToken).trim(), "Accept": "application/json" }
  });
  if (resp.status === 401 && retry === 0) {
    var nt = await getTokenViaWebAuthFlow();
    return await processLoginWithToken(nt, 1);
  }
  if (!resp.ok) throw new Error("Failed to get user info: " + resp.status);
  var userInfo = await resp.json();
  if (!userInfo || !userInfo.id) throw new Error("Invalid user info");

  var apiResp = await fetch(LOGIN_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({
      google_id: userInfo.id,
      email: userInfo.email,
      ad_soyad: userInfo.name,
      profil_resmi: userInfo.picture,
      instagram_username: "",
      app_id: APP_ID
    })
  });
  var apiData = null;
  try { apiData = JSON.parse(await apiResp.text()); } catch (e) {}
  if (!apiData || !apiData.durum) throw new Error((apiData && apiData.mesaj) || "Login failed");

  var membership = {
    uye_id: apiData.uye_id,
    turu: apiData.turu || "free",
    kayit_tarihi: apiData.kayit_tarihi || new Date().toISOString()
  };
  await chrome.storage.local.set({
    auth_token: accessToken, user_info: userInfo, login_time: Date.now(), membership: membership
  });
  return { userInfo: userInfo, membership: membership };
}

async function handleGoogleLogin() {
  var token = await getTokenViaWebAuthFlow();
  await new Promise(function (r) { setTimeout(r, 400); });
  return await processLoginWithToken(token);
}

async function checkLoginStatus() {
  var data = await chrome.storage.local.get(["auth_token", "user_info", "membership"]);
  if (!data.auth_token || !data.user_info) return { isLoggedIn: false };

  var membership = data.membership || { turu: "free" };

  // Her popup açılışında backend'e haber ver → son giriş kaydı + güncel üyelik.
  // Yavaş/ölü bağlantıda sonsuza kadar beklememek için 8 sn timeout; hata/timeout
  // olursa oturum etkilenmez, önbellekteki üyelikle devam edilir.
  var ctrl = new AbortController();
  var to = setTimeout(function () { ctrl.abort(); }, 8000);
  try {
    var apiResp = await fetch(LOGIN_API, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        google_id: data.user_info.id,
        email: data.user_info.email,
        ad_soyad: data.user_info.name,
        profil_resmi: data.user_info.picture,
        instagram_username: "",
        app_id: APP_ID
      })
    });
    if (apiResp.ok) {
      var apiData = null;
      try { apiData = JSON.parse(await apiResp.text()); } catch (e) {}
      if (apiData && apiData.durum) {
        membership = {
          uye_id: apiData.uye_id,
          turu: apiData.turu || "free",
          kayit_tarihi: apiData.kayit_tarihi || membership.kayit_tarihi,
          son_giris: apiData.son_giris || apiData.last_login || null
        };
        await chrome.storage.local.set({ membership: membership });
      }
    }
  } catch (e) {} finally { clearTimeout(to); }

  return { isLoggedIn: true, userInfo: data.user_info, membership: membership };
}

async function handleLogout() {
  var data = await chrome.storage.local.get("auth_token");
  if (data.auth_token) {
    try { await fetch("https://accounts.google.com/o/oauth2/revoke?token=" + data.auth_token); } catch (e) {}
  }
  // Sadece oturum bilgilerini temizle (ayarlar korunur)
  await chrome.storage.local.remove(["auth_token", "user_info", "login_time", "membership"]);
}

/* Sayfa içi "Premium" kutusundan ödemeye git. Adres tek yerde (ailenin tek
   çalışan rotası): payment.html?googleID=&userID=. Oturum ya da üye kimliği
   yoksa ödemeye GİTME ({ok:false}); kutu kullanıcıya önce giriş yapmasını söyler. */
async function openPlanFromPage(plan) {
  var d = await chrome.storage.local.get(["user_info", "membership"]);
  var gid = d.user_info && d.user_info.id;
  var uid = d.membership && d.membership.uye_id;
  if (!gid || !uid) return { ok: false };
  await chrome.tabs.create({
    url: "https://addonschrome.com/payment.html?googleID=" + encodeURIComponent(gid) +
         "&userID=" + encodeURIComponent(uid) + (plan === "yearly" ? "&plan=yearly" : "")
  });
  return { ok: true };
}

/* Sayfa içi Premium kutusu için fiyatlar (popup'taki Premium sekmesiyle aynı uç).
   Sayfa kendi başına istek atmaz; sunucuya yalnız arka plan konuşur. */
async function readPrices() {
  var stop = new AbortController();
  var to = setTimeout(function () { stop.abort(); }, 10000);
  try {
    var r = await fetch("https://www.addonschrome.com/auth/price.php?app_id=24", { signal: stop.signal });
    if (!r.ok) return { ok: false };
    var d = await r.json();
    return {
      ok: true,
      monthly: Number(d.fiyat) || 0,
      yearly: Number(d.fiyat_12_ay) || Number(d.yillik_fiyat) || 0
    };
  } catch (e) { return { ok: false }; } finally { clearTimeout(to); }
}

chrome.runtime.onMessage.addListener(function (req, sender, sendResponse) {
  if (req && req.action === "openPlan") {
    openPlanFromPage(req.plan).then(sendResponse).catch(function () { sendResponse({ ok: false }); });
    return true;
  }
  if (req && req.action === "getPrices") {
    readPrices().then(sendResponse).catch(function () { sendResponse({ ok: false }); });
    return true;
  }
  if (req && req.action === "googleLogin") {
    handleGoogleLogin().then(function (d) { sendResponse({ success: true, data: d }); })
      .catch(function (e) { sendResponse({ success: false, error: e.message || "Login failed" }); });
    return true;
  }
  if (req && req.action === "checkLoginStatus") {
    checkLoginStatus().then(function (d) { sendResponse({ success: true, data: d }); })
      .catch(function () { sendResponse({ success: true, data: { isLoggedIn: false } }); });
    return true;
  }
  if (req && req.action === "logout") {
    handleLogout().then(function () { sendResponse({ success: true }); })
      .catch(function (e) { sendResponse({ success: false, error: e.message }); });
    return true;
  }
});

// Instagram medya CDN'i cross-origin fetch'e CORS izni vermediği için indirme,
// içerik script'inden mesajla buraya gelir ve chrome.downloads ile yapılır
// (chrome.downloads CORS'a takılmaz, herhangi bir URL'yi indirir).
/* CSV'yi EKLENTİ indirir, sayfa değil.
   Servis çalışanında URL.createObjectURL yok, bu yüzden metin burada
   data: URL'ye çevriliyor. Başa BOM konuyor: Excel BOM'suz UTF-8'i sistem
   kod sayfasıyla açıp Türkçe/Arapça adları bozuyor. */
function csvDataUrl(metin) {
  var bayt = new TextEncoder().encode("﻿" + metin);
  var par = [];
  // Tek seferde fromCharCode.apply büyük dosyada yığını taşırıyor; parçalıyoruz.
  for (var i = 0; i < bayt.length; i += 8192)
    par.push(String.fromCharCode.apply(null, bayt.subarray(i, i + 8192)));
  return "data:text/csv;charset=utf-8;base64," + btoa(par.join(""));
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.type === "FR_CSV_DOWNLOAD" && typeof msg.csv === "string") {
    try {
      chrome.downloads.download(
        { url: csvDataUrl(msg.csv), filename: msg.filename || "feedrank.csv" },
        function (id) { sendResponse({ ok: !!id, id: id }); }
      );
      return true; // async sendResponse
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
      return false;
    }
  }
  /* Hazır data: URL (baytları sayfa çekti, dosyayı biz yazıyoruz). */
  if (msg && msg.type === "FR_BYTES_DOWNLOAD" && typeof msg.data === "string") {
    try {
      chrome.downloads.download(
        { url: msg.data, filename: msg.filename || "feedrank.mp4" },
        function (id) {
          if (!id) { sendResponse({ ok: false, error: String((chrome.runtime.lastError || {}).message || "") }); return; }
          bitisiBekle(id, function (ok) { sendResponse({ ok: ok, id: id }); });
        }
      );
      return true;
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
      return false;
    }
  }

  if (msg && msg.type === "TTS_IG_DOWNLOAD" && msg.url) {
    var opts = { url: msg.url };
    if (msg.filename) opts.filename = msg.filename;
    try {
      chrome.downloads.download(opts, function (id) {
        if (!id) { sendResponse({ ok: false }); return; }
        /* Kimlik dönmesi "indi" demek DEĞİL: sunucu 403 verirse indirme
           sonradan kesiliyor. Başladı diye "oldu" dersek kullanıcı dolu
           sanıp boş klasöre bakıyor — bitişi bekliyoruz. */
        bitisiBekle(id, function (ok) { sendResponse({ ok: ok, id: id }); });
      });
      return true; // async sendResponse
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
  }
});

function bitisiBekle(id, cb) {
  var bitti = false;
  function son(ok) {
    if (bitti) return;
    bitti = true;
    try { chrome.downloads.onChanged.removeListener(dinle); } catch (e) {}
    clearTimeout(zaman);
    cb(ok);
  }
  function dinle(d) {
    if (!d || d.id !== id || !d.state) return;
    if (d.state.current === "complete") son(true);
    else if (d.state.current === "interrupted") son(false);
  }

  /* ⚠ YARIŞ: data: URL indirmesi, download() geri çağrısı dönmeden BİTEBİLİYOR.
     Yalnız onChanged'i dinlersek o olay çoktan geçmiş olur, hiç gelmez ve
     buton sonsuza kadar "işleniyor"da kalır. Canlıda görüldü: 685 KB'lık
     dosya diske indi, buton hâlâ dönüyordu.
     Bu yüzden dinleyici ÖNCE kuruluyor, hemen ardından durum bir de doğrudan
     soruluyor. */
  chrome.downloads.onChanged.addListener(dinle);
  chrome.downloads.search({ id: id }, function (l) {
    var it = l && l[0];
    if (!it) return;
    if (it.state === "complete") son(true);
    else if (it.state === "interrupted") son(false);
  });
  /* Uzun bir video hâlâ inerken "başarısız" demeyelim: süre dolarsa
     indirme sürüyor kabul edilip olumlu bitiyor.

     25 sn, MV3'ün 30 sn'lik boşta kalma eşiğinin ALTINDA seçildi: daha uzun
     bir süre beklerken servis çalışanı uyuyabilir ve cevap hiç gitmez. */
  var zaman = setTimeout(function () { son(true); }, 25000);
}
