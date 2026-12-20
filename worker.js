const ITERATIONS = 600000;
const SESSION_SECONDS = 14 * 24 * 60 * 60;
const PRICE = { monthly: 9.99, yearly: 100 };

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new ApiError(status, message); };
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => new Uint8Array((s.match(/.{2}/g) || []).map((x) => parseInt(x, 16)));
const random = (n = 32) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); };
const digest = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const now = () => new Date().toISOString();
const clean = (v, n) => String(v ?? '').trim().slice(0, n);
const emailOK = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

async function hashPassword(password, saltHex = random(16)) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: ITERATIONS }, key, 256);
  return `pbkdf2$${ITERATIONS}$${saltHex}$${hex(bits)}`;
}
async function verifyPassword(password, stored) {
  try {
    const [kind, iterations, salt, expected] = stored.split('$');
    if (kind !== 'pbkdf2' || !iterations || !salt || !expected) return false;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: Number(iterations) }, key, 256);
    const actual = hex(bits);
    return actual.length === expected.length && [...actual].reduce((n, c, i) => n | (c.charCodeAt(0) ^ expected.charCodeAt(i)), 0) === 0;
  } catch { return false; }
}
async function ensureAdmin(env) {
  const existing = await env.DB.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").first();
  if (existing) return;
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 10) throw new Error('Set ADMIN_PASSWORD as a Cloudflare Worker secret (at least 10 characters) before using the account API.');
  const username = clean(env.ADMIN_USER || 'asylium', 40);
  await env.DB.prepare("INSERT OR IGNORE INTO users(username,email,pw,role,active,created) VALUES(?,NULL,?,'admin',1,?)")
    .bind(username, await hashPassword(env.ADMIN_PASSWORD), now()).run();
}
async function readBody(request) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > 32768) fail(413, 'Request too large.');
  let data;
  try { data = await request.json(); } catch { fail(400, 'Invalid JSON.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Invalid JSON.');
  return data;
}
function cookie(request) {
  const raw = request.headers.get('cookie') || '';
  const match = raw.split(';').map(x => x.trim()).find(x => x.startsWith('asy_sid='));
  return match ? decodeURIComponent(match.slice(8)) : null;
}
const setCookie = (token, maxAge) => `asy_sid=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
async function currentUser(request, env) {
  const token = cookie(request);
  if (!token) return null;
  return env.DB.prepare(`SELECT u.id,u.username,u.email,u.role,u.plan,u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>? AND u.active=1`)
    .bind(await digest(token), Math.floor(Date.now() / 1000)).first();
}
async function requireUser(request, env, admin = false) {
  const user = await currentUser(request, env);
  if (!user) fail(401, 'Please sign in.');
  if (admin && user.role !== 'admin') fail(403, 'Admins only.');
  return user;
}
async function rateLimit(env, key, max, windowSeconds) {
  const k = await digest(key);
  const since = Math.floor(Date.now() / 1000) - windowSeconds;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM rate_limits WHERE bucket=? AND created>?').bind(k, since).first();
  if (row.n >= max) fail(429, 'Too many attempts. Please wait and try again.');
  await env.DB.prepare('INSERT INTO rate_limits(bucket,created) VALUES(?,?)').bind(k, Math.floor(Date.now() / 1000)).run();
}
async function createSession(env, uid) {
  const token = random(32);
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').bind(await digest(token), uid, expires).run();
  return token;
}
const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email, role: u.role, plan: u.plan });

async function api(request, env) {
  await ensureAdmin(env);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const method = request.method;
  const origin = request.headers.get('origin');
  if (method !== 'GET' && origin && new URL(origin).host !== url.host) fail(403, 'Bad origin.');

  if (method === 'POST' && path === 'apply') {
    await rateLimit(env, `apply:${request.headers.get('cf-connecting-ip') || 'unknown'}`, 5, 3600);
    const d = await readBody(request);
    const a = { type: clean(d.type, 10), name: clean(d.name, 120), email: clean(d.email, 200).toLowerCase(), project: clean(d.project, 160), link: clean(d.link, 500), about: clean(d.about, 2000), plan: clean(d.plan, 10) };
    if (!['artist', 'label'].includes(a.type)) fail(400, 'Choose artist or label.');
    if (!a.name) fail(400, 'Enter your name.');
    if (!emailOK(a.email)) fail(400, 'Enter a valid email address.');
    if (!a.project) fail(400, 'Enter your artist or label name.');
    if (!a.link) fail(400, 'Add a link to your music.');
    if (!/^https?:\/\//i.test(a.link)) a.link = `https://${a.link}`;
    if (!Object.hasOwn(PRICE, a.plan)) fail(400, 'Choose a plan.');
    const pending = await env.DB.prepare("SELECT id FROM applications WHERE email=? AND status='pending' LIMIT 1").bind(a.email).first();
    if (pending) fail(409, 'You already have an application waiting for review.');
    await env.DB.prepare('INSERT INTO applications(id,type,name,email,project,link,about,plan,status,created) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .bind(random(8), a.type, a.name, a.email, a.project, a.link, a.about, a.plan, 'pending', now()).run();
    return json({ ok: true }, 201);
  }
  if (method === 'POST' && path === 'login') {
    const d = await readBody(request); const username = clean(d.username, 200).toLowerCase(); const password = String(d.password || '').slice(0, 200);
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    await rateLimit(env, `login-ip:${ip}`, 8, 900); await rateLimit(env, `login-name:${username}`, 8, 900);
    const u = await env.DB.prepare('SELECT * FROM users WHERE (lower(username)=? OR lower(email)=?) AND active=1 LIMIT 1').bind(username, username).first();
    if (!u || !(await verifyPassword(password, u.pw))) fail(401, 'Wrong username or password.');
    const token = await createSession(env, u.id);
    return json({ user: publicUser(u) }, 200, { 'set-cookie': setCookie(token, SESSION_SECONDS) });
  }
  if (method === 'POST' && path === 'logout') {
    const token = cookie(request); if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await digest(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': setCookie('', 0) });
  }
  if (method === 'GET' && path === 'me') {
    const u = await currentUser(request, env); return json({ user: u ? publicUser(u) : null });
  }
  if (method === 'POST' && path === 'me/password') {
    const u = await requireUser(request, env); const d = await readBody(request);
    const full = await env.DB.prepare('SELECT pw FROM users WHERE id=?').bind(u.id).first();
    if (!(await verifyPassword(String(d.current || ''), full.pw))) fail(400, 'Current password is wrong.');
    const next = String(d.new || ''); if (next.length < 10) fail(400, 'Use at least 10 characters for the new password.');
    await env.DB.prepare('UPDATE users SET pw=? WHERE id=?').bind(await hashPassword(next), u.id).run();
    return json({ ok: true });
  }
  if (method === 'GET' && path === 'admin/applications') {
    await requireUser(request, env, true);
    const applications = await env.DB.prepare('SELECT a.*,u.username FROM applications a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created DESC').all();
    const users = await env.DB.prepare("SELECT id,username,email,plan,active,created FROM users WHERE role='client' ORDER BY created DESC").all();
    return json({ applications: applications.results, users: users.results });
  }
  const statusMatch = path.match(/^admin\/applications\/([a-f0-9]+)\/status$/);
  if (method === 'POST' && statusMatch) {
    await requireUser(request, env, true); const d = await readBody(request); const status = clean(d.status, 10);
    if (!['pending', 'approved', 'rejected'].includes(status)) fail(400, 'Bad status.');
    const a = await env.DB.prepare('SELECT * FROM applications WHERE id=?').bind(statusMatch[1]).first();
    if (!a) fail(404, 'Application not found.');
    let uid = a.user_id || null, credentials = null;
    if (status === 'approved') {
      let user = uid ? await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(uid).first() : null;
      user = user || await env.DB.prepare("SELECT * FROM users WHERE lower(email)=lower(?) AND role='client'").bind(a.email).first();
      if (user) {
        uid = user.id;
        await env.DB.prepare('UPDATE users SET active=1,plan=? WHERE id=?').bind(a.plan, uid).run();
      } else {
        const base = (a.email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 20) || 'artist');
        let username = base, i = 1;
        while (await env.DB.prepare('SELECT id FROM users WHERE lower(username)=lower(?)').bind(username).first()) username = `${base}${++i}`;
        const password = random(9);
        const result = await env.DB.prepare("INSERT INTO users(username,email,pw,role,plan,active,created) VALUES(?,?,?,'client',?,1,?)")
          .bind(username, a.email, await hashPassword(password), a.plan, now()).run();
        uid = result.meta.last_row_id; credentials = { username, password };
      }
    } else if (status === 'rejected' && uid) {
      await env.DB.prepare("UPDATE users SET active=0 WHERE id=? AND role='client'").bind(uid).run();
      await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(uid).run();
    }
    await env.DB.prepare('UPDATE applications SET status=?,user_id=? WHERE id=?').bind(status, uid, a.id).run();
    return json({ ok: true, credentials, emailed: false });
  }
  const deleteMatch = path.match(/^admin\/applications\/([a-f0-9]+)$/);
  if (method === 'DELETE' && deleteMatch) {
    await requireUser(request, env, true);
    await env.DB.prepare('DELETE FROM applications WHERE id=?').bind(deleteMatch[1]).run();
    return json({ ok: true });
  }
  const resetMatch = path.match(/^admin\/users\/(\d+)\/reset$/);
  if (method === 'POST' && resetMatch) {
    await requireUser(request, env, true);
    const u = await env.DB.prepare("SELECT id,username FROM users WHERE id=? AND role='client'").bind(resetMatch[1]).first();
    if (!u) fail(404, 'Client not found.');
    const password = random(9);
    await env.DB.prepare('UPDATE users SET pw=? WHERE id=?').bind(await hashPassword(password), u.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(u.id).run();
    return json({ username: u.username, password });
  }
  const STORES=['Spotify','Apple Music','YouTube Music','Amazon Music','TIDAL','Deezer','Pandora','iHeartRadio','TikTok','Instagram & Facebook','SoundCloud','Snapchat'];
  const RS=['draft','in_review','approved','live','rejected'], DS=['queued','delivering','delivered','live','failed','takedown'];
  const bearer=request.headers.get('authorization')||''; let actor=null;
  if(bearer.startsWith('Bearer ')){const kh=await digest(bearer.slice(7).trim());actor=await env.DB.prepare('SELECT u.*,k.id AS kid FROM api_keys k JOIN users u ON u.id=k.user_id WHERE k.hash=? AND k.revoked=0 AND u.active=1').bind(kh).first();if(actor)await env.DB.prepare('UPDATE api_keys SET last_used=? WHERE id=?').bind(now(),actor.kid).run();}
  const who=async(admin=false)=>{const u=actor||await requireUser(request,env);if(admin&&u.role!=='admin')fail(403,'Admins only.');return u;};
  const catalog=async(u,id=null)=>{let q;if(u.role==='admin')q=id?env.DB.prepare('SELECT r.*,u.username AS owner FROM releases r JOIN users u ON u.id=r.user_id WHERE r.id=?').bind(id):env.DB.prepare('SELECT r.*,u.username AS owner FROM releases r JOIN users u ON u.id=r.user_id ORDER BY r.created DESC LIMIT 2000');else q=id?env.DB.prepare('SELECT r.*,u.username AS owner FROM releases r JOIN users u ON u.id=r.user_id WHERE r.id=? AND r.user_id=?').bind(id,u.id):env.DB.prepare('SELECT r.*,u.username AS owner FROM releases r JOIN users u ON u.id=r.user_id WHERE r.user_id=? ORDER BY r.created DESC LIMIT 2000').bind(u.id);const rows=id?[await q.first()].filter(Boolean):(await q.all()).results;const out=[];for(const r of rows)out.push({...r,tracks:JSON.parse(r.tracks||'[]'),stores:JSON.parse(r.stores||'[]'),deliveries:(await env.DB.prepare('SELECT * FROM deliveries WHERE release_id=? ORDER BY store').bind(r.id).all()).results});return out;};
  const upsert=async(u,d)=>{const title=clean(d.title,160),artist=clean(d.artist,160);if(!title||!artist)fail(400,'Release title and artist are required.');const ext=clean(d.external_id,120)||null;const old=ext?await env.DB.prepare('SELECT * FROM releases WHERE user_id=? AND external_id=?').bind(u.id,ext).first():null;const id=old?.id||random(10),stamp=now(),tracks=Array.isArray(d.tracks)?d.tracks.slice(0,100).map(t=>({title:clean(t.title,160),isrc:clean(t.isrc,16)})).filter(t=>t.title):[],stores=Array.isArray(d.stores)?[...new Set(d.stores.map(s=>clean(s,60)).filter(s=>STORES.includes(s)))]:[];await env.DB.prepare('INSERT INTO releases(id,user_id,external_id,title,artist,type,release_date,upc,label,genre,artwork_url,tracks,stores,status,note,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET external_id=excluded.external_id,title=excluded.title,artist=excluded.artist,type=excluded.type,release_date=excluded.release_date,upc=excluded.upc,label=excluded.label,genre=excluded.genre,artwork_url=excluded.artwork_url,tracks=excluded.tracks,stores=excluded.stores,updated=excluded.updated').bind(id,u.id,ext,title,artist,['single','ep','album'].includes(d.type)?d.type:'single',clean(d.release_date,10),clean(d.upc,20),clean(d.label,120),clean(d.genre,80),clean(d.artwork_url,1000),JSON.stringify(tracks),JSON.stringify(stores),old?.status||'draft',old?.note||'',old?.created||stamp,stamp).run();return{id,created:!old};};
  if(path==='stores'&&method==='GET')return json({stores:STORES});
  if(path==='keys'&&['GET','POST'].includes(method)){const u=await who();if(actor)fail(403,'Manage API keys while signed in.');if(method==='GET')return json({keys:(await env.DB.prepare('SELECT id,name,prefix,created,last_used FROM api_keys WHERE user_id=? AND revoked=0 ORDER BY created DESC').bind(u.id).all()).results});const d=await readBody(request),n=await env.DB.prepare('SELECT COUNT(*) AS n FROM api_keys WHERE user_id=? AND revoked=0').bind(u.id).first();if(n.n>=10)fail(400,'Maximum 10 active keys.');const key='asy_'+random(30),name=clean(d.name,60)||'API key';await env.DB.prepare('INSERT INTO api_keys(user_id,name,prefix,hash,created) VALUES(?,?,?,?,?)').bind(u.id,name,key.slice(0,10),await digest(key),now()).run();return json({key,name},201);}
  const keyDel=path.match(/^keys\/(\d+)$/);if(keyDel&&method==='DELETE'){const u=await who();if(actor)fail(403,'Manage API keys while signed in.');await env.DB.prepare('UPDATE api_keys SET revoked=1 WHERE id=? AND user_id=?').bind(keyDel[1],u.id).run();return json({ok:true});}
  if(path==='releases'&&method==='GET'){const u=await who();return json({releases:await catalog(u)});}
  if(path==='releases'&&method==='POST'){const u=await who();if(actor)fail(403,'Use bulk import with API keys.');const r=await upsert(u,await readBody(request));return json({release:(await catalog(u,r.id))[0],created:r.created},r.created?201:200);}
  if(path==='releases/bulk'&&method==='POST'){const u=await who(),d=await readBody(request);if(!Array.isArray(d.releases)||!d.releases.length)fail(400,'Send releases array.');if(d.releases.length>500)fail(400,'Maximum 500 releases per request.');const result={created:0,updated:0,errors:[]};for(let i=0;i<d.releases.length;i++){try{const r=await upsert(u,d.releases[i]);result[r.created?'created':'updated']++;}catch(e){result.errors.push({index:i,error:e.message});}}return json(result);}
  const rm=path.match(/^releases\/([a-f0-9]+)(?:\/(submit|status|deliveries))?$/);if(rm){const u=await who(),id=rm[1],act=rm[2]||'',r=(await catalog(u,id))[0];if(!r)fail(404,'Release not found.');if(!act&&method==='GET')return json({release:r});if(!act&&method==='DELETE'){if(u.role!=='admin'&&!['draft','rejected'].includes(r.status))fail(409,'Only drafts and rejected releases can be deleted.');await env.DB.prepare('DELETE FROM releases WHERE id=?').bind(id).run();return json({ok:true});}if(act==='submit'&&method==='POST'){if(!r.tracks.length)fail(400,'Add at least one track before submitting.');if(!['draft','rejected'].includes(r.status))fail(409,'Already submitted.');await env.DB.prepare("UPDATE releases SET status='in_review',note='',updated=? WHERE id=?").bind(now(),id).run();return json({release:(await catalog(u,id))[0]});}if(act==='status'&&method==='POST'){if(u.role!=='admin')fail(403,'Admins only.');const d=await readBody(request),s=clean(d.status,20);if(!RS.includes(s))fail(400,'Invalid status.');await env.DB.prepare('UPDATE releases SET status=?,note=?,updated=? WHERE id=?').bind(s,clean(d.note,500),now(),id).run();if(s==='approved')for(const store of (r.stores.length?r.stores:STORES))await env.DB.prepare("INSERT OR IGNORE INTO deliveries(release_id,store,status,url,message,updated) VALUES(?,?,'queued','','',?)").bind(id,store,now()).run();return json({release:(await catalog(u,id))[0]});}if(act==='deliveries'&&method==='POST'){if(u.role!=='admin')fail(403,'Admins only.');const d=await readBody(request),items=Array.isArray(d.deliveries)?d.deliveries:[d];for(const x of items.slice(0,100)){const s=clean(x.store,60),st=clean(x.status,20),link=clean(x.url,1000);if(!STORES.includes(s)||!DS.includes(st))fail(400,'Invalid store or status.');if(link&&!/^https?:\/\//i.test(link))fail(400,'Invalid store URL.');await env.DB.prepare('INSERT INTO deliveries(release_id,store,status,url,message,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(release_id,store) DO UPDATE SET status=excluded.status,url=excluded.url,message=excluded.message,updated=excluded.updated').bind(id,s,st,link,clean(x.message,300),now()).run();}const live=await env.DB.prepare("SELECT 1 FROM deliveries WHERE release_id=? AND status='live' LIMIT 1").bind(id).first();await env.DB.prepare('UPDATE releases SET status=?,updated=? WHERE id=?').bind(live?'live':'approved',now(),id).run();return json({release:(await catalog(u,id))[0]});}}
  fail(404, 'Not found.');
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) return await api(request, env);
      return env.ASSETS.fetch(request);
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status);
      console.error('Asylium Worker error:', error);
      return json({ error: 'Server configuration error. Check the Worker logs and D1 setup.' }, 500);
    }
  },
};
