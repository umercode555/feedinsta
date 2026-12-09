// FeedRank popup. Ayarlar chrome.storage.local "tts" anahtarında platform bazlı tutulur:
//   tts = { tiktok:{field,dir,info,dl,toolbar,...}, instagram:{...} }
// content scriptler aynı anahtarı okur ve dinler; bu dosya YALNIZ kendi alanlarını yazar
// (sayfa içi çubuğun yazdığı `filter` gibi bilinmeyen alanlara dokunulmaz).
//
// Açılış sözleşmesi: oturum yoksa HİÇ ağ isteği yok (giriş ekranı). Oturum varsa arayüz depodan anında açılır,
// arka planda TEK `login.php` (background `checkLoginStatus`); `membership` değişince storage.onChanged ile yeniden boyanır.
// Fiyat YALNIZ Premium sekmesi açılınca, diğer eklentiler YALNIZ More tools sekmesi açılınca istenir.
(function () {
  'use strict';

  // ── Sabitler (tek yerde) ───────────────────────────────────────────────
  const APP_ID = 24;
  const CHECKOUT = 'https://addonschrome.com/payment.html';
  const PRICE_URL = 'https://www.addonschrome.com/auth/price.php?app_id=' + APP_ID;
  const PLUGINS_URL = 'https://www.addonschrome.com/api/plugin-list.php';
  const PORTAL = 'https://customer-portal.paddle.com/cpl_01k7qdn2p4g92fn5zpfdbg30mb';
  const CURRENCY = '$';
  const IG_FREE_LIMIT = 25;   // fr-ortak.js UCRETSIZ_IG_SINIR ile aynı: Instagram'da ücretsiz önizleme
  const STORE_KEY = 'tts';
  const TABS = ['tiktok', 'instagram', 'premium', 'more'];
  const BOOT_MIN = 380;       // marka yükleyicisi en az bu kadar görünür (ms)

  // ── Yardımcılar ────────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const g = (key, ...subs) => { try { return chrome.i18n.getMessage(key, subs.map(String)) || key; } catch (e) { return key; } };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const lang = (() => { try { return (chrome.i18n.getUILanguage() || 'en').replace('_', '-'); } catch (e) { return 'en'; } })();

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  // Düğme yazısı JS ile değişse de ikon kaybolmaz.
  function label(button, text, icon) {
    const words = document.createElement('span');
    words.textContent = text;
    button.replaceChildren(FRIcons.svg(icon), words);
  }
  function loading(button, on) {
    button.classList.toggle('loading', on);
    button.setAttribute('aria-busy', String(on));
    button.disabled = on;
  }
  // Yalnız https bağlantı ve görseller kullanılır.
  function httpsUrl(value) {
    try { const url = new URL(String(value)); return url.protocol === 'https:' ? url.href : ''; } catch (e) { return ''; }
  }
  function money(value) { return CURRENCY + (Math.round(value * 100) / 100).toFixed(2); }
  async function fetchJson(url) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10000);
    try {
      const response = await fetch(url, { signal: stop.signal });
      if (!response.ok) throw new Error('http');
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  function openTab(url) { try { chrome.tabs.create({ url: url }); } catch (e) {} }

  // Öğeler sırayla kayarak gelir. YALNIZ ekran/sekme değişince çağrılır (yeniden çizimde çağrılmaz: titremesin).
  function stagger(targets) {
    if (still()) return;
    targets.forEach((node, i) => {
      node.style.animationDelay = (i * 45) + 'ms';
      node.classList.remove('rise');
      void node.offsetWidth;
      node.classList.add('rise');
      node.addEventListener('animationend', () => { node.classList.remove('rise'); node.style.animationDelay = ''; }, { once: true });
    });
  }

  function applyI18n() {
    $$('[data-i18n]').forEach((node) => { node.textContent = g(node.dataset.i18n); });
    $$('[data-i18n-title]').forEach((node) => { const t = g(node.dataset.i18nTitle); node.title = t; node.setAttribute('aria-label', t); });
    $$('[data-i18n-aria]').forEach((node) => { node.setAttribute('aria-label', g(node.dataset.i18nAria)); });
    $$('[data-icon]').forEach((node) => { if (!node.querySelector(':scope > svg.ico')) node.prepend(FRIcons.svg(node.dataset.icon)); });
  }

  // ── Ayarlar (tts) ──────────────────────────────────────────────────────
  const FIELDS = {
    tiktok: [['p', 'fieldViews', 'eye'], ['l', 'fieldLikes', 'heart'], ['c', 'fieldComments', 'comment'], ['s', 'fieldShares', 'share'],
      ['b', 'fieldSaves', 'bookmark'], ['m', 'fieldDate', 'calendar'], ['d', 'fieldDuration', 'clock'], ['', 'fieldOff', 'ban']],
    instagram: [['l', 'fieldLikes', 'heart'], ['c', 'fieldComments', 'comment'], ['p', 'fieldViewsReels', 'eye'], ['m', 'fieldDate', 'calendar'],
      ['', 'fieldOff', 'ban']]
  };
  const TOGGLES = ['info', 'dl', 'toolbar'];
  const DEFAULTS = { field: '', dir: 'desc', info: true, dl: true, toolbar: true };
  const store = { tiktok: Object.assign({}, DEFAULTS), instagram: Object.assign({}, DEFAULTS) };

  // Yalnız değişen alanı yaz: sayfa içi çubuğun aynı anda yazdığı alanlar ezilmez.
  function patch(platform, key, value) {
    store[platform][key] = value;
    chrome.storage.local.get(STORE_KEY, (r) => {
      const all = (r && r[STORE_KEY]) || {};
      all[platform] = Object.assign({}, all[platform], { [key]: value });
      chrome.storage.local.set({ [STORE_KEY]: all });
    });
  }
  function mergeStored(value) {
    if (!value) return;
    ['tiktok', 'instagram'].forEach((platform) => {
      if (value[platform]) Object.assign(store[platform], value[platform]);
    });
  }

  function paintChips(platform) {
    $$('#field-' + platform + ' .chip').forEach((chip) => chip.setAttribute('aria-checked', String(chip.dataset.v === String(store[platform].field || ''))));
    $$('#dir-' + platform + ' button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === store[platform].dir)));
    TOGGLES.forEach((key) => { const cb = $(key + '-' + platform); if (cb) cb.checked = !!store[platform][key]; });
  }

  function setupPlatform(platform) {
    const group = $('field-' + platform);
    group.classList.add('n' + FIELDS[platform].length);
    FIELDS[platform].forEach((f) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (f[0] === '' ? ' off' : '');
      chip.dataset.v = f[0];
      chip.setAttribute('role', 'radio');
      const words = el('span', '', g(f[1]));
      chip.append(FRIcons.svg(f[2]), words);
      chip.addEventListener('click', () => {
        if (store[platform].field === f[0]) return;
        patch(platform, 'field', f[0]);
        paintChips(platform);
        chip.classList.remove('pop'); void chip.offsetWidth; chip.classList.add('pop');
      });
      group.appendChild(chip);
    });
    $('dir-' + platform).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      patch(platform, 'dir', b.dataset.v);
      paintChips(platform);
    });
    TOGGLES.forEach((key) => {
      const cb = $(key + '-' + platform);
      if (cb) cb.addEventListener('change', () => patch(platform, key, cb.checked));
    });
    paintChips(platform);
  }

  // ── Oturum ─────────────────────────────────────────────────────────────
  let acct = { in: false, user: null, premium: false, uyeId: '' };
  let current = '';
  let appShown = false;

  function readSession(r) {
    const user = r && r.auth_token && r.user_info;
    acct = user
      ? { in: true, user: r.user_info, premium: String(r.membership && r.membership.turu).toLowerCase() === 'premium', uyeId: (r.membership && r.membership.uye_id) || '' }
      : { in: false, user: null, premium: false, uyeId: '' };
  }
  const SESSION_KEYS = ['auth_token', 'user_info', 'membership'];
  async function loadSession() { readSession(await chrome.storage.local.get(SESSION_KEYS)); }

  function names(user) {
    const words = String(user.name || '').trim().split(/\s+/).filter(Boolean);
    const first = String(user.given_name || '').trim() || words[0] || String(user.email || '').split('@')[0];
    const last = String(user.family_name || '').trim() || (words.length > 1 ? words[words.length - 1] : '');
    return { first: first, initial: last ? Array.from(last)[0].toLocaleUpperCase(lang) + '.' : '' };
  }

  let welcomed = false;
  async function welcomeGold() {
    if (welcomed) return;
    welcomed = true;
    const { goldSeen } = await chrome.storage.local.get('goldSeen');
    if (goldSeen) return;
    await chrome.storage.local.set({ goldSeen: true });
    burst(70);
  }
  const GOLD = ['#f6d77a', '#d9a521', '#fff1c4', '#a87b12'];
  function burst(pieces) {
    const box = $('party');
    box.replaceChildren();
    if (still()) return;
    for (let i = 0; i < pieces; i++) {
      const piece = document.createElement('i');
      piece.style.background = GOLD[i % GOLD.length];
      box.appendChild(piece);
      const angle = (Math.PI * 2 * i) / pieces + Math.random() * 0.3;
      const far = 70 + Math.random() * 150;
      const x = Math.cos(angle) * far;
      const y = Math.sin(angle) * far * 0.6;
      piece.animate([
        { transform: 'translate(0, 0) rotate(0deg) scale(.4)', opacity: 1 },
        { transform: 'translate(' + x + 'px, ' + y + 'px) rotate(' + (180 + i * 20) + 'deg) scale(1)', opacity: 1, offset: 0.55 },
        { transform: 'translate(' + x * 1.15 + 'px, ' + (y + 70) + 'px) rotate(' + (320 + i * 20) + 'deg) scale(.8)', opacity: 0 }
      ], { duration: 1100 + Math.random() * 400, delay: 200, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' }).onfinish = () => piece.remove();
    }
  }

  // Sağ üst: profil resmi + "Ad S." (premiumda taç + ışık geçişli etiket); ücretsizde HİÇ etiket yok.
  function paintUser() {
    const user = acct.in && acct.user;
    const gold = !!(user && acct.premium);
    const wasGold = document.body.classList.contains('gold');
    document.body.classList.toggle('gold', gold);
    if (gold && !wasGold) welcomeGold();
    $('who').hidden = !user;
    if (!user) return;
    const who = names(user);
    $('userFirst').textContent = who.first;
    $('userSur').textContent = who.initial;
    $('userLetter').textContent = (Array.from(who.first)[0] || '?').toLocaleUpperCase(lang);
    $('userPlan').hidden = !acct.premium;
    $('who').title = [user.name, user.email].filter(Boolean).join('\n');
    const picture = $('userPic');
    const src = httpsUrl(user.picture);
    if (!src) { picture.hidden = true; picture.removeAttribute('src'); return; }
    if (picture.getAttribute('src') !== src) { picture.hidden = false; picture.src = src; }
  }

  function paintPlatformInfo() {
    $$('.strip').forEach((s) => { s.hidden = !acct.premium; });
    $('igFree').hidden = acct.premium;
    $('igFreeText').textContent = g('frxIgFree', IG_FREE_LIMIT);
  }

  function paintAll() {
    paintUser();
    paintPlatformInfo();
    paintPremium();
    moveInk();
  }

  // ── Ekranlar: açılış, giriş, uygulama ──────────────────────────────────
  function showGate() {
    appShown = false;
    document.body.classList.remove('gold');
    $('app').hidden = true;
    $('gate').hidden = false;
    stagger($$('#gate > *'));
  }
  function showApp(tabName) {
    $('gate').hidden = true;
    $('app').hidden = false;
    paintAll();
    const first = !appShown;
    appShown = true;
    current = '';
    setTab(tabName || 'tiktok', true);
    if (first) stagger([$('app').querySelector('.hd'), $('tabs')]);
    moveInk();
  }
  async function hideBoot(since) {
    const wait = still() ? 0 : Math.max(0, BOOT_MIN - (Date.now() - since));
    if (wait) await sleep(wait);
    const boot = $('boot');
    boot.classList.add('out');
    setTimeout(() => { boot.hidden = true; }, still() ? 0 : 260);
  }

  // ── Sekmeler ───────────────────────────────────────────────────────────
  function moveInk() {
    const button = document.querySelector('.tabs [aria-selected="true"]');
    const ink = document.querySelector('.tabs .ink');
    if (!button || !ink || !button.offsetWidth) return;
    ink.style.width = button.offsetWidth + 'px';
    ink.style.height = button.offsetHeight + 'px';
    ink.style.transform = 'translate(' + button.offsetLeft + 'px, ' + button.offsetTop + 'px)';
    // İlk yerleşim animasyonsuz; sonraki sekme geçişlerinde kayar.
    if (!$('tabs').classList.contains('ready')) requestAnimationFrame(() => requestAnimationFrame(() => $('tabs').classList.add('ready')));
  }

  function setTab(name, force) {
    if (TABS.indexOf(name) < 0) name = 'tiktok';
    const changed = name !== current;
    current = name;
    TABS.forEach((t) => document.body.classList.toggle('p-' + t, t === name));
    $$('.tab').forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.tab === name)); b.tabIndex = b.dataset.tab === name ? 0 : -1; });
    $$('.panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
    moveInk();
    if (changed || force) {
      chrome.storage.local.set({ uiTab: name });
      const panel = document.querySelector('.panel[data-panel="' + name + '"]');
      if (panel) {
        panel.scrollTop = 0;
        $('panels').scrollTop = 0;
        if (name === 'premium') stagger($$(':scope > div:not([hidden]) > *:not([hidden])', panel));
        else stagger($$(':scope > *:not([hidden])', panel));
      }
    }
    if (name === 'premium') paintPremium();
    if (name === 'more') loadTools();
  }

  // ── Premium sekmesi ────────────────────────────────────────────────────
  let prices = { state: 'idle', monthly: 0, yearly: 0, oldMonthly: 0, oldYearly: 0 };
  let chosen = 'yearly';

  function paintPremium() {
    $('premSales').hidden = acct.premium;
    $('premMember').hidden = !acct.premium;
    if (acct.premium) {
      const who = acct.user ? names(acct.user) : { first: '', initial: '' };
      $('memberName').textContent = [who.first, who.initial].filter(Boolean).join(' ');
      return;
    }
    $('premLimit').textContent = g('premLimitNote', IG_FREE_LIMIT);
    if (current === 'premium') loadPrices();
    else renderPlans();
  }

  async function loadPrices() {
    if (prices.state === 'loading' || prices.state === 'ok' || prices.state === 'soon') { renderPlans(); return; }
    prices.state = 'loading';
    renderPlans();
    try {
      const d = await fetchJson(PRICE_URL);
      prices.monthly = Number(d.fiyat) || 0;
      prices.yearly = Number(d.fiyat_12_ay) || Number(d.yillik_fiyat) || 0;
      prices.oldMonthly = Number(d.eski_fiyat) || 0;
      prices.oldYearly = Number(d.eski_fiyat_12_ay) || 0;
      prices.state = (prices.monthly > 0 || prices.yearly > 0) ? 'ok' : 'soon';
      chosen = prices.yearly > 0 ? 'yearly' : 'monthly';
    } catch (e) { prices.state = 'error'; }
    renderPlans();
  }

  function planCard(id, big, small, badge, was) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'plan';
    card.setAttribute('role', 'radio');
    card.dataset.plan = id;
    const head = el('span', 'p-head');
    head.appendChild(el('span', 'p-name', g(id === 'yearly' ? 'planYearly' : 'planMonthly')));
    if (badge) head.appendChild(el('span', 'p-off', badge));
    const price = el('span', 'p-price', big);
    if (was) price.appendChild(el('s', '', was));
    card.append(head, price, el('span', 'p-sub', small || ''));
    card.addEventListener('click', () => { chosen = id; markPlan(true); });
    return card;
  }
  function soonCard(id) {
    const card = el('div', 'plan soon');
    card.dataset.plan = id;
    card.append(el('span', 'p-name', g(id === 'yearly' ? 'planYearly' : 'planMonthly')), el('span', 'p-price', g('planSoon')), el('span', 'p-sub', ''));
    return card;
  }
  function markPlan(pop) {
    $$('#plans .plan[role="radio"]').forEach((card) => {
      const on = card.dataset.plan === chosen;
      card.setAttribute('aria-checked', String(on));
      if (on && pop) { card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop'); }
    });
  }

  function setNote(text, retry) {
    $('premNote').hidden = !text;
    $('premNoteText').textContent = text || '';
    $('premRetry').hidden = !retry;
    $('premNote').classList.toggle('bad', !!retry);
    $('premSales').classList.toggle('noted', !!text);   // not görünürken alttaki ince satır gizlenir: Get Premium ekranda kalsın
  }

  function renderPlans() {
    const box = $('plans');
    const buy = $('buyBtn');
    const s = prices.state;
    if (s === 'idle' || s === 'loading') {
      // Fiyat gelirken iskelet kartlar
      box.replaceChildren(...[0, 1].map(() => { const b = el('div', 'plan bone'); b.append(el('i'), el('i'), el('i')); return b; }));
      box.classList.remove('one');
      setNote('');
      buy.disabled = true;
      return;
    }
    if (s === 'error') {
      box.replaceChildren(soonCard('monthly'), soonCard('yearly'));
      box.classList.remove('one');
      setNote(g('premPricesError'), true);
      buy.disabled = true;
      return;
    }
    if (s === 'soon') {
      // Sunucuda fiyat 0: kartlar "yakında", düğme kapalı, $0.00 hiç yazılmaz.
      box.replaceChildren(soonCard('monthly'), soonCard('yearly'));
      box.classList.remove('one');
      setNote(g('premSoonNote'), false);
      buy.disabled = true;
      return;
    }
    const cards = [];
    // Yıllık solda: varsayılan seçili ve ilk gözün gideceği yer.
    if (prices.yearly > 0) {
      const perMonth = prices.yearly / 12;
      const save = prices.monthly > 0 ? Math.round((1 - perMonth / prices.monthly) * 100) : 0;
      cards.push(planCard('yearly', g('priceMonth', money(perMonth)), g('priceBilledYearly', money(prices.yearly)), save > 0 ? g('planSave', save) : '',
        prices.oldYearly > prices.yearly ? money(prices.oldYearly / 12) : ''));
    }
    if (prices.monthly > 0) cards.push(planCard('monthly', g('priceMonth', money(prices.monthly)), '', '', prices.oldMonthly > prices.monthly ? money(prices.oldMonthly) : ''));
    box.replaceChildren(...cards);
    box.classList.toggle('one', cards.length === 1);
    setNote('');
    buy.disabled = false;
    markPlan(false);
  }

  async function buy() {
    const gid = acct.user && acct.user.id;
    if (!gid || !acct.uyeId) {
      const sure = await FRModal.ask({ tone: 'question', icon: 'user', title: g('signInAgainTitle'), text: g('signInAgainText'), confirm: g('logout'), confirmIcon: 'logout', cancel: g('cancel') });
      if (sure === 'yes') await doSignOut();
      return;
    }
    const yearly = chosen === 'yearly' && prices.yearly > 0;
    const button = $('buyBtn');
    loading(button, true);
    const url = CHECKOUT + '?googleID=' + encodeURIComponent(gid) + '&userID=' + encodeURIComponent(acct.uyeId) + (yearly ? '&plan=yearly' : '');
    openTab(url);
    setTimeout(() => window.close(), still() ? 0 : 350);
  }

  // ── More tools ─────────────────────────────────────────────────────────
  let tools = { state: 'idle' };

  function showMoreState(kind) {
    $('apps').replaceChildren();
    const mark = $('moreMark');
    const tone = kind === 'error' ? 'error' : 'question';
    mark.className = 'mark-slot';
    FRIcons.mark(mark, kind === 'error' ? 'alert' : 'grid');
    mark.classList.add('tone-' + tone);
    $('moreStateText').textContent = g(kind === 'error' ? 'extError' : 'extEmpty');
    $('moreState').hidden = false;
  }

  function appCard(item, i) {
    const href = httpsUrl(item.magaza_linki);
    const card = document.createElement(href ? 'a' : 'div');
    card.className = 'app' + (href ? '' : ' nolink');
    if (href) { card.href = href; card.target = '_blank'; card.rel = 'noopener noreferrer'; card.title = g('extView'); }
    card.style.animationDelay = Math.min(i, 14) * 25 + 'ms';
    const holder = () => { const ph = el('span', 'ph'); ph.appendChild(FRIcons.svg('grid')); return ph; };
    const picture = httpsUrl(item.gorsel);
    if (picture) {
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => image.replaceWith(holder()));
      image.src = picture;
      card.appendChild(image);
    } else card.appendChild(holder());
    card.appendChild(el('span', 'nm', String(item.ad || '')));
    if (href) card.appendChild(FRIcons.svg('external'));
    return card;
  }

  async function loadTools() {
    if (tools.state === 'loading' || tools.state === 'ok') return;
    tools.state = 'loading';
    $('moreState').hidden = true;
    // İskelet kartlar
    $('apps').replaceChildren(...Array.from({ length: 8 }, () => { const b = el('div', 'app bone'); b.append(el('i'), el('i')); return b; }));
    let list = null;
    try {
      const data = await fetchJson(PLUGINS_URL);
      if (data && data.success === true && Array.isArray(data.data)) list = data.data;
    } catch (e) { list = null; }
    // Kendimiz listeden çıkar; geri kalanın TAMAMI gösterilir (sayı sınırı yok).
    const others = (list || []).filter((item) => item && Number(item.id) !== APP_ID && !/feedrank/i.test(String(item.ad || '') + ' ' + String(item.seflink || '')));
    if (!others.length) {
      tools.state = 'idle';   // tekrar denenebilsin
      showMoreState(list ? 'empty' : 'error');
      return;
    }
    tools.state = 'ok';
    $('apps').replaceChildren(...others.map(appCard));
  }

  // ── Giriş / çıkış ──────────────────────────────────────────────────────
  function bg(action) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ action: action }, (resp) => { void chrome.runtime.lastError; resolve(resp || null); });
      } catch (e) { resolve(null); }
    });
  }

  async function signIn() {
    const button = $('googleBtn');
    $('loginErr').hidden = true;
    loading(button, true);
    const resp = await bg('googleLogin');
    loading(button, false);
    if (resp && resp.success) {
      await loadSession();
      if (acct.in) { showApp(await savedTab()); return; }
    }
    $('loginErrText').textContent = g('loginError');
    $('loginErr').hidden = false;
    $('loginErr').classList.remove('shake'); void $('loginErr').offsetWidth; $('loginErr').classList.add('shake');
  }

  async function doSignOut() {
    await bg('logout');
    await loadSession();
    prices = { state: 'idle', monthly: 0, yearly: 0, oldMonthly: 0, oldYearly: 0 };
    welcomed = false;
    showGate();
  }

  async function askSignOut() {
    const sure = await FRModal.ask({
      tone: 'question', icon: 'logout', title: g('signOutTitle'), text: g('signOutText'),
      account: (acct.user && acct.user.email) || '', confirm: g('logout'), confirmIcon: 'logout', cancel: g('cancel')
    });
    if (sure === 'yes') await doSignOut();
  }

  async function savedTab() { const r = await chrome.storage.local.get('uiTab'); return r.uiTab; }

  // ── Başlat ─────────────────────────────────────────────────────────────
  async function init() {
    const t0 = Date.now();
    document.documentElement.lang = lang;
    document.documentElement.dir = chrome.i18n.getMessage('@@bidi_dir') || 'ltr';
    applyI18n();
    $('googleBtn').querySelector('.g-slot').appendChild(FRIcons.google());

    const r = await chrome.storage.local.get([STORE_KEY, 'uiTab'].concat(SESSION_KEYS));
    mergeStored(r[STORE_KEY]);
    setupPlatform('tiktok');
    setupPlatform('instagram');
    readSession(r);

    $$('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    $('googleBtn').addEventListener('click', () => signIn());
    $('outBtn').addEventListener('click', () => askSignOut());
    $('userPic').addEventListener('error', () => { $('userPic').hidden = true; });
    $('igUnlock').addEventListener('click', () => setTab('premium'));
    $('buyBtn').addEventListener('click', () => buy());
    $('manageBtn').addEventListener('click', () => openTab(PORTAL));
    $('premRetry').addEventListener('click', () => { prices.state = 'idle'; loadPrices(); });
    $('moreRetry').addEventListener('click', () => { tools.state = 'idle'; loadTools(); });
    window.addEventListener('resize', moveInk);
    document.fonts.ready.then(moveInk);

    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local') return;
      if (changes[STORE_KEY]) {
        mergeStored(changes[STORE_KEY].newValue);
        paintChips('tiktok');
        paintChips('instagram');
      }
      if (SESSION_KEYS.some((k) => changes[k])) {
        const was = acct.in;
        await loadSession();
        if (acct.in && !was) showApp(current || undefined);
        else if (!acct.in && was) showGate();
        else if (acct.in) paintAll();
      }
    });

    if (acct.in) {
      showApp(r.uiTab);
      hideBoot(t0);
      // Arka planda TEK login.php (üyelik tazelenir); sonuç storage.onChanged ile boyanır.
      bg('checkLoginStatus');
    } else {
      showGate();
      hideBoot(t0);   // oturum yok: hiç ağ isteği yok
    }
  }

  init();
})();
