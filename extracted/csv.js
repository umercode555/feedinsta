/* ==========================================================================
   FeedRank — CSV dışa aktarma (iki platformun ortak parçası)

   İzole dünyada, content.js ve content-ig.js'ten ÖNCE yükleniyor; ikisi de
   aynı izole `window`u paylaştığı için tek tanım ikisine birden yetiyor.
   Kaçış ve tarih biçimi iki kopya olsaydı zamanla ayrışırdı.

   ⚠ BAŞA BOM KONUYOR. Excel, BOM'suz UTF-8 CSV'yi sistem kod sayfasıyla
     açıyor; Türkçe/Arapça kullanıcı adları orada bozuk görünüyor. Dosya
     57 dilde kullanıcıya gidiyor, bu yüzden BOM pazarlık konusu değil.

   ⚠ SÜTUN BAŞLIKLARI İNGİLİZCE. Arayüzün tamamı çevrili ama bu dosya
     elektronik tabloya ve betiklere giriyor: sütun adı sabit kalmalı ki
     aynı şablon her dilde çalışsın.
   ========================================================================== */

(function (w) {
  'use strict';

  /* RFC 4180: tırnak ikilenir, ayraç/satırsonu içeren alan tırnaklanır.
     Null ve undefined boş hücre olur — "null" yazmak veri değil gürültü. */
  /* İki basamağa tamamlar. Tek yerde duruyor: tarih ve dosya adı aynı
     biçimi kullanıyor, iki kopya zamanla ayrışırdı. */
  function ik(x) { return (x < 10 ? '0' : '') + x; }

  function alan(v) {
    if (v === null || v === undefined) return '';
    var s = String(v);
    if (s.indexOf('"') >= 0) s = s.replace(/"/g, '""');
    return /[",\n\r]/.test(s) ? '"' + s + '"' : s;
  }

  /* Unix saniye → "YYYY-MM-DD HH:MM" (yerel saat).
     Yerelleştirilmiş tarih biçimi KULLANILMIYOR: elektronik tabloda
     gün/ay sırası okuyan makineye göre değişir ve sıralama bozulur.
     0/boş zaman damgası 1970 olarak yazılmaz, boş bırakılır. */
  function tarih(unix) {
    var n = Number(unix);
    if (!n || isNaN(n)) return '';
    var d = new Date(n * 1000);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + ik(d.getMonth() + 1) + '-' + ik(d.getDate()) +
           ' ' + ik(d.getHours()) + ':' + ik(d.getMinutes());
  }

  function metin(basliklar, satirlar) {
    var out = basliklar.map(alan).join(',') + '\r\n';
    for (var i = 0; i < satirlar.length; i++) out += satirlar[i].map(alan).join(',') + '\r\n';
    return out;
  }

  /* Dosya adında tarih var: aynı sayfadan iki kez alınca üzerine yazmasın. */
  function dosyaAdi(onek) {
    var d = new Date();
    return onek + '-' + d.getFullYear() + ik(d.getMonth() + 1) + ik(d.getDate()) +
           '-' + ik(d.getHours()) + ik(d.getMinutes()) + '.csv';
  }

  /* ⚠ ÖNCE EKLENTİNİN KENDİ İNDİRME YOLU (background → chrome.downloads).
     `<a download>` SAYFANIN indirmesi sayılıyor ve Chrome bir sekmede
     siteye kendiliğinden YALNIZ BİR indirme hakkı veriyor; ikincisinde
     "birden çok dosya indirilsin mi" izni devreye giriyor, kullanıcı o
     balonu görmezse indirme SESSİZCE düşüyor.

     Canlıda ölçüldü (27 Eki 2026, tiktok.com): aynı sekmede bir video
     indirildikten sonra CSV hiç inmedi; tersi sırada da üç videonun üçü
     birden düştü. Hiçbir hata, hiçbir iz yok — kullanıcıya eklenti bozuk
     gibi görünüyor.

     chrome.downloads EKLENTİNİN indirmesi olduğu için bu sınıra takılmıyor.
     `<a download>` yalnız yedek: servis çalışanı uyanmazsa veya mesaj
     düşerse ([[hedefsiz-yayin-cevapsiz]]) hiç olmazsa ilk dosya insin. */
  function kaydet(ad, csv, bitti) {
    bitti = bitti || function () {};
    try {
      chrome.runtime.sendMessage({ type: 'FR_CSV_DOWNLOAD', csv: csv, filename: ad }, function (resp) {
        if (chrome.runtime.lastError || !resp || !resp.ok) yedekYol(ad, csv, bitti);
        else bitti(true);
      });
    } catch (e) { yedekYol(ad, csv, bitti); }
  }

  function yedekYol(ad, csv, bitti) {
    var url;
    try {
      url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }));
    } catch (e) { bitti(false); return; }

    var oldu = false;
    try {
      var a = document.createElement('a');
      a.href = url;
      a.download = ad;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      oldu = true;
    } catch (e) { oldu = false; }

    // Blob'u hemen serbest bırakmak indirmeyi yarıda kesiyor; indirme
    // başladıktan sonra bırakılıyor.
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 20000);
    bitti(oldu);
  }

  /* Ekranda görünen sıra = `order` değeri. Sıralama kapalıyken order boştur,
     o zaman DOM sırası geçerlidir. Dışa aktarılan dosya kullanıcının gördüğü
     sırayla aynı olmalı; başka türlü sıralamak kullanıcıyı yanıltır. */
  function gorunenSira(hucreler) {
    return hucreler
      .map(function (h, i) {
        var o = parseInt(h.style.order, 10);
        return { h: h, o: isNaN(o) ? i : o, i: i };
      })
      .sort(function (a, b) { return (a.o - b.o) || (a.i - b.i); })
      .map(function (x) { return x.h; });
  }

  w.FRCsv = {
    alan: alan,
    tarih: tarih,
    metin: metin,
    dosyaAdi: dosyaAdi,
    kaydet: kaydet,
    gorunenSira: gorunenSira
  };
})(window);
