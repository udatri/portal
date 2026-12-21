(function () {
  'use strict';

  var cfg = window.PORTAL_CONFIG || {};
  var APPS = {
    manisqu: 'ManisQu',
    mansageka: 'Perpustakaan',
    komite: 'Komite'
  };
  var INTENT_KEY = 'portal.intent';
  var INTENT_TTL = 15 * 60 * 1000;

  var host = (location.hostname || '').toLowerCase();
  var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '';
  // Hosting: portal/ diletakkan di dalam folder Data Siswa, jadi tiap subdomain sekolah
  // (mis. https://man2.domain.sch.id/portal/) otomatis memakai Data Siswa sekolah itu.
  // Tanpa hubUrl di config.js, lokasi Data Siswa ditanyakan ke api/hub.php (dideteksi per host).
  var hubFixed = !!cfg.hubUrl || isLocal;
  var HUB = String(cfg.hubUrl || (isLocal
    ? location.origin + '/datasiswa'
    : location.origin + location.pathname.replace(/\/portal(\/.*)?$/, ''))).replace(/\/+$/, '');
  var HUB_KEY = 'portal.hubPath';

  // null = belum diketahui (mis. diblokir CORS), false = belum login, objek = sudah login
  var session = null;

  function $(id) { return document.getElementById(id); }

  function hubUrl(path) { return HUB + '/' + path.replace(/^\/+/, ''); }
  function goUrl(app) { return hubUrl('api/sso.php?action=go&app=' + encodeURIComponent(app)); }

  /* ---------- Teks & jam ---------- */
  var NAMA_KEY = 'portal.sekolahNama';
  var JENIS_KEY = 'portal.jenisLembaga';

  var lembagaKata = 'sekolah';

  /* Istilah lembaga (sekolah / madrasah) mengikuti Data Siswa > Pengaturan > Jenis Lembaga. */
  function applyJenis(jenis, save) {
    var madrasah = String(jenis || '').toLowerCase() === 'madrasah';
    var kata = madrasah ? 'madrasah' : 'sekolah';
    lembagaKata = kata;
    var kataCap = madrasah ? 'Madrasah' : 'Sekolah';
    document.querySelectorAll('[data-lembaga]').forEach(function (el) {
      if (el.getAttribute('data-named') === '1') return; // sudah memakai nama sekolah asli
      var html = el.getAttribute('data-lembaga').replace('{l}', kata).replace('{L}', kataCap);
      el.innerHTML = html;
    });
    if (save) { try { localStorage.setItem(JENIS_KEY, madrasah ? 'madrasah' : 'sekolah'); } catch (e) {} }
  }
  try { applyJenis(localStorage.getItem(JENIS_KEY) || 'sekolah', false); } catch (e) { applyJenis('sekolah', false); }

  /* Nama shortcut/aplikasi terpasang mengikuti nama sekolah (mis. "MAN 4 SLEMAN"):
     manifest dibuat ulang di browser dan menggantikan manifest.webmanifest bawaan. */
  var manifestBlobUrl = '';
  var PENDEK_KEY = 'portal.namaPendek';
  var namaPendek = '';
  try { namaPendek = localStorage.getItem(PENDEK_KEY) || ''; } catch (e) {}
  var namaLengkap = '';
  /* Nama pendek (maks. 12 karakter) dari Data Siswa > Pengaturan; kosong = nama sekolah. */
  function applyNamaPendek(p) {
    if (typeof p !== 'string') return;
    p = p.trim().slice(0, 12);
    if (p === namaPendek) return;
    namaPendek = p;
    try { if (p) localStorage.setItem(PENDEK_KEY, p); else localStorage.removeItem(PENDEK_KEY); } catch (e) {}
    if (namaLengkap) applyManifestName(namaLengkap);
  }
  function applyManifestName(namaSekolah) {
    namaLengkap = namaSekolah;
    var nama = namaPendek || namaSekolah;
    var link = document.querySelector('link[rel="manifest"]');
    if (!link || !window.Blob || !window.URL || !URL.createObjectURL) return;
    var abs = function (p) { return new URL(p, location.href).href; };
    var m = {
      id: abs('./'),
      name: nama,
      short_name: nama,
      description: 'Data Siswa, ManisQu, Perpustakaan, dan Komite dalam sekali masuk.',
      lang: 'id',
      start_url: abs('./'),
      scope: abs('./'),
      display: 'standalone',
      background_color: '#faf6f0',
      theme_color: '#a67c52',
      icons: [
        { src: abs('assets/img/icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: abs('assets/img/logo.png'), sizes: '512x512', type: 'image/png', purpose: 'any' }
      ]
    };
    try {
      var old = manifestBlobUrl;
      manifestBlobUrl = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
      link.setAttribute('href', manifestBlobUrl);
      if (old) URL.revokeObjectURL(old);
    } catch (e) {}
    var apple = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (apple) apple.setAttribute('content', nama);
    var t = document.getElementById('install-title');
    if (t) t.textContent = 'Pasang aplikasi ' + nama;
  }

  function applySekolah(nama, save) {
    nama = String(nama || '').trim();
    if (!nama) return;
    if (nama !== applySekolah.last) { applySekolah.last = nama; applyManifestName(nama); }
    document.querySelectorAll('[data-sekolah]').forEach(function (el) {
      el.textContent = nama;
      el.setAttribute('data-named', '1');
    });
    document.title = 'Portal Satu Login \u00b7 ' + nama;
    if (save) { try { localStorage.setItem(NAMA_KEY, nama); } catch (e) {} }
  }
  var cachedNama = '';
  try { cachedNama = localStorage.getItem(NAMA_KEY) || ''; } catch (e) {}
  applySekolah(cachedNama || cfg.sekolah, false);
  $('year').textContent = String(new Date().getFullYear());

  function greeting(h) {
    if (h < 11) return 'Selamat pagi';
    if (h < 15) return 'Selamat siang';
    if (h < 18) return 'Selamat sore';
    return 'Selamat malam';
  }

  var timeFmt = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });
  var dateFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  function tick() {
    var now = new Date();
    $('clock-time').textContent = timeFmt.format(now).replace('.', ':');
    $('clock-date').textContent = dateFmt.format(now);
  }
  tick();
  setInterval(tick, 15000);

  /* Sapaan mengikuti Data Siswa > Pengaturan > Sapaan Portal. */
  var SAPAAN_KEY = 'portal.sapaan';
  var SAPAAN_DEFAULT = 'Assalamu\u2019alaikum';
  var sapaan = SAPAAN_DEFAULT;
  try { sapaan = localStorage.getItem(SAPAAN_KEY) || SAPAAN_DEFAULT; } catch (e) {}
  /* Nama sapaan: buang gelar (Drs., H., S.Pd, ...) dan nama umum di depan (Muhammad, Ahmad, Siti, ...),
     ambil nama khas, mis. "Drs. Ahmad Arief Makruf, M.Si" -> "Arief Makruf". */
  var GELAR_DEPAN = ['dr', 'drs', 'dra', 'drg', 'prof', 'ir', 'h', 'hj', 'haji', 'hajah', 'kh', 'ust', 'ustadz', 'ustadzah', 'ustz', 'kyai', 'nyai', 'bapak', 'ibu', 'pak', 'bu'];
  var NAMA_UMUM = ['muhammad', 'muhamad', 'mohammad', 'mohamad', 'mochamad', 'mochammad', 'moch', 'moh', 'muh', 'm', 'ahmad', 'achmad', 'akhmad', 'ahmat', 'abdul', 'abdur', 'abd', 'siti', 'sitti', 'nur', 'nurul', 'sri', 'dwi', 'tri', 'eka', 'ni', 'ida'];
  function namaSapaan(nama) {
    var tokens = String(nama || '').split(',')[0].trim().split(/\s+/).filter(Boolean);
    var norm = function (t) { return t.toLowerCase().replace(/[.]/g, ''); };
    // gelar belakang tanpa koma, mis. "Budi S.Pd.I" / "Budi M.Pd."
    tokens = tokens.filter(function (t) { return !/^[A-Za-z]+(\.[A-Za-z]+)+\.?$/.test(t); });
    while (tokens.length > 1 && GELAR_DEPAN.indexOf(norm(tokens[0])) >= 0) tokens.shift();
    while (tokens.length > 1 && NAMA_UMUM.indexOf(norm(tokens[0])) >= 0) tokens.shift();
    return tokens.slice(0, 2).join(' ');
  }

  var greetNama = '';
  function setGreeting(nama) {
    greetNama = nama || '';
    var g = greeting(new Date().getHours());
    $('greet').textContent = greetNama ? sapaan + ', ' + namaSapaan(greetNama) + ' \u00b7 ' + g : sapaan + ' \u00b7 ' + g;
  }
  function applySapaan(s, save) {
    s = String(s || '').trim() || SAPAAN_DEFAULT;
    sapaan = s;
    setGreeting(greetNama);
    if (save) { try { localStorage.setItem(SAPAAN_KEY, s); } catch (e) {} }
  }
  setGreeting('');

  /* ---------- Tautan ---------- */
  function applyHubLinks() {
    $('link-alumni').href = hubUrl('alumni-publik.html');
  }

  /* ---------- Tautan tambahan (diatur di /admin) ---------- */
  var LINKS_KEY = 'portal.links';
  var MAIN_MAX = 3;
  var quickEl = $('quick');
  var moreWrap = $('more');
  var moreBtn = $('more-btn');
  var morePanel = $('more-panel');
  var moreSheet = $('more-sheet');

  function iconSvg(name) {
    var I = window.PortalIcons || {};
    return '<svg viewBox="0 0 24 24">' + (I[name] || I.link || '') + '</svg>';
  }
  function safeUrl(u) {
    try {
      var x = new URL(u, location.href);
      return (x.protocol === 'http:' || x.protocol === 'https:') ? x.href : '';
    } catch (e) { return ''; }
  }
  function extraLink(a, cls) {
    var el = document.createElement('a');
    el.className = cls;
    el.href = a.sso ? goUrl(String(a.sso)) : (safeUrl(a.url) || '#');
    if (a.tab_baru !== false) { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
    var ic = document.createElement('span');
    ic.className = 'pill__icon';
    ic.innerHTML = iconSvg(a.ikon);
    el.appendChild(ic);
    return el;
  }
  function closeMore() {
    if (!moreSheet || moreSheet.hidden) return;
    moreSheet.hidden = true;
    moreBtn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }
  function openMore() {
    moreSheet.hidden = false;
    moreBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    var first = morePanel.querySelector('a');
    if (first) first.focus();
  }
  /* Aplikasi single login yang tidak dilanggan sekolah ini (Admin Portal > Aplikasi Single Login).
     Lingkarannya tetap tampil; saat diklik hanya muncul pemberitahuan. */
  var lastLinks = null;
  var ssoOff = {};
  /* Aplikasi bawaan yang dihapus dari tampilan (Admin Portal): lingkarannya disembunyikan. */
  function applySsoTampil(map) {
    if (!map) return;
    document.querySelectorAll('.node[data-app]').forEach(function (n) {
      var k = n.getAttribute('data-app');
      if (k !== 'login' && k in map) n.hidden = map[k] === false;
    });
  }
  function applySsoAktif(map) {
    if (!map) return;
    Object.keys(APPS).forEach(function (k) { if (k in map) ssoOff[k] = map[k] === false; });
  }
  function offMessage(app) {
    return (APPS[app] || app) + ' belum tersedia untuk ' + lembagaKata + ' ini.';
  }

  function renderLinks(data) {
    applySsoAktif(data && data.sso_aktif);
    applySsoTampil(data && data.sso_tampil);
    if (!quickEl || !moreWrap) return;
    quickEl.querySelectorAll('[data-extra]').forEach(function (n) { n.remove(); });
    morePanel.innerHTML = '';
    closeMore();
    lastLinks = data;
    var apps = ((data && data.apps) || []).filter(function (a) { return a && a.nama && (a.sso || safeUrl(a.url)); });
    var mainList = [];
    var menuList = [];
    apps.forEach(function (a) {
      if (a.tampil === 'utama' && mainList.length < MAIN_MAX) mainList.push(a); else menuList.push(a);
    });
    mainList.forEach(function (a) {
      var el = extraLink(a, 'pill');
      el.setAttribute('data-extra', '1');
      el.appendChild(document.createTextNode(a.nama));
      quickEl.insertBefore(el, moreWrap);
    });
    menuList.forEach(function (a) {
      var el = extraLink(a, 'more__item');
      el.setAttribute('role', 'menuitem');
      var t = document.createElement('span');
      t.className = 'more__text';
      var s = document.createElement('strong');
      s.textContent = a.nama;
      t.appendChild(s);
      if (a.deskripsi) {
        var d = document.createElement('small');
        d.textContent = a.deskripsi;
        t.appendChild(d);
      }
      el.appendChild(t);
      morePanel.appendChild(el);
    });
    var lbl = (data && data.menu_label) || 'Aplikasi Lain';
    $('more-label').textContent = lbl;
    $('more-title').textContent = lbl;
    moreWrap.hidden = menuList.length === 0;
    quickEl.classList.toggle('quick--many', quickEl.querySelectorAll('.pill').length > 4);
  }
  if (moreBtn && moreSheet) {
    moreBtn.addEventListener('click', function () { if (moreSheet.hidden) openMore(); else closeMore(); });
    $('more-backdrop').addEventListener('click', closeMore);
    $('more-close').addEventListener('click', function () { closeMore(); moreBtn.focus(); });
    morePanel.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) closeMore(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeMore(); moreBtn.focus(); } });
    try {
      var cachedLinks = JSON.parse(localStorage.getItem(LINKS_KEY) || 'null');
      if (cachedLinks) renderLinks(cachedLinks);
    } catch (e) {}
    fetch('api/links.php', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        renderLinks(j);
        try { localStorage.setItem(LINKS_KEY, JSON.stringify(j)); } catch (e) {}
      })
      .catch(function () {});
  }

  var nodes = document.querySelectorAll('.node[data-app]');

  function applyLinks() {
    nodes.forEach(function (a) {
      var app = a.getAttribute('data-app');
      if (app === 'login') {
        // return= : setelah keluar dari semua aplikasi, kembali ke halaman portal ini.
        a.href = session
          ? hubUrl('api/sso.php?action=logout_all&return=' + encodeURIComponent(location.origin + location.pathname))
          : hubUrl('login.html');
      } else if (app === 'datasiswa') {
        a.href = session ? hubUrl(session.home || 'index.html') : hubUrl('login.html');
      } else {
        a.href = goUrl(app);
      }
    });
  }

  /* Avatar: foto pengguna (guru/murid) dari Data Siswa; bila tidak ada atau gagal dimuat, inisial nama. */
  function setAvatar(nama, foto) {
    var av = $('user-avatar');
    av.classList.remove('has-photo');
    av.style.overflow = 'hidden';
    av.textContent = (nama.match(/\b\p{L}/gu) || ['?']).slice(0, 2).join('').toUpperCase();
    if (!foto) return;
    var img = new Image();
    img.alt = '';
    // Gaya langsung (tidak bergantung cache CSS): foto kecil memenuhi lingkaran, kepala tetap di dalam bingkai.
    img.style.cssText = 'width:100%;height:100%;display:block;object-fit:cover;object-position:center 12%;border-radius:50%;';
    img.onload = function () {
      av.textContent = '';
      av.appendChild(img);
      av.classList.add('has-photo');
    };
    img.src = /^(https?:)?\/\//.test(foto) ? foto : hubUrl(foto);
  }

  function renderAuth() {
    var node = $('node-auth');
    if (session) {
      node.classList.add('is-logged-in');
      $('auth-label').textContent = 'Keluar';
      $('auth-desc').innerHTML = 'Dari semua <br>aplikasi';
      $('auth-icon').innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>';

      var u = session.user || {};
      var nama = String(u.nama || '').trim();
      $('user-name').textContent = nama || 'Pengguna';
      $('user-role').textContent = [u.role === 'super_admin' ? 'super admin' : u.role, u.sekolah_nama].filter(Boolean).join(' \u00b7 ');
      setAvatar(nama, u.foto_url);
      $('user-chip').hidden = false;
      applySekolah(u.sekolah_nama, true);
      $('hero-sub').textContent = 'Anda sudah masuk. Pilih aplikasi yang ingin dibuka.';
      setGreeting(nama);
    } else {
      node.classList.remove('is-logged-in');
      $('user-chip').hidden = true;
    }
    applyLinks();
  }

  /* ---------- Overlay & toast ---------- */
  var toastTimer = 0;
  function toast(msg, isError) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.toggle('is-error', !!isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 4500);
  }

  function showOverlay(text) {
    $('overlay-text').textContent = text;
    $('overlay').hidden = false;
  }

  window.addEventListener('pageshow', function () {
    $('overlay').hidden = true;
    nodes.forEach(function (n) { n.classList.remove('is-busy'); });
  });

  /* ---------- Klik aplikasi ---------- */
  document.getElementById('orbit').addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.node[data-app]');
    if (!a) return;
    var app = a.getAttribute('data-app');
    if (APPS[app] && ssoOff[app]) {
      e.preventDefault();
      toast(offMessage(app), true);
      return;
    }
    a.classList.add('is-busy');

    if (app === 'login') {
      showOverlay(session ? 'Keluar dari semua aplikasi\u2026' : 'Membuka halaman login\u2026');
      return;
    }
    if (APPS[app] && session === false) {
      try { localStorage.setItem(INTENT_KEY, JSON.stringify({ app: app, ts: Date.now() })); } catch (err) {}
      toast('Silakan login dulu. Setelah itu buka ' + APPS[app] + ' dari portal ini.');
    }
    var label = app === 'datasiswa' ? 'Data Siswa' : (APPS[app] || app);
    showOverlay(session === false ? 'Mengarahkan ke login\u2026' : 'Membuka ' + label + '\u2026');
  });

  /* ---------- Logo portal (diatur dari Data Siswa > Pengaturan) ---------- */
  var LOGO_KEY = 'portal.logoUrl';
  var logoImgs = document.querySelectorAll('img[data-portal-logo]');
  var defaultLogo = logoImgs.length ? logoImgs[0].getAttribute('src') : '';

  function applyLogo(url) {
    logoImgs.forEach(function (img) {
      var next = url || defaultLogo;
      if (img.getAttribute('src') !== next) img.setAttribute('src', next);
      img.onerror = url ? function () {
        img.onerror = null;
        img.setAttribute('src', defaultLogo);
        try { localStorage.removeItem(LOGO_KEY); } catch (e) {}
      } : null;
    });
  }

  function setLogoFromHub(relUrl) {
    var url = relUrl ? hubUrl(String(relUrl)) : '';
    applyLogo(url);
    try {
      if (url) localStorage.setItem(LOGO_KEY, url); else localStorage.removeItem(LOGO_KEY);
    } catch (e) {}
  }

  try { applyLogo(localStorage.getItem(LOGO_KEY) || ''); } catch (e) {}

  var kodeParam = '';
  try {
    var qs = new URLSearchParams(location.search);
    kodeParam = String(qs.get('sekolah') || qs.get('kode_sekolah') || '').trim();
    var offParam = String(qs.get('nonaktif') || '');
    if (APPS[offParam]) {
      ssoOff[offParam] = true;
      setTimeout(function () { toast(offMessage(offParam), true); }, 300);
      qs.delete('nonaktif');
      history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash);
    }
  } catch (e) {}

  function loadPortalInfo() {
    fetch(hubUrl('api/sso.php?action=portal_info' + (kodeParam ? '&kode_sekolah=' + encodeURIComponent(kodeParam) : '')),
      { credentials: 'include', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        setLogoFromHub(j.logo_portal_url || '');
        applySapaan(j.sapaan, true);
        if (!session) { applySekolah(j.sekolah_nama, true); applyJenis(j.jenis_lembaga, true); }
        if ('nama_pendek' in j) applyNamaPendek(j.nama_pendek || '');
      })
      .catch(function () {});
  }

  /* ---------- Status login dari pusat (Data Siswa) ---------- */
  function resumeIntent() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(INTENT_KEY) || 'null'); } catch (e) { raw = null; }
    try { localStorage.removeItem(INTENT_KEY); } catch (e) {}
    if (!raw || !APPS[raw.app] || ssoOff[raw.app] || Date.now() - (raw.ts || 0) > INTENT_TTL) return;
    showOverlay('Melanjutkan ke ' + APPS[raw.app] + '\u2026');
    setTimeout(function () { location.href = goUrl(raw.app); }, 600);
  }

  function loadSession() {
  fetch(hubUrl('api/sso.php?action=apps'), { credentials: 'include', cache: 'no-store' })
    .then(function (r) {
      if (r.status === 401) { session = false; return null; }
      return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; });
    })
    .then(function (res) {
      if (!res) { renderAuth(); return; }
      if (res.ok) {
        session = { user: res.j.user || {}, home: res.j.home || 'index.html' };
        applySsoAktif(res.j.aktif);
        if ('logo_portal_url' in res.j) setLogoFromHub(res.j.logo_portal_url || '');
        if ('nama_pendek' in res.j) applyNamaPendek(res.j.nama_pendek || '');
        if (res.j.jenis_lembaga) applyJenis(res.j.jenis_lembaga, true);
        if ('sapaan' in res.j) applySapaan(res.j.sapaan, true);
        renderAuth();
        resumeIntent();
        return;
      }
      session = false;
      renderAuth();
      if (res.status === 403) toast(res.j && res.j.error || 'Akun ini tidak dapat memakai portal.', true);
      if (res.status === 404) toast('Single login belum diaktifkan di Data Siswa.', true);
    })
    .catch(function () {
      session = null;
      applyLinks();
    });
  }

  function boot() {
    applyHubLinks();
    applyLinks();
    if (lastLinks && typeof renderLinks === 'function') renderLinks(lastLinks); // tautan SSO butuh alamat hub
    loadPortalInfo();
    loadSession();
  }

  /* Alamat Data Siswa yang diisi manual di Admin Portal (link atau folder) menggantikan deteksi otomatis. */
  function hubOverride(j) {
    if (!j || !j.override) return null;
    if (typeof j.hub_url === 'string' && /^https?:\/\//i.test(j.hub_url)) return j.hub_url.replace(/\/+$/, '');
    if (typeof j.hub === 'string' && j.hub.charAt(0) === '/') return (location.origin + j.hub).replace(/\/+$/, '');
    return null;
  }

  if (hubFixed) {
    boot();
    fetch('api/hub.php', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var o = hubOverride(j);
        if (o && o !== HUB) { HUB = o; boot(); }
      })
      .catch(function () {});
  } else {
    var cachedHub = null;
    try { cachedHub = localStorage.getItem(HUB_KEY); } catch (e) {}
    if (cachedHub !== null) { HUB = (location.origin + cachedHub).replace(/\/+$/, ''); boot(); }
    fetch('api/hub.php', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || typeof j.hub !== 'string') { if (cachedHub === null) boot(); return; }
        var o = hubOverride(j);
        var next = o || (location.origin + j.hub.replace(/\/+$/, ''));
        // Cache hanya lokasi hasil deteksi (path); alamat manual selalu diambil ulang dari server.
        try { if (!o) localStorage.setItem(HUB_KEY, j.hub.replace(/\/+$/, '')); else localStorage.removeItem(HUB_KEY); } catch (e) {}
        if (cachedHub === null || next !== HUB) { HUB = next; boot(); }
      })
      .catch(function () { if (cachedHub === null) boot(); });
  }

  /* ---------- Latar jaringan titik ---------- */
  var canvas = $('bg-net');
  var ctx = canvas.getContext && canvas.getContext('2d');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!ctx) return;

  var dots = [];
  var W = 0, H = 0, dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var count = Math.round(Math.min(70, (W * H) / 22000));
    dots = [];
    for (var i = 0; i < count; i++) {
      dots.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - .5) * .25,
        vy: (Math.random() - .5) * .25,
        r: Math.random() * 1.8 + .8
      });
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    var max = 140;
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];
      if (!reduce) {
        d.x += d.vx; d.y += d.vy;
        if (d.x < 0 || d.x > W) d.vx *= -1;
        if (d.y < 0 || d.y > H) d.vy *= -1;
      }
      for (var j = i + 1; j < dots.length; j++) {
        var e = dots[j];
        var dx = d.x - e.x, dy = d.y - e.y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < max) {
          ctx.strokeStyle = 'rgba(255, 250, 240,' + (0.55 * (1 - dist / max)).toFixed(3) + ')';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(e.x, e.y);
          ctx.stroke();
        }
      }
      ctx.fillStyle = 'rgba(255, 252, 245, .9)';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!reduce) requestAnimationFrame(draw);
  }

  resize();
  window.addEventListener('resize', function () { resize(); if (reduce) draw(); });
  draw();

  /* ---------- Garis penghubung mengikuti posisi lingkaran ---------- */
  (function () {
    var orbit = $('orbit');
    var svgEl = orbit && orbit.querySelector('.orbit__lines');
    var core = orbit && orbit.querySelector('.core');
    if (!svgEl || !core) return;
    var lines = svgEl.querySelectorAll('line');
    var list = orbit.querySelectorAll('.node');
    function draw() {
      if (!orbit.offsetWidth || getComputedStyle(svgEl).display === 'none') return;
      var w = orbit.offsetWidth;
      var h = orbit.offsetHeight;
      svgEl.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svgEl.setAttribute('preserveAspectRatio', 'none');
      var cx = core.offsetLeft;
      var cy = core.offsetTop;
      lines.forEach(function (ln, i) {
        var n = list[i];
        if (!n) return;
        ln.setAttribute('x1', cx);
        ln.setAttribute('y1', cy);
        ln.setAttribute('x2', n.offsetLeft + n.offsetWidth / 2);
        ln.setAttribute('y2', n.offsetTop + n.offsetHeight / 2);
      });
    }
    draw();
    window.addEventListener('resize', draw);
    window.addEventListener('load', draw);
    if (window.ResizeObserver) new ResizeObserver(draw).observe(orbit);
  })();

  /* ---------- Notifikasi pasang aplikasi (PWA) ---------- */
  (function () {
    var box = $('install');
    if (!box) return;
    var SNOOZE_KEY = 'portal.installSnooze';
    var DONE_KEY = 'portal.installed';
    var SNOOZE_MS = 7 * 24 * 3600 * 1000;
    var deferred = null;

    var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
    var ua = navigator.userAgent || '';
    var isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || isLocal)) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
    if (standalone) return;

    // ?pasang : tampilkan lagi notifikasi yang pernah ditutup (Nanti/Tutup).
    if (/[?&]pasang\b/.test(location.search)) {
      try { localStorage.removeItem(SNOOZE_KEY); localStorage.removeItem(DONE_KEY); } catch (e) {}
    }

    function snoozed() {
      try {
        return !!localStorage.getItem(DONE_KEY) || Date.now() < Number(localStorage.getItem(SNOOZE_KEY) || 0);
      } catch (e) { return false; }
    }
    function snooze() {
      try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS)); } catch (e) {}
    }
    function hide() { box.hidden = true; }
    function manualMode() {
      $('install-desc').textContent = isIOS
        ? 'Ketuk tombol Bagikan di Safari, lalu pilih "Tambahkan ke Layar Utama".'
        : 'Klik ikon Instal di bilah alamat, atau menu \u22ee lalu "Instal aplikasi" / "Tambahkan ke layar utama".';
      $('install-yes').hidden = true;
      $('install-later').textContent = 'Tutup';
    }
    function show() {
      if (snoozed() || !box.hidden) return;
      box.hidden = false;
    }

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferred = e;
      $('install-desc').textContent = 'Buka portal lebih cepat langsung dari layar utama perangkat Anda.';
      $('install-yes').hidden = false;
      $('install-later').textContent = 'Nanti';
      show();
    });
    window.addEventListener('appinstalled', function () {
      deferred = null;
      hide();
      try { localStorage.setItem(DONE_KEY, '1'); } catch (e) {}
      toast('Aplikasi MANIS berhasil dipasang.');
    });

    $('install-later').addEventListener('click', function () { snooze(); hide(); });
    $('install-yes').addEventListener('click', function () {
      if (!deferred) { manualMode(); return; }
      var p = deferred;
      deferred = null;
      hide();
      p.prompt();
      if (p.userChoice) p.userChoice.then(function (c) { if (c.outcome !== 'accepted') snooze(); });
    });

    // Tampilkan banner setelah jeda singkat. Bila browser tidak mengirim beforeinstallprompt
    // (iOS, sudah pernah ditolak, dsb.), banner menampilkan petunjuk pemasangan manual.
    setTimeout(function () {
      if (snoozed()) return;
      if (!deferred) manualMode();
      show();
    }, 1500);
  })();
})();
