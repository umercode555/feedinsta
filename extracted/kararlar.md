# FeedRank kararları

## 2 Ara 2026 — 1.3.0: ücretli katman (mevcut eklenti güncellemesi)
Kapsam kararı (Yasin, 2 Ara): mevcut eklentileri güncellerken amaç fiyat eklemek; mağaza görseli, video, site metni, gizlilik sayfası YENİLENMEZ. Ciddi arayüz/kullanım değişikliği olursa yeni görsel+video önerilir.

**Üyelik:** `APP_ID = 24` (gerçek, sunucuda satırı var), Google `client_id` gerçek; mantık ailenin ortak modeli (`uyelik-odeme.md`). Giriş zorunlu (eklenti girişsiz çalışmaz, önceki gibi). Fiyat sunucudan (`price.php?app_id=24`), aylık + yıllık kart; sunucuda fiyat 0 ise kartlar "yakında".

**Bölüşüm (araştırma: `Claude/_arastirma/feedrank-rakip/derin-rapor.md`):** "sadece sırala" ve CSV rakiplerde bedava → kilitlenmedi. Ücretli kapı VERİDE değil İÇGÖRÜ ve İŞ AKIŞINDA.
- ÜCRETSİZ: TikTok ve Instagram sıralama (tüm ölçütler), bilgi rozetleri, indirme düğmesi, CSV, "kaç kat" rozeti. Instagram'da yalnız İLK 25 GÖNDERİ işlenir (rozet, sıralama, CSV) — ücretsiz önizleme. (Eskiden Instagram'ın TAMAMI ücretliydi; önizleme bilerek açıldı.)
- PREMIUM: tek tıkla "Hepsini yükle" (ilerleme kartı + Durdur; eski ücretsiz otomatik kaydırma Premium'a alındı), süzgeç (son 7/30/90 gün, yalnız en iyiler = 2 kat ve üstü), Instagram'da TÜM gönderiler. Günlük sınır/kota YOK.
- "Kaç kat": gönderi değeri ÷ profildeki tipik (medyan) değer; izlenme grubu ve beğeni grubunun kendi medyanı (fotoğrafın beğenisi video izlenmesiyle kıyaslanmaz); en az 5 gönderi; rozet 1,5 kat ve üstünde görünür, 2 kat ve üstü vurgulu. Seçilebilir ayrı "kaç kat" sıralaması YOK (izlenmeyle aynı sırayı verir).

**Kapılar (etki noktasında, arayüz gizlemek kapı değil):** süzgeç → `FRX.etkinSuzgec` (ücretsizde depoda ne yazarsa yazsın `all`); Hepsini yükle → `FRX.hepsiniYukle` ücretsizde Premium kutusu açar; Instagram sınırı → `islenenSinir` (sıralama, rozet/indirme, sayaç, CSV hep aynı sınırı kullanır). Premium kararı sunucuda doğrulanmıyor (kabul edilmiş sınır, `uyelik-odeme.md` bölüm 4).

**Mimari:** yeni `fr-ortak.js` (izole dünya, csv.js gibi iki platforma ortak; `window.FRX`): üyelik durumu, kaç kat, süzgeç, ilerleme kartı, Premium kutusu. Sayfa içi çubuğa "Show" süzgeç seçimi ve "Load all" düğmesi (ücretsizde taç işareti), Instagram'da "Free preview: first 25 posts · Unlock all". Premium kutusunun "Get Premium" düğmesi arka plana `openPlan` mesajı yollar (`payment.html?googleID=&userID=`; kimlik yoksa `{ok:false}` → "önce giriş yap" metni). Popup (hesap sağ üst, Premium sekmesi, More tools) yeniden tasarlandı (ayrı iş, aşağıya bak).

**Teknik notlar:** Instagram'da hücreler `display:contents` satırların altında CSS grid öğesi; süzgeç yalnız `display:none` ile saklar, kendi sakladığını `data-frx-h` ile işaretler. Süzgeçle saklanan hücre CSV'ye girmez. Verisi bilinmeyen hücre süzgeçle saklanmaz.

**Test (sahte sayfa, gerçek hesaba dokunmadan):** `tools/sayfa-testi/uret.js` sahte TikTok/Instagram sayfaları + 4 senaryo üretir (`tiktok-ucretsiz/premium`, `instagram-ucretsiz/premium`), `Claude/araclar/test/calistir.js FeedRank <senaryo> --stub=...`. Tuzak: ilk gezinti stub'ı ıskalayabiliyor (Fetch.enable yarışı), senaryo açtıktan sonra bir kez yeniler.

## Bekleyenler (Yasin)
- Sunucuda `app_id=24` için aylık/yıllık fiyat (şu an 0 olabilir) ve Paddle fiyat kimlikleri.
- Mağazada kısa/uzun açıklama ve site sayfası bu sürümde DEĞİŞMEDİ (Instagram artık "tamamen ücretli" değil, ilk 25 gönderi bedava: mağaza metni bunu anlatıyorsa bakılmalı).
- Zip: yalnız istenince (`tools/paketle.js`, `C:\Users\User\Desktop\zipler`).

## 2 Ara 2026 — popup yeniden tasarlandı, testler (1.3.0)
- Popup: 380x586, sekmeler TikTok | Instagram | Premium | More tools; hesap sağ üstte ("Ad S.", resimsiz baş harf, çıkış simgesi + onay penceresi); kendi SweetAlert tarzı pencere (`modal.js`), tek ikon seti (`ikon.js`); premiumda `body.gold`; yükleme: açılış marka yükleyicisi, iskelet kartlar. Instagram sekmesinde eski tam-kilit fiyat kartı yerine ayarlar açık + "Free preview: first 25 posts · Unlock all".
- Premium sekmesi: aylık + yıllık kart (yıllık $/mo'ya bölünmüş + "Billed ... yearly", tasarruf hesaplanır), fiyat 0 ise "Soon" ve kapalı düğme, üyede altın üyelik kartı + "Manage plan".
- Çeviri: `_locales/en` 104 anahtar, 57 dil tam (`tools/dil-uret.js`, `tools/diller/`); `extName/extShortName/extDesc/brandSub` dokunulmadı.
- Test sonuçları: `popup-testi.js` 88/88, `dil-tasma-testi.js` 57 dil temiz (380 px, sağdan sola dahil), sayfa içi 4 senaryo (`tools/sayfa-testi/`) hepsi geçti, `i18n-denetim` temiz, duman 11 OK + 1 beklenen uyarı (oturumsuz More tools). Canlı sunucuya yazılmadı, gerçek hesaba/profile dokunulmadı.
- Sabit kopyalar (biri değişirse hepsi elle): `APP_ID=24` (background.js + popup.js), Instagram ücretsiz sınırı 25 (popup.js `IG_FREE_LIMIT` + fr-ortak.js `UCRETSIZ_IG_SINIR`).
- Gerçek TikTok/Instagram sayfasında canlı deneme YAPILMADI (sahte sayfa ile test edildi); gerçek sayfada ilk bakış Yasin'e kalan son kontrol (chrome://extensions → Yenile → bir profil aç).

## 2 Ara 2026 — sayfa içi Premium kutusuna aylık + yıllık kart
- Kutu (fr-ortak.js `premiumKutusu`) artık popup'taki gibi iki plan kartı gösterir (yıllık $/mo + Billed… + Save %, aylık); fiyatları arka plan `getPrices` ile okur (sayfa kendi istek atmaz), `openPlan` seçilen planı taşır (`&plan=yearly`). Fiyat 0 → kartlar "Soon" + düğme kapalı; fiyat okunamazsa kartlar gizlenir, düğme çalışır. Başlık rengi sayfa CSS'ine (Instagram h3) karşı !important ile sabitlendi (ekran görüntüsünde okunmuyordu).
- Sunucuda app_id=24 fiyatı VAR: aylık 3.99, yıllık 19.99 (önceki "fiyat 0 olabilir" notu yanlıştı).
- Test: `tools/kutu-testi.js` (FEEDRANK_DIL=en), 7/7. Claude/araclar/test düzeneğinin servis çalışanı bu eklentide eski kod çalıştırıyor (yeni mesajı almıyor); sayfa içi kutu oradan sınanamaz, bu yüzden fr-ortak.js gerçek popup sayfasında çalıştırılır.

- 3 Ara: Instagram `.tig-note` ("Free preview / Unlock all") `display:inline-flex` yüzünden `hidden` özelliğini eziyor, Premium üyede de görünüyordu (görsel ajanı buldu). `#tig-bar .tig-note[hidden]{display:none}` eklendi; test artık hesaplanmış display'e bakıyor (`instagram-premium.sen`). Zip yenilendi.
