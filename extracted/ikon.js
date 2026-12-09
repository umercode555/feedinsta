// FeedRank popup: tek çizgi ikon seti (24x24, geçerli yazı rengiyle çizilir).
// Yazı ile birlikte kullanılır; durağan yer tutucu yok. `innerHTML` kullanılmaz: her şey DOM düğümüyle kurulur.
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var PATHS = {
    logo: 'M3 6h13 M3 12h9 M3 18h5 M18 9l3 3-3 3',
    tiktok: 'M14 3v11.500a3.500 3.500 0 1 1-3.500-3.500 M14 3c.4 2.600 2.400 4.600 5 4.800',
    instagram: 'M7.500 3.500h9a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4z M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z M17 7.200v.01',
    crown: 'M5 19h14 M4.500 15.500L3 7l5.500 4L12 5l3.500 6L21 7l-1.500 8.500z',
    grid: 'M4 4h6.500v6.500H4z M13.500 4H20v6.500h-6.500z M4 13.500h6.500V20H4z M13.500 13.500H20V20h-6.500z',
    logout: 'M10 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4 M16 16.500l4.500-4.500L16 7.500 M20.500 12H9.500',
    check: 'M5 12.500l4.500 4.500L19 7.500',
    lock: 'M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z M8 11V8a4 4 0 0 1 8 0v3 M12 15v2',
    unlock: 'M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z M8 11V8a4 4 0 0 1 7.500-2 M12 15v2',
    alert: 'M12 4l9 16H3z M12 10v4 M12 17.200v.1',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 7.800v.1',
    external: 'M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
    download: 'M12 4v11 M7.500 11l4.500 4.500 4.500-4.500 M5 20h14',
    eye: 'M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12z M12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
    heart: 'M12 20s-7-4.400-7-10a4 4 0 0 1 7-2.600A4 4 0 0 1 19 10c0 5.600-7 10-7 10z',
    comment: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4.500 3.500V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    share: 'M21 3L10 14 M21 3l-7 18-4-8-8-4z',
    bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z',
    calendar: 'M5 5.500h14a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6.500a1 1 0 0 1 1-1z M4 10h16 M8 3.500v4 M16 3.500v4',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7.500V12l3 2',
    ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M5.600 5.600l12.800 12.800',
    down: 'M12 5v14 M6 13l6 6 6-6',
    up: 'M12 19V5 M6 11l6-6 6 6',
    retry: 'M19.500 9A8 8 0 1 0 20 13 M20 4v5.500h-5.500',
    shield: 'M12 3l7.500 3v5c0 5-3.200 8.500-7.500 10-4.300-1.500-7.500-5-7.500-10V6z M8.800 12l2.200 2.200 4.200-4.200',
    stats: 'M5 20v-8 M12 20V5 M19 20v-11',
    panel: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M3 9.500h18',
    bolt: 'M13 3L5 13.500h5.500L9.500 21 18 10.500h-5.500z',
    filter: 'M4 5h16l-6.500 8v5.500l-3 1.500V13z',
    images: 'M5 4.500h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z M4 15l4.500-4.500 4 4 3-3L20 16',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 20a8 8 0 0 1 16 0'
  };
  // Yön gösterenler sağdan sola dillerde döner.
  var POINTING = ['external', 'logout'];

  function svg(name, extra) {
    var root = document.createElementNS(NS, 'svg');
    root.setAttribute('viewBox', '0 0 24 24');
    root.setAttribute('aria-hidden', 'true');
    root.setAttribute('class', ['ico', 'ico-' + name, POINTING.indexOf(name) >= 0 ? 'flip' : '', extra || ''].join(' ').trim());
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', PATHS[name] || '');
    path.setAttribute('pathLength', '1');
    root.appendChild(path);
    return root;
  }

  // Google düğmesindeki renkli "G" (marka işareti, kendi renkleri kalır).
  function google() {
    var root = document.createElementNS(NS, 'svg');
    root.setAttribute('viewBox', '0 0 48 48');
    root.setAttribute('aria-hidden', 'true');
    root.setAttribute('class', 'gmark');
    [['#4285F4', 'M45.100 24.500c0-1.600-.1-2.800-.4-4H24v7.300h12.100c-.2 2-1.600 5-4.500 7l6.900 5.300c4.100-3.800 6.600-9.400 6.600-15.600z'],
      ['#34A853', 'M24 46c5.900 0 10.900-2 14.500-5.300l-6.900-5.300c-1.900 1.300-4.300 2.200-7.600 2.200-5.800 0-10.700-3.800-12.500-9.100l-7.100 5.500C8.100 41.100 15.400 46 24 46z'],
      ['#FBBC05', 'M11.500 28.500c-.5-1.400-.7-2.900-.7-4.500s.3-3.100.7-4.500l-7.100-5.500C2.900 17 2 20.400 2 24s.9 7 2.400 10z'],
      ['#EA4335', 'M24 10.600c3.200 0 5.400 1.400 6.700 2.600l6.100-6C33.100 3.800 29.100 2 24 2 15.400 2 8.100 6.900 4.400 14l7.100 5.500c1.800-5.300 6.700-9.100 12.500-9.100z']
    ].forEach(function (part) {
      var path = document.createElementNS(NS, 'path');
      path.setAttribute('fill', part[0]);
      path.setAttribute('d', part[1]);
      root.appendChild(path);
    });
    return root;
  }

  // Büyük animasyonlu rozet: iki halka yayılır, ikon kendini çizer.
  function mark(element, name) {
    element.classList.add('mark');
    element.replaceChildren(document.createElement('i'), document.createElement('i'), svg(name));
    return element;
  }

  globalThis.FRIcons = { svg: svg, mark: mark, google: google };
})();
