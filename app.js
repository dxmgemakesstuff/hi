/* Asylium Distro front end. Talks to the server API in server.py. */
(() => {
  const PRICE = { monthly: 9.99, yearly: 100 };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function api(method, path, body) {
    const r = await fetch('/api/' + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    let d = {}; try { d = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Try again.'), { status: r.status });
    return d;
  }
  const page = document.body.dataset.page, need = document.body.dataset.require;

  // ---- mouse: glass lens, light and specular highlights ----
  if (document.body.dataset.theme !== 'clean' && matchMedia('(pointer:fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const spot = document.createElement('div'); spot.className = 'spot';
    const lens = document.createElement('div'); lens.className = 'lens';
    document.body.append(spot, lens);
    let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
    const loop = () => {
      x += (tx - x) * 0.3; y += (ty - y) * 0.3;
      lens.style.transform = `translate(${x}px,${y}px)`;
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.3 ? requestAnimationFrame(loop) : 0;
    };
    addEventListener('mousemove', (e) => {
      tx = e.clientX; ty = e.clientY;
      spot.style.setProperty('--mx', tx + 'px'); spot.style.setProperty('--my', ty + 'px');
      lens.classList.add('on');
      lens.classList.toggle('big', !!e.target.closest('a,button,input,select,textarea,summary,label'));
      const g = e.target.closest('.glass');
      if (g) { const r = g.getBoundingClientRect(); g.style.setProperty('--gx', e.clientX - r.left + 'px'); g.style.setProperty('--gy', e.clientY - r.top + 'px'); }
      if (!raf) raf = requestAnimationFrame(loop);
    }, { passive: true });
    document.addEventListener('mouseleave', () => lens.classList.remove('on'));
  }


  // ---- 3D tilt on [data-tilt] cards (dashboard theme only) ----
  if (document.body.dataset.theme === 'clean' && matchMedia('(pointer:fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let cur = null;
    const reset = (el) => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); el.style.setProperty('--ty', '0px'); el.style.setProperty('--glow', '0'); };
    document.addEventListener('pointermove', (e) => {
      const el = e.target.closest ? e.target.closest('[data-tilt]') : null;
      if (cur && cur !== el) reset(cur);
      cur = el; if (!el) return;
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', ((x - 0.5) * 9).toFixed(2) + 'deg');
      el.style.setProperty('--rx', ((0.5 - y) * 9).toFixed(2) + 'deg');
      el.style.setProperty('--ty', '-3px');
      el.style.setProperty('--gx', (x * 100).toFixed(1) + '%'); el.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
      el.style.setProperty('--glow', '1');
    }, { passive: true });
    document.addEventListener('pointerleave', () => { if (cur) reset(cur); cur = null; });
  }

  // ---- partner logo fallback (no inline handlers: the site's CSP blocks them) ----
  $$('.partner img').forEach((img) => {
    const fall = () => img.replaceWith(document.createTextNode('AudioSalad'));
    if (img.complete && !img.naturalWidth) fall(); else img.addEventListener('error', fall);
  });

  (async () => {
    let me = null;
    try { me = (await api('GET', 'me')).user; } catch (_) {}
    if (need && (!me || (need === 'admin' && me.role !== 'admin'))) {
      location.replace('login.html?next=' + encodeURIComponent(location.pathname.split('/').pop()));
      return;
    }
    document.body.classList.add('ready');
    $$('[data-user]').forEach((n) => { n.textContent = me ? me.username : ''; });
    $$('[data-initial]').forEach((n) => { n.textContent = me ? me.username[0].toUpperCase() : ''; });
    $$('[data-role]').forEach((n) => { n.textContent = me ? (me.role === 'admin' ? 'Admin' : 'Client') : ''; });
    $$('[data-admin-only]').forEach((n) => { n.hidden = !(me && me.role === 'admin'); });
    if (me) $$('.nav a[href="login.html"]').forEach((a) => { a.textContent = 'Dashboard'; a.href = me.role === 'admin' ? 'admin.html' : 'dashboard.html'; });
    $$('[data-logout]').forEach((b) => b.addEventListener('click', async () => { try { await api('POST', 'logout'); } catch (_) {} location.href = 'index.html'; }));

    const show = (el, text) => { el.textContent = text; el.hidden = false; };
    window.Asy = { api, esc, $, $$, me, show };
    document.dispatchEvent(new Event('asy:ready'));

    // ---- apply ----
    if (page === 'apply') {
      const form = $('#apply-form'), err = $('#apply-err'), done = $('#apply-done');
      const want = new URLSearchParams(location.search).get('plan');
      const pick = want && $(`input[name=plan][value="${want}"]`); if (pick) pick.checked = true;
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); err.hidden = true;
        const d = Object.fromEntries(new FormData(form));
        const bad = !d.name?.trim() ? 'Enter your name.' : !/^\S+@\S+\.\S+$/.test(d.email || '') ? 'Enter a valid email address.' : !d.project?.trim() ? 'Enter your artist or label name.' : !d.link?.trim() ? 'Add a link to your music (Spotify, SoundCloud or a catalog).' : !d.terms ? 'Confirm you own or control the rights to your music.' : '';
        if (bad) { show(err, bad); err.focus(); return; }
        const btn = form.querySelector('[type=submit]'); btn.disabled = true;
        try {
          await api('POST', 'apply', { type: d.type, name: d.name, email: d.email, project: d.project, link: d.link, about: d.about, plan: d.plan });
          form.hidden = true; done.hidden = false; done.focus();
        } catch (x) { show(err, x.message); err.focus(); }
        btn.disabled = false;
      });
    }

    // ---- login ----
    if (page === 'login') {
      if (me) { location.replace(me.role === 'admin' ? 'admin.html' : 'dashboard.html'); return; }
      const form = $('#login-form'), err = $('#login-err');
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); err.hidden = true;
        try {
          const { user } = await api('POST', 'login', { username: form.user.value, password: form.pass.value });
          const next = new URLSearchParams(location.search).get('next');
          location.href = /^[a-z]+\.html$/.test(next || '') && (next !== 'admin.html' || user.role === 'admin') ? next : (user.role === 'admin' ? 'admin.html' : 'dashboard.html');
        } catch (x) { show(err, x.message); }
      });
    }

    // ---- client dashboard ----
    if (page === 'settings') {
      $('#acc-user').textContent = me.username;
      $('#acc-email').textContent = me.email || 'Not set';
      $('#acc-plan').textContent = me.plan === 'yearly' ? 'Yearly, $100/year' : me.plan === 'monthly' ? 'Monthly, $9.99/month' : 'Admin account';
      const form = $('#pw-form'), msg = $('#pw-msg');
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); msg.hidden = true; msg.className = 'msg err';
        try {
          await api('POST', 'me/password', { current: form.current.value, new: form.next.value });
          msg.className = 'msg ok'; show(msg, 'Password changed.'); form.reset();
        } catch (x) { show(msg, x.message); }
      });
    }

    // ---- admin ----
    if (page === 'admin') {
      let filter = 'all', apps = [], users = [];
      const body = $('#app-rows'), tbl = $('#app-table'), empty = $('#app-empty'), creds = $('#creds');
      const fmt = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
      const money = (n) => '$' + n.toFixed(2);
      const showCreds = (who, c, emailed) => {
        creds.innerHTML = `<b>Account ready for ${esc(who)}</b>
          <span>Username: <code>${esc(c.username)}</code> Temporary password: <code>${esc(c.password)}</code></span>
          <span>${emailed ? 'This was emailed to them.' : 'Send these to them now. The password is not shown again.'}</span>`;
        creds.hidden = false; creds.focus();
      };
      async function load() {
        try { ({ applications: apps, users } = await api('GET', 'admin/applications')); } catch (x) { if (x.status === 401) location.reload(); return; }
        render();
      }
      function render() {
        const list = filter === 'all' ? apps : apps.filter((a) => a.status === filter);
        const ok = apps.filter((a) => a.status === 'approved');
        $('#s-pending').textContent = apps.filter((a) => a.status === 'pending').length;
        $('#s-approved').textContent = ok.length;
        $('#s-mrr').textContent = money(ok.reduce((s, a) => s + (a.plan === 'yearly' ? PRICE.yearly / 12 : PRICE.monthly), 0));
        $('#s-yearly').textContent = money(ok.filter((a) => a.plan === 'yearly').length * PRICE.yearly);
        $$('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filter === filter));
        tbl.hidden = !list.length; empty.hidden = !!list.length;
        $('#empty-text').textContent = apps.length ? 'No applications match this filter.' : 'No applications yet. They appear here when someone submits the Apply form.';
        body.innerHTML = list.map((a) => `<tr data-id="${esc(a.id)}">
          <td><b>${esc(a.name)}</b><br><a href="mailto:${esc(a.email)}">${esc(a.email)}</a>
            <details><summary>Details</summary><p><a href="${/^https?:\/\//.test(a.link) ? esc(a.link) : '#'}" rel="noopener" target="_blank">${esc(a.link)}</a><br>${esc(a.about) || 'No description.'}</p></details></td>
          <td>${a.type === 'label' ? 'Label' : 'Artist'}</td><td>${esc(a.project)}</td>
          <td>${a.plan === 'yearly' ? '$100/year' : '$9.99/month'}</td><td>${fmt(a.created)}</td>
          <td><span class="chip ${esc(a.status)}">${esc(a.status)}</span>${a.username ? `<br><span class="muted" style="font-size:13px">${esc(a.username)}</span>` : ''}</td>
          <td><div class="acts">
            ${a.status !== 'approved' ? '<button class="btn btn-go btn-sm" data-act="approved">Approve</button>' : ''}
            ${a.status !== 'rejected' ? '<button class="btn btn-sm" data-act="rejected">Reject</button>' : ''}
            <button class="btn btn-danger btn-sm" data-act="delete">Delete</button></div></td></tr>`).join('');
        $('#cl-empty').hidden = !!users.length; $('#cl-table').hidden = !users.length;
        $('#cl-rows').innerHTML = users.map((u) => `<tr data-uid="${u.id}"><td><b>${esc(u.username)}</b></td><td>${esc(u.email)}</td>
          <td>${u.plan === 'yearly' ? '$100/year' : '$9.99/month'}</td><td><span class="chip ${u.active ? 'approved' : 'rejected'}">${u.active ? 'active' : 'disabled'}</span></td>
          <td><button class="btn btn-sm" data-reset>Reset password</button></td></tr>`).join('');
      }
      body.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const tr = b.closest('tr'), id = tr.dataset.id, a = apps.find((x) => x.id === id);
        creds.hidden = true; b.disabled = true;
        try {
          if (b.dataset.act === 'delete') { if (!confirm('Delete this application?')) { b.disabled = false; return; } await api('DELETE', 'admin/applications/' + id); }
          else { const r = await api('POST', `admin/applications/${id}/status`, { status: b.dataset.act }); if (r.credentials) showCreds(a.name, r.credentials, r.emailed); }
        } catch (x) { alert(x.message); }
        load();
      });
      $('#cl-rows').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-reset]'); if (!b) return;
        const tr = b.closest('tr'); if (!confirm('Reset this client\'s password?')) return;
        try { const r = await api('POST', `admin/users/${tr.dataset.uid}/reset`); showCreds(r.username, r, false); } catch (x) { alert(x.message); }
      });
      $$('[data-filter]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; render(); }));
      $('#export-csv').addEventListener('click', () => {
        const rows = [['name', 'email', 'type', 'project', 'link', 'plan', 'status', 'applied'], ...apps.map((a) => [a.name, a.email, a.type, a.project, a.link, a.plan, a.status, a.created])];
        const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); l.download = 'asylium-applications.csv'; l.click();
      });
      load();
    }
  })();
})();
