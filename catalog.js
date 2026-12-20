/* Releases, delivery and API settings. Runs after app.js has signed the user in. */
(() => {
  const start = () => {
    const { api, esc, $, $$, me, show } = window.Asy;
    const page = document.body.dataset.page;
    const admin = me.role === 'admin';
    const RL = { draft: 'Draft', in_review: 'In review', approved: 'Approved', live: 'Live', rejected: 'Rejected' };
    const RC = { draft: '', in_review: 'review', approved: 'approved', live: 'live', rejected: 'rejected' };
    const DL = { queued: 'Queued', delivering: 'Delivering', delivered: 'Delivered', live: 'Live', failed: 'Failed', takedown: 'Taken down' };
    const DC = { queued: '', delivering: 'review', delivered: 'sched', live: 'live', failed: 'rejected', takedown: 'rejected' };
    const hue = (t) => { let h = 0; for (const ch of String(t)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
    const cover = (r, size = '') => {
      const h = hue(r.title), ini = esc((r.title.trim()[0] || '?').toUpperCase());
      const bg = `background:linear-gradient(135deg,hsl(${h} 72% 46%),hsl(${(h + 55) % 360} 70% 20%))`;
      return `<span class="cover ${size}" style="${bg}"><span>${ini}</span>${r.artwork_url ? `<img src="${esc(r.artwork_url)}" alt="" loading="lazy">` : ''}</span>`;
    };
    document.addEventListener('error', (e) => { if (e.target.matches && e.target.matches('.cover img')) e.target.remove(); }, true);
    const chip = (cls, label) => `<span class="chip ${cls}">${esc(label)}</span>`;
    const dstat = (r) => ({ live: r.deliveries.filter((d) => d.status === 'live').length, done: r.deliveries.filter((d) => d.status === 'live' || d.status === 'delivered').length, total: r.deliveries.length });
    const fdate = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Not set');
    const fail = (x) => alert(x.message || 'Something went wrong.');
    const getAll = async () => (await api('GET', 'releases')).releases;

    // ================= OVERVIEW =================
    if (page === 'dashboard') {
      (async () => {
        const [releases, { stores }] = await Promise.all([getAll(), api('GET', 'stores')]);
        const all = releases.flatMap((r) => r.deliveries);
        const live = all.filter((d) => d.status === 'live').length;
        $('#k-total').textContent = releases.length;
        $('#k-live').textContent = releases.filter((r) => r.status === 'live').length;
        $('#k-review').textContent = releases.filter((r) => r.status === 'in_review').length;
        $('#k-stores').textContent = String(live);
        $('#recent').innerHTML = releases.length
          ? releases.slice(0, 6).map((r) => `<a class="rel" href="releases.html#r-${esc(r.id)}">${cover(r)}<span><b>${esc(r.title)}</b><small>${esc(r.artist)}</small>${chip(RC[r.status], RL[r.status])}</span></a>`).join('')
          : `<div class="empty"><p>Your catalog starts here.</p><p style="margin-top:7px">There are no releases in this account yet. Create your first release or import an existing catalog from another distributor using the API.</p><p style="margin-top:15px;display:flex;gap:9px;flex-wrap:wrap"><a class="btn btn-go" href="releases.html#new">Create a release</a><a class="btn" href="settings.html">Import a catalog</a></p></div>`;
        $('#tiles').innerHTML = stores.map((s) => {
          const d = all.filter((x) => x.store === s), l = d.filter((x) => x.status === 'live').length;
          const active = d.length ? `${l} live · ${d.length - l} processing` : 'Available destination';
          return `<div class="tile"><b>${esc(s)}</b><span>${active}</span><div class="prog"><i style="width:${d.length ? (l / d.length) * 100 : 0}%"></i></div></div>`;
        }).join('');
      })().catch(fail);
    }

    // ================= RELEASES =================
    if (page === 'releases') {
      let releases = [], filter = 'all';
      const builder = $('#builder'), form = $('#rel-form'), err = $('#r-err'), imp = $('#imp-msg'), wrap = $('#rel-wrap');
      const openB = (v) => { builder.hidden = !v; if (v) { $('#r-title').focus(); builder.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
      $('#new-btn').addEventListener('click', () => openB(builder.hidden));
      $('#cancel-btn').addEventListener('click', () => openB(false));
      api('GET', 'stores').then(({ stores }) => {
        $('#r-stores').innerHTML = stores.map((s) => `<label><input type="checkbox" name="stores" value="${esc(s)}" checked>${esc(s)}</label>`).join('');
      });
      const parseTracks = (txt) => txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const i = l.lastIndexOf(',');
        if (i > 0 && /^[A-Za-z0-9\s-]{12,16}$/.test(l.slice(i + 1).trim())) return { title: l.slice(0, i).trim(), isrc: l.slice(i + 1).trim() };
        return { title: l };
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); err.hidden = true;
        const mode = e.submitter && e.submitter.dataset.mode;
        const f = form.elements;
        const body = {
          title: f.title.value, artist: f.artist.value, type: f.type.value, release_date: f.date.value, genre: f.genre.value,
          label: f.label.value, upc: f.upc.value, artwork_url: f.art.value, tracks: parseTracks(f.tracks.value),
          stores: $$('input[name=stores]:checked', form).map((i) => i.value), status: 'draft'
        };
        try {
          const { release } = await api('POST', 'releases', body);
          if (mode === 'review') await api('POST', `releases/${release.id}/submit`);
          form.reset(); $$('input[name=stores]', form).forEach((i) => (i.checked = true)); openB(false); await load();
        } catch (x) { show(err, x.message); err.focus(); }
      });
      $('#imp-btn').addEventListener('click', () => $('#imp-file').click());
      $('#imp-file').addEventListener('change', async (e) => {
        const file = e.target.files[0]; if (!file) return;
        imp.hidden = true; imp.className = 'msg err';
        try {
          let j = JSON.parse(await file.text()); if (Array.isArray(j)) j = { releases: j };
          const r = await api('POST', 'releases/bulk', j);
          imp.className = r.errors.length ? 'msg err' : 'msg ok';
          show(imp, `Imported ${r.created} new and updated ${r.updated}.` + (r.errors.length ? ` ${r.errors.length} skipped: ` + r.errors.slice(0, 3).map((x) => `#${x.index + 1} ${x.error}`).join(' ') : ''));
          await load();
        } catch (x) { show(imp, x instanceof SyntaxError ? 'That file is not valid JSON.' : x.message); }
        e.target.value = '';
      });
      $$('[data-filter]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; render(); }));
      function render() {
        $$('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filter === filter));
        const list = filter === 'all' ? releases : releases.filter((r) => r.status === filter);
        if (!list.length) {
          wrap.innerHTML = `<div class="empty"><p>${releases.length ? 'No releases match this filter.' : 'No releases yet. Create one, or import your catalog from a JSON file or the API.'}</p></div>`; return;
        }
        const rows = list.map((r) => {
          const mine = admin || r.owner === me.username, ds = dstat(r);
          const acts = [];
          if (!admin && ['draft', 'rejected'].includes(r.status)) acts.push('<button class="btn btn-go btn-sm" data-act="submit">Submit</button>');
          if (admin && !['approved', 'live'].includes(r.status)) acts.push('<button class="btn btn-go btn-sm" data-act="approve">Approve</button>');
          if (admin && r.status !== 'rejected') acts.push('<button class="btn btn-sm" data-act="reject">Reject</button>');
          if (admin || ['draft', 'rejected'].includes(r.status)) acts.push('<button class="btn btn-danger btn-sm" data-act="delete">Delete</button>');
          return `<tr id="r-${esc(r.id)}" data-id="${esc(r.id)}"><td><div class="rcell">${cover(r, 'sm')}<div><b>${esc(r.title)}</b><br><span class="muted">${esc(r.artist)}</span>
            <details><summary>${r.tracks.length} track${r.tracks.length === 1 ? '' : 's'}</summary><ol class="tl">${r.tracks.map((t) => `<li>${esc(t.title)}${t.isrc ? ` <span class="muted">${esc(t.isrc)}</span>` : ''}</li>`).join('') || '<li>No tracks yet</li>'}</ol>${r.note ? `<p class="note">Note from review: ${esc(r.note)}</p>` : ''}</details></div></div></td>
            ${admin ? `<td>${esc(r.owner)}</td>` : ''}<td>${esc(r.type)}</td><td>${fdate(r.release_date)}</td><td>${chip(RC[r.status], RL[r.status])}</td>
            <td>${ds.total ? `${ds.live} / ${ds.total} live` : '–'}</td><td><div class="acts">${mine ? acts.join('') : ''}</div></td></tr>`;
        }).join('');
        wrap.innerHTML = `<div class="tbl"><table><caption class="skip">Releases</caption><thead><tr><th scope="col">Release</th>${admin ? '<th scope="col">Owner</th>' : ''}<th scope="col">Type</th><th scope="col">Release date</th><th scope="col">Status</th><th scope="col">Stores</th><th scope="col">Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`;
        if (location.hash.startsWith('#r-')) { const t = $(location.hash); if (t) { t.scrollIntoView({ block: 'center' }); } }
      }
      wrap.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const id = b.closest('tr').dataset.id, act = b.dataset.act; b.disabled = true;
        try {
          if (act === 'submit') await api('POST', `releases/${id}/submit`);
          else if (act === 'approve') await api('POST', `releases/${id}/status`, { status: 'approved' });
          else if (act === 'reject') { const note = prompt('Tell the artist what to fix (optional):'); if (note === null) { b.disabled = false; return; } await api('POST', `releases/${id}/status`, { status: 'rejected', note }); }
          else if (act === 'delete') { if (!confirm('Delete this release?')) { b.disabled = false; return; } await api('DELETE', `releases/${id}`); }
        } catch (x) { fail(x); }
        load();
      });
      async function load() { releases = await getAll(); render(); }
      load().catch(fail);
      if (location.hash === '#new') openB(true);
    }

    // ================= DELIVERY =================
    if (page === 'delivery') {
      const box = $('#delivery'), tiles = $('#tiles');
      const OPTS = Object.keys(DL);
      async function load() {
        const [releases, { stores }] = await Promise.all([getAll(), api('GET', 'stores')]);
        const all = releases.flatMap((r) => r.deliveries);
        tiles.innerHTML = stores.map((s) => {
          const d = all.filter((x) => x.store === s), l = d.filter((x) => x.status === 'live').length;
          return `<div class="tile" data-tilt><b>${esc(s)}</b><span>${d.length ? `${l} live of ${d.length}` : 'No deliveries yet'}</span><div class="prog"><i style="width:${d.length ? (l / d.length) * 100 : 0}%"></i></div></div>`;
        }).join('');
        const list = releases.filter((r) => ['approved', 'live'].includes(r.status));
        box.innerHTML = list.length ? list.map((r) => {
          const ds = dstat(r), pct = ds.total ? (ds.done / ds.total) * 100 : 0;
          return `<section class="dp" id="d-${esc(r.id)}"><div class="dp-head">${cover(r, 'md')}<div class="grow"><b>${esc(r.title)}</b><br><span class="muted">${esc(r.artist)}${admin ? ' · ' + esc(r.owner) : ''}</span></div>${chip(RC[r.status], RL[r.status])}
            <div class="dp-prog"><span>${ds.done} of ${ds.total} stores delivered</span><div class="prog"><i style="width:${pct}%"></i></div></div></div>
            <div class="stores">${r.deliveries.map((d) => `<div class="st"><div class="st-top"><b>${esc(d.store)}</b>${chip(DC[d.status], DL[d.status])}</div>
              ${d.url ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">Open live link</a>` : ''}${d.message ? `<small class="muted">${esc(d.message)}</small>` : ''}
              ${admin ? `<div class="st-ctl"><select class="field field-sm" data-id="${esc(r.id)}" data-store="${esc(d.store)}" aria-label="Status for ${esc(d.store)}">${OPTS.map((o) => `<option value="${o}"${o === d.status ? ' selected' : ''}>${DL[o]}</option>`).join('')}</select><button class="btn btn-sm" data-link data-id="${esc(r.id)}" data-store="${esc(d.store)}" data-url="${esc(d.url)}">Link</button></div>` : ''}</div>`).join('')}</div></section>`;
        }).join('') : `<div class="empty"><p>Approved releases show up here with their status in every store.</p>${admin ? '<p style="margin-top:8px">Approve a release from the Releases page to start delivery.</p>' : ''}</div>`;
      }
      const push = async (id, body) => { try { await api('POST', `releases/${id}/deliveries`, body); } catch (x) { fail(x); } load(); };
      box.addEventListener('change', (e) => { const s = e.target.closest('select[data-store]'); if (s) push(s.dataset.id, { store: s.dataset.store, status: s.value }); });
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-link]'); if (!b) return;
        const url = prompt('Link to this release in the store (https://...):', b.dataset.url || ''); if (url === null) return;
        push(b.dataset.id, { store: b.dataset.store, url });
      });
      load().catch(fail);
    }

    // ================= SETTINGS / API =================
    if (page === 'settings') {
      const list = $('#keys'), fresh = $('#key-new'), form = $('#key-form');
      const origin = location.origin;
      async function loadKeys() {
        const { keys } = await api('GET', 'keys');
        list.innerHTML = keys.length ? `<div class="tbl"><table><caption class="skip">API keys</caption><thead><tr><th scope="col">Name</th><th scope="col">Key</th><th scope="col">Created</th><th scope="col">Last used</th><th scope="col"><span class="skip">Actions</span></th></tr></thead><tbody>${keys.map((k) => `<tr data-id="${k.id}"><td>${esc(k.name)}</td><td><code>${esc(k.prefix)}…</code></td><td>${new Date(k.created).toLocaleDateString()}</td><td>${k.last_used ? new Date(k.last_used).toLocaleString() : 'Never'}</td><td><button class="btn btn-danger btn-sm" data-revoke>Revoke</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">No API keys yet.</p>';
      }
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const r = await api('POST', 'keys', { name: form.name.value });
          fresh.innerHTML = `<b>Copy your key now. It is only shown once.</b><span><code>${esc(r.key)}</code></span>`; fresh.hidden = false; fresh.focus(); form.reset(); await loadKeys(); fill(r.key);
        } catch (x) { fail(x); }
      });
      list.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-revoke]'); if (!b || !confirm('Revoke this key? Anything using it stops working.')) return;
        try { await api('DELETE', 'keys/' + b.closest('tr').dataset.id); } catch (x) { fail(x); } loadKeys();
      });
      const ex = (key) => `# 1. Import or update a catalog (up to 500 releases per request)
curl -X POST ${origin}/api/releases/bulk \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"releases":[{
    "external_id": "your-own-id-1",
    "title": "Release title",
    "artist": "Artist name",
    "type": "single",
    "release_date": "2027-01-15",
    "upc": "123456789012",
    "genre": "Pop",
    "label": "Label name",
    "artwork_url": "https://example.com/cover.jpg",
    "tracks": [{"title": "Track title", "isrc": "USABC2700001", "explicit": false}],
    "stores": ["Spotify", "Apple Music"],
    "status": "in_review"
  }]}'

# 2. Read your catalog and delivery status
curl ${origin}/api/releases -H "Authorization: Bearer ${key}"
${admin ? `
# 3. Admin keys only: import into a client's catalog, add "owner" to each release
#    "owner": "client-username"

# 4. Admin keys only: report delivery status for a store
curl -X POST ${origin}/api/releases/RELEASE_ID/deliveries \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"store": "Spotify", "status": "live", "url": "https://open.spotify.com/album/..."}'` : ''}`;
      const fill = (key) => { $('#doc').textContent = ex(key); };
      fill('YOUR_API_KEY');
      loadKeys().catch(fail);
    }
  };
  if (window.Asy) start(); else document.addEventListener('asy:ready', start);
})();
