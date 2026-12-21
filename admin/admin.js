(function () {
  'use strict';

  var API = '../api/admin.php';
  var ICONS = window.PortalIcons || {};
  var LABELS = window.PortalIconLabels || {};
  var csrf = '';
  var state = { apps: [], menuLabel: 'Aplikasi Lain', dirty: false, role: '', username: '', ssoApps: {}, ssoAktif: {}, ssoUrl: {}, ssoTampil: {}, ssoCustom: [] };
  var editingIndex = -1;

  function $(id) { return document.getElementById(id); }
  function svg(name) { return '<svg viewBox="0 0 24 24">' + (ICONS[name] || ICONS.link || '') + '</svg>'; }

  function api(action, opts) {
    opts = opts || {};
    var init = { method: opts.body ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } };
    if (opts.body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(API + '?action=' + action, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          // Token CSRF usang (mis. tab lain login/memuat ulang sesi yang sama): ambil token baru, ulangi sekali.
          if (r.status === 403 && !opts._retry && /Token keamanan/i.test(j.error || '')) {
            return api('me').then(function (m) {
              csrf = m.csrf || csrf;
              if (!m.logged_in) { showLogin(); throw new Error('Sesi berakhir. Silakan masuk lagi.'); }
              var again = {};
              for (var k in opts) again[k] = opts[k];
              again._retry = true;
              return api(action, again);
            });
          }
          if (r.status === 401 && action !== 'login') { showLogin(); }
          var e = new Error(j.error || 'Terjadi kesalahan (' + r.status + ').');
          e.status = r.status;
          throw e;
        }
        return j;
      });
    });
  }

  function msg(el, text, ok) {
    el.textContent = text || '';
    el.hidden = !text;
    el.classList.toggle('is-ok', !!ok);
  }
  var toastTimer;
  function toast(text, isErr) {
    var t = $('toast');
    t.textContent = text;
    t.classList.toggle('is-error', !!isErr);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  /* ---------- Tampilan ---------- */
  function showLogin() {
    $('view-app').hidden = true;
    $('view-login').hidden = false;
    document.title = 'Masuk · Admin Portal';
  }
  function showApp() {
    $('view-login').hidden = true;
    $('view-app').hidden = false;
    document.title = 'Pengaturan Portal · Admin';
  }

  function init() {
    api('me').then(function (j) {
      csrf = j.csrf || '';
      if (j.logged_in) { setWho(j.username, j.role); loadSettings(); } else { showLogin(); $('login-user').focus(); }
    }).catch(function () { showLogin(); msg($('login-msg'), 'Tidak dapat menghubungi server.'); });
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('login-btn');
    btn.disabled = true;
    msg($('login-msg'), '');
    api('login', { body: { username: $('login-user').value, password: $('login-pass').value } })
      .then(function (j) {
        csrf = j.csrf || csrf;
        $('login-pass').value = '';
        setWho(j.username, j.role);
        loadSettings();
      })
      .catch(function (err) { msg($('login-msg'), err.message); })
      .then(function () { btn.disabled = false; });
  });

  $('btn-logout').addEventListener('click', function () {
    if (state.dirty && !confirm('Ada perubahan yang belum disimpan. Tetap keluar?')) return;
    api('logout', { body: {} }).catch(function () {}).then(function () {
      state.dirty = false;
      location.reload();
    });
  });

  function setWho(username, role) {
    state.username = username || '';
    state.role = role || '';
    var roleLabel = state.role === 'superadmin' ? 'Superadmin' : 'Admin';
    $('who').textContent = state.username.toLowerCase() === roleLabel.toLowerCase()
      ? state.username
      : state.username + ' · ' + roleLabel;
    $('tab-admins').hidden = state.role !== 'superadmin';
    $('tab-update').hidden = state.role !== 'superadmin';
  }

  function loadSettings() {
    api('settings').then(function (j) {
      state.apps = (j.apps || []).map(normalize);
      state.menuLabel = j.menu_label || 'Aplikasi Lain';
      state.dirty = false;
      $('menu-label').value = state.menuLabel;
      $('site-name').textContent = j.site || location.host;
      state.ssoApps = j.sso_apps || {};
      state.ssoAktif = j.sso_aktif || {};
      state.ssoUrl = j.sso_url || {};
      state.ssoTampil = j.sso_tampil || {};
      state.ssoCustom = j.sso_custom || [];
      fillIconSelect();
      renderSso();
      render();
      showApp();
    }).catch(function (err) {
      if (err.status !== 401) toast(err.message, true);
    });
  }

  /* ---------- Aplikasi single login (langganan) ---------- */
  var SSO_ICONS = { datasiswa: 'users', manisqu: 'file', mansageka: 'book', komite: 'chart' };

  var editingSso = -1;

  function ssoDirty() {
    $('btn-save-sso').disabled = false;
    msg($('sso-msg'), '');
  }

  function ssoRow(opts) {
    var row = document.createElement('div');
    row.className = 'sso-item' + (opts.on ? '' : ' is-off') + (opts.locked ? ' is-locked' : '');
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = opts.on;
    cb.disabled = opts.locked;
    cb.setAttribute('aria-label', 'Aktifkan ' + opts.name);
    cb.addEventListener('change', function () {
      row.classList.toggle('is-off', !cb.checked);
      opts.onToggle(cb.checked);
      ssoDirty();
    });
    var ic = document.createElement('div');
    ic.className = 'app__icon';
    ic.innerHTML = svg(opts.icon);
    var tx = document.createElement('div');
    tx.className = 'sso-item__text';
    var nm = document.createElement('div');
    nm.className = 'app__name';
    nm.textContent = opts.name;
    tx.appendChild(nm);
    if (opts.desc) {
      var ds = document.createElement('small');
      ds.textContent = opts.desc;
      tx.appendChild(ds);
    }
    row.appendChild(cb);
    row.appendChild(ic);
    row.appendChild(tx);
    return { row: row, text: tx };
  }

  function renderSso() {
    var box = $('sso-list');
    var locked = state.role !== 'superadmin';
    box.innerHTML = '';
    $('sso-locked').hidden = !locked;
    $('btn-save-sso').hidden = locked;
    $('btn-add-sso').hidden = locked;

    Object.keys(state.ssoApps).forEach(function (key) {
      var info = state.ssoApps[key] || {};
      var utama = !!info.utama;
      var shown = state.ssoTampil[key] !== false;
      var r = ssoRow({
        name: info.label || key, desc: info.desc, icon: SSO_ICONS[key] || 'link',
        on: utama || state.ssoAktif[key] !== false, locked: locked || utama || !shown,
        onToggle: function (v) { state.ssoAktif[key] = v; }
      });
      if (utama) {
        var badge = document.createElement('span');
        badge.className = 'sso-badge';
        badge.textContent = 'Utama';
        r.text.querySelector('.app__name').appendChild(badge);
      }
      if (shown) {
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.maxLength = 300;
        inp.value = state.ssoUrl[key] || '';
        inp.disabled = locked;
        inp.placeholder = utama ? 'Alamat: link atau folder (kosong = deteksi otomatis)' : 'Alamat: link atau folder (kosong = bawaan)';
        inp.setAttribute('aria-label', 'Alamat ' + (info.label || key));
        inp.addEventListener('input', function () { state.ssoUrl[key] = inp.value.trim(); ssoDirty(); });
        r.text.appendChild(inp);
        if (utama) {
          var note = document.createElement('small');
          note.textContent = 'Pusat login semua aplikasi. Kosongkan agar dideteksi otomatis dari host ini; isi bila Data Siswa ada di alamat lain.';
          r.text.appendChild(note);
        }
      }
      if (!shown) {
        r.row.classList.add('is-off');
        var hid = document.createElement('small');
        hid.textContent = 'Tidak ditampilkan di halaman depan.';
        r.text.appendChild(hid);
      }
      if (!locked) {
        var act = document.createElement('div');
        act.className = 'app__actions';
        if (shown) {
          var rm = iconBtn('del', 'Hapus dari tampilan', 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', false, function () {
            if (!confirm('Hapus "' + (info.label || key) + '" dari halaman depan portal sekolah ini? Bisa ditampilkan lagi kapan saja.')) return;
            state.ssoTampil[key] = false;
            ssoDirty();
            renderSso();
          });
          rm.classList.add('icon-btn--danger');
          act.appendChild(rm);
        } else {
          var back = document.createElement('button');
          back.type = 'button';
          back.className = 'btn btn--ghost';
          back.textContent = 'Tampilkan';
          back.addEventListener('click', function () {
            state.ssoTampil[key] = true;
            ssoDirty();
            renderSso();
          });
          act.appendChild(back);
        }
        r.row.appendChild(act);
      }
      box.appendChild(r.row);
    });

    state.ssoCustom.forEach(function (c, i) {
      var r = ssoRow({
        name: c.nama, desc: c.deskripsi, icon: c.ikon || 'link',
        on: c.aktif !== false, locked: locked,
        onToggle: function (v) { c.aktif = v; }
      });
      var ur = document.createElement('div');
      ur.className = 'app__url';
      ur.textContent = c.url + (c.tampil === 'utama' ? ' \u00b7 halaman utama' : ' \u00b7 lewat menu');
      r.text.appendChild(ur);
      var kd = document.createElement('small');
      if (c.id) {
        kd.innerHTML = 'Kunci aplikasi: <code></code>';
        kd.querySelector('code').textContent = 'php api/sso-keys.php x-' + c.id;
      } else {
        kd.textContent = 'Simpan dulu untuk mendapatkan kode aplikasi dan kuncinya.';
      }
      r.text.appendChild(kd);
      if (!locked) {
        var act = document.createElement('div');
        act.className = 'app__actions';
        act.appendChild(iconBtn('edit', 'Ubah', 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z', false, function () { openSsoDialog(i); }));
        var del = iconBtn('del', 'Hapus', 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', false, function () {
          if (!confirm('Hapus "' + c.nama + '" dari single login?')) return;
          state.ssoCustom.splice(i, 1);
          ssoDirty();
          renderSso();
        });
        del.classList.add('icon-btn--danger');
        act.appendChild(del);
        r.row.appendChild(act);
      }
      box.appendChild(r.row);
    });
  }

  function openSsoDialog(i) {
    editingSso = i;
    var c = i >= 0 ? state.ssoCustom[i] : { nama: '', url: '', deskripsi: '', ikon: 'link', tampil: 'menu', receive: '', logout: '', tab_baru: false };
    var sel = $('s-ikon');
    if (!sel.options.length) {
      Object.keys(LABELS).forEach(function (k) {
        var o = document.createElement('option');
        o.value = k;
        o.textContent = LABELS[k];
        sel.appendChild(o);
      });
    }
    $('sso-dlg-title').textContent = i >= 0 ? 'Ubah Aplikasi Single Login' : 'Tambah Aplikasi Single Login';
    $('s-nama').value = c.nama;
    $('s-url').value = c.url;
    $('s-desc').value = c.deskripsi || '';
    $('s-ikon').value = ICONS[c.ikon] ? c.ikon : 'link';
    $('s-tampil').value = c.tampil === 'utama' ? 'utama' : 'menu';
    $('s-receive').value = c.receive === '/sso.php' ? '' : (c.receive || '');
    $('s-logout').value = c.logout || '';
    $('s-tab').checked = !!c.tab_baru;
    msg($('sso-dlg-msg'), '');
    $('sso-dialog').showModal();
    $('s-nama').focus();
  }

  $('btn-add-sso').addEventListener('click', function () {
    if (state.ssoCustom.length >= 20) { toast('Maksimal 20 aplikasi tambahan.', true); return; }
    openSsoDialog(-1);
  });
  $('sso-dlg-cancel').addEventListener('click', function () { $('sso-dialog').close(); });
  $('sso-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var nama = $('s-nama').value.trim();
    var url = $('s-url').value.trim();
    if (!nama) { msg($('sso-dlg-msg'), 'Nama aplikasi wajib diisi.'); return; }
    if (!/^https?:\/\/[^\s/]+/i.test(url) && !/^\/?[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\/?$/.test(url)) {
      msg($('sso-dlg-msg'), 'Alamat harus berupa link (https://\u2026) atau nama folder (mis. /absensi).');
      return;
    }
    var old = editingSso >= 0 ? state.ssoCustom[editingSso] : null;
    var item = {
      id: old ? old.id : '',
      nama: nama,
      url: url,
      deskripsi: $('s-desc').value.trim(),
      ikon: $('s-ikon').value,
      tampil: $('s-tampil').value,
      receive: $('s-receive').value.trim(),
      logout: $('s-logout').value.trim(),
      aktif: old ? old.aktif !== false : true,
      tab_baru: $('s-tab').checked
    };
    if (old) state.ssoCustom[editingSso] = item; else state.ssoCustom.push(item);
    ssoDirty();
    renderSso();
    $('sso-dialog').close();
  });

  $('btn-save-sso').addEventListener('click', function () {
    var btn = $('btn-save-sso');
    btn.disabled = true;
    api('save_sso', { body: { sso_aktif: state.ssoAktif, sso_url: state.ssoUrl, sso_tampil: state.ssoTampil, sso_custom: state.ssoCustom } })
      .then(function (j) {
        state.ssoAktif = j.sso_aktif || state.ssoAktif;
        state.ssoUrl = j.sso_url || state.ssoUrl;
        state.ssoTampil = j.sso_tampil || state.ssoTampil;
        state.ssoCustom = j.sso_custom || state.ssoCustom;
        renderSso();
        msg($('sso-msg'), 'Tersimpan. Berlaku untuk single login sekolah ini.', true);
        toast('Langganan aplikasi disimpan');
      })
      .catch(function (err) {
        btn.disabled = false;
        msg($('sso-msg'), err.message);
      });
  });

  function normalize(a) {
    return {
      id: a.id || '',
      nama: a.nama || '',
      url: a.url || '',
      deskripsi: a.deskripsi || '',
      ikon: ICONS[a.ikon] ? a.ikon : 'link',
      tampil: ['utama', 'menu', 'nonaktif'].indexOf(a.tampil) > -1 ? a.tampil : 'utama',
      tab_baru: a.tab_baru !== false
    };
  }

  function menuLabel() { return ($('menu-label').value || '').trim() || 'Aplikasi Lain'; }

  function markDirty() {
    state.dirty = true;
    $('btn-save-apps').disabled = false;
    msg($('apps-msg'), '');
  }

  /* ---------- Daftar ---------- */
  function render() {
    var ul = $('apps-list');
    ul.innerHTML = '';
    $('apps-empty').hidden = state.apps.length > 0;
    var label = menuLabel();
    $('label-preview').textContent = label;
    $('f-tampil').options[1].textContent = 'Lewat menu \u201c' + label + '\u201d';

    var mainCount = 0;
    state.apps.forEach(function (a, i) {
      var li = document.createElement('li');
      li.className = 'app' + (a.tampil === 'nonaktif' ? ' is-off' : '');

      var ic = document.createElement('div');
      ic.className = 'app__icon';
      ic.innerHTML = svg(a.ikon);

      var main = document.createElement('div');
      main.className = 'app__main';
      var nm = document.createElement('div');
      nm.className = 'app__name';
      nm.textContent = a.nama;
      var ur = document.createElement('div');
      ur.className = 'app__url';
      ur.textContent = a.url;
      main.appendChild(nm);
      main.appendChild(ur);
      if (a.deskripsi) {
        var ds = document.createElement('div');
        ds.className = 'app__desc';
        ds.textContent = a.deskripsi;
        main.appendChild(ds);
      }

      var sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Tampilan ' + a.nama);
      var overflow = a.tampil === 'utama' && ++mainCount > 3;
      [['utama', 'Halaman utama'], ['menu', label], ['nonaktif', 'Sembunyikan']].forEach(function (o) {
        var op = document.createElement('option');
        op.value = o[0];
        op.textContent = o[0] === 'utama' && overflow ? 'Halaman utama (masuk menu)' : o[1];
        if (o[0] === a.tampil) op.selected = true;
        sel.appendChild(op);
      });
      sel.addEventListener('change', function () { a.tampil = sel.value; markDirty(); render(); });

      var act = document.createElement('div');
      act.className = 'app__actions';
      act.appendChild(iconBtn('up', 'Naikkan', 'M18 15l-6-6-6 6', i === 0, function () { move(i, -1); }));
      act.appendChild(iconBtn('down', 'Turunkan', 'M6 9l6 6 6-6', i === state.apps.length - 1, function () { move(i, 1); }));
      act.appendChild(iconBtn('edit', 'Ubah', 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z', false, function () { openDialog(i); }));
      var del = iconBtn('del', 'Hapus', 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', false, function () {
        if (!confirm('Hapus "' + a.nama + '"?')) return;
        state.apps.splice(i, 1);
        markDirty();
        render();
      });
      del.classList.add('icon-btn--danger');
      act.appendChild(del);

      li.appendChild(ic);
      li.appendChild(main);
      li.appendChild(sel);
      li.appendChild(act);
      ul.appendChild(li);
    });
  }

  function iconBtn(cls, title, path, disabled, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-btn';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.disabled = !!disabled;
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
    b.addEventListener('click', fn);
    return b;
  }

  function move(i, d) {
    var j = i + d;
    if (j < 0 || j >= state.apps.length) return;
    var t = state.apps[i];
    state.apps[i] = state.apps[j];
    state.apps[j] = t;
    markDirty();
    render();
  }

  $('menu-label').addEventListener('input', function () { markDirty(); render(); });

  /* ---------- Dialog ---------- */
  function fillIconSelect() {
    var s = $('f-ikon');
    if (s.options.length) return;
    Object.keys(LABELS).forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = LABELS[k];
      s.appendChild(o);
    });
  }

  function openDialog(i) {
    editingIndex = i;
    var a = i >= 0 ? state.apps[i] : normalize({});
    $('dlg-title').textContent = i >= 0 ? 'Ubah Aplikasi' : 'Tambah Aplikasi';
    $('f-nama').value = a.nama;
    $('f-url').value = a.url;
    $('f-desc').value = a.deskripsi;
    $('f-ikon').value = a.ikon;
    $('f-tampil').value = a.tampil;
    $('f-tab').checked = a.tab_baru;
    msg($('dlg-msg'), '');
    $('app-dialog').showModal();
    $('f-nama').focus();
  }

  $('btn-add').addEventListener('click', function () {
    if (state.apps.length >= 40) { toast('Maksimal 40 tautan.', true); return; }
    openDialog(-1);
  });
  $('dlg-cancel').addEventListener('click', function () { $('app-dialog').close(); });

  $('app-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var nama = $('f-nama').value.trim();
    var url = $('f-url').value.trim();
    if (!nama) { msg($('dlg-msg'), 'Nama aplikasi wajib diisi.'); return; }
    if (!/^https?:\/\/[^\s/]+/i.test(url)) { msg($('dlg-msg'), 'Link harus diawali http:// atau https://'); return; }
    var item = {
      id: editingIndex >= 0 ? state.apps[editingIndex].id : '',
      nama: nama,
      url: url,
      deskripsi: $('f-desc').value.trim(),
      ikon: $('f-ikon').value,
      tampil: $('f-tampil').value,
      tab_baru: $('f-tab').checked
    };
    if (editingIndex >= 0) state.apps[editingIndex] = item; else state.apps.push(item);
    markDirty();
    render();
    $('app-dialog').close();
  });

  /* ---------- Simpan ---------- */
  $('btn-save-apps').addEventListener('click', function () {
    var btn = $('btn-save-apps');
    btn.disabled = true;
    api('save_apps', { body: { apps: state.apps, menu_label: ($('menu-label').value || '').trim() } })
      .then(function (j) {
        state.apps = (j.apps || []).map(normalize);
        state.menuLabel = j.menu_label || 'Aplikasi Lain';
        $('menu-label').value = state.menuLabel;
        state.dirty = false;
        render();
        msg($('apps-msg'), 'Tersimpan. Perubahan langsung tampil di halaman portal.', true);
        toast('Pengaturan portal disimpan');
      })
      .catch(function (err) {
        btn.disabled = false;
        msg($('apps-msg'), err.message);
      });
  });

  window.addEventListener('beforeunload', function (e) {
    if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  /* ---------- Tab ---------- */
  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) {
        var on = x === t;
        x.classList.toggle('is-active', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $('panel-apps').hidden = t.dataset.tab !== 'apps';
      $('panel-akun').hidden = t.dataset.tab !== 'akun';
      $('panel-admins').hidden = t.dataset.tab !== 'admins';
      $('panel-update').hidden = t.dataset.tab !== 'update';
      if (t.dataset.tab === 'admins') loadAdmins();
      if (t.dataset.tab === 'update') checkUpdate();
    });
  });

  /* ---------- Update aplikasi (Superadmin) ---------- */
  var UPDATE_API = '../api/update.php';

  function updCall(action, post, retried) {
    var init = { method: post ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } };
    if (post) { init.headers['Content-Type'] = 'application/json'; init.body = '{}'; }
    return fetch(UPDATE_API + '?action=' + action, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 403 && post && !retried && /Token keamanan/i.test(j.error || '')) {
          return api('me').then(function (m) {
            csrf = m.csrf || csrf;
            if (!m.logged_in) { showLogin(); return j; }
            return updCall(action, post, true);
          });
        }
        if (r.status === 401) showLogin();
        j._ok = r.ok;
        j._status = r.status;
        return j;
      });
    });
  }

  function showUpdateInfo(j) {
    $('upd-version').textContent = j.version || '-';
    $('upd-branch').textContent = j.branch || '-';
    $('upd-commit').textContent = j.commit || '-';
    $('upd-date').textContent = j.commit_date || '-';
    $('upd-remote').textContent = j.remote || '-';
  }

  function updLog(text) {
    var el = $('upd-log');
    el.textContent = text || '';
    el.hidden = !text;
  }

  function checkUpdate() {
    var chk = $('btn-upd-check');
    chk.disabled = true;
    $('btn-upd-pull').disabled = true;
    msg($('upd-msg'), 'Memeriksa pembaruan\u2026', true);
    $('upd-msg').classList.add('is-info');
    updLog('');
    updCall('status', false).then(function (j) {
      $('upd-msg').classList.remove('is-info');
      if (!j._ok) { msg($('upd-msg'), j.error || 'Gagal memeriksa update.'); return; }
      showUpdateInfo(j);
      msg($('upd-msg'), j.message, !!j.can_pull);
      updLog(j.detail);
      $('btn-upd-pull').disabled = !(j.can_pull && j.has_updates);
    }).catch(function () {
      $('upd-msg').classList.remove('is-info');
      msg($('upd-msg'), 'Tidak dapat menghubungi server.');
    }).then(function () { chk.disabled = false; });
  }

  $('btn-upd-check').addEventListener('click', checkUpdate);
  $('btn-upd-pull').addEventListener('click', function () {
    if (!confirm('Perbarui Portal dari GitHub sekarang?')) return;
    var btn = $('btn-upd-pull');
    btn.disabled = true;
    $('btn-upd-check').disabled = true;
    msg($('upd-msg'), 'Memperbarui\u2026', true);
    $('upd-msg').classList.add('is-info');
    updCall('pull', true).then(function (j) {
      $('upd-msg').classList.remove('is-info');
      if (!j._ok) {
        msg($('upd-msg'), j.error || 'Gagal memperbarui.');
        updLog(j.output);
        btn.disabled = false;
        return;
      }
      msg($('upd-msg'), j.message, true);
      updLog(j.output);
      toast('Portal diperbarui');
      $('upd-commit').textContent = j.commit || $('upd-commit').textContent;
      $('upd-version').textContent = j.version || $('upd-version').textContent;
    }).catch(function () {
      $('upd-msg').classList.remove('is-info');
      msg($('upd-msg'), 'Tidak dapat menghubungi server.');
      btn.disabled = false;
    }).then(function () { $('btn-upd-check').disabled = false; });
  });

  /* ---------- Ganti kata sandi ---------- */
  $('pw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var n1 = $('pw-new').value;
    if (n1 !== $('pw-new2').value) { msg($('pw-msg'), 'Kata sandi baru tidak sama.'); return; }
    api('change_password', { body: { current: $('pw-cur').value, username: $('pw-user').value.trim(), new: n1 } })
      .then(function (j) {
        $('pw-form').reset();
        setWho(j.username, state.role);
        msg($('pw-msg'), 'Kata sandi berhasil diubah.', true);
      })
      .catch(function (err) { msg($('pw-msg'), err.message); });
  });

  /* ---------- Kelola admin (Superadmin) ---------- */
  var resetId = '';

  function loadAdmins() {
    api('admins').then(function (j) { renderAdmins(j.admins || []); })
      .catch(function (err) { if (err.status !== 401) toast(err.message, true); });
  }

  function renderAdmins(list) {
    var ul = $('admins-list');
    ul.innerHTML = '';
    list.forEach(function (a) {
      var li = document.createElement('li');
      li.className = 'app app--admin';
      var ic = document.createElement('div');
      ic.className = 'app__icon';
      ic.innerHTML = svg(a.role === 'superadmin' ? 'star' : 'users');
      var main = document.createElement('div');
      main.className = 'app__main';
      var nm = document.createElement('div');
      nm.className = 'app__name';
      nm.textContent = a.username;
      var b = document.createElement('span');
      b.className = 'badge' + (a.role === 'superadmin' ? ' badge--super' : '');
      b.textContent = a.role === 'superadmin' ? 'Superadmin' : 'Admin';
      nm.appendChild(b);
      if (a.is_me) {
        var me = document.createElement('span');
        me.className = 'badge';
        me.textContent = 'Anda';
        nm.appendChild(me);
      }
      main.appendChild(nm);
      if (a.created) {
        var d = document.createElement('div');
        d.className = 'app__url';
        var dt = new Date(a.created);
        d.textContent = 'Dibuat ' + (isNaN(dt) ? a.created : dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }));
        main.appendChild(d);
      }
      var act = document.createElement('div');
      act.className = 'app__actions';
      if (!a.is_me) {
        act.appendChild(iconBtn('key', 'Atur ulang kata sandi', 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4', false, function () { openReset(a); }));
        if (a.role !== 'superadmin') {
          var del = iconBtn('del', 'Hapus admin', 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', false, function () {
            if (!confirm('Hapus akun admin "' + a.username + '"?')) return;
            api('delete_admin', { body: { id: a.id } }).then(function () { toast('Admin dihapus'); loadAdmins(); })
              .catch(function (err) { toast(err.message, true); });
          });
          del.classList.add('icon-btn--danger');
          act.appendChild(del);
        }
      }
      li.appendChild(ic);
      li.appendChild(main);
      li.appendChild(act);
      ul.appendChild(li);
    });
  }

  $('admin-form').addEventListener('submit', function (e) {
    e.preventDefault();
    api('add_admin', { body: { username: $('na-user').value.trim(), password: $('na-pass').value } })
      .then(function () {
        $('admin-form').reset();
        msg($('admin-msg'), 'Admin baru ditambahkan.', true);
        loadAdmins();
      })
      .catch(function (err) { msg($('admin-msg'), err.message); });
  });

  function openReset(a) {
    resetId = a.id;
    $('reset-who').textContent = 'Akun: ' + a.username;
    $('rs-pass').value = '';
    msg($('reset-msg'), '');
    $('reset-dialog').showModal();
    $('rs-pass').focus();
  }
  $('reset-cancel').addEventListener('click', function () { $('reset-dialog').close(); });
  $('reset-form').addEventListener('submit', function (e) {
    e.preventDefault();
    api('reset_admin_password', { body: { id: resetId, password: $('rs-pass').value } })
      .then(function () { $('reset-dialog').close(); toast('Kata sandi diatur ulang'); })
      .catch(function (err) { msg($('reset-msg'), err.message); });
  });

  init();
})();
