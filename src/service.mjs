import http from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolveProject, rankSourceApps, copyPlacementRules, DEFAULT_TRADPLUS, resultBlock, planHash } from './planning.mjs';

const token = () => randomBytes(32).toString('base64url');
const digest = s => createHash('sha256').update(s).digest('hex');
const syntheticSource = [
  { id: 'SYNTHETIC_SOURCE_A', name: 'FR899' }, { id: 'SYNTHETIC_SOURCE_B', name: 'FR901' },
];
export function makeService({ port = 8787, now = () => Date.now(), live = null, fence = null } = {}) {
  const tickets = new Map(), sessions = new Map();
  function issue(owner, mode = 'synthetic', purpose='create') {
    const ticket = token(); tickets.set(digest(ticket), { owner, mode, purpose, expires: now() + 5 * 60_000 });
    return `http://127.0.0.1:${port}/#${ticket}`;
  }
  function send(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); }
  async function body(req) {
    let data = ''; for await (const chunk of req) { data += chunk; if (data.length > 32_000) throw new Error('REQUEST_TOO_LARGE'); }
    return JSON.parse(data || '{}');
  }
  const server = http.createServer(async (req, res) => {
    const release = fence?.enter();
    if (fence && !release) return send(res, 503, {error_code:'MIGRATION_PAUSED'});
    try {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const expected = `127.0.0.1:${port}`;
    if (req.headers.host !== expected) return send(res, 403, { error_code: 'HOST_REJECTED' });
    try {
      if (req.method === 'GET' && ['/', '/app.js', '/style.css'].includes(req.url)) {
        const file = req.url === '/' ? 'index.html' : req.url.slice(1);
        res.setHeader('Content-Type', file.endsWith('html') ? 'text/html; charset=utf-8' : file.endsWith('js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8');
        return res.end(await readFile(new URL(`../web/${file}`, import.meta.url)));
      }
      if (req.method !== 'POST') return send(res, 404, { error_code: 'NOT_FOUND' });
      if (req.headers.origin !== `http://${expected}` || !String(req.headers['content-type']).startsWith('application/json')) return send(res, 403, { error_code: 'ORIGIN_REJECTED' });
      const d = await body(req);
      if (req.url === '/api/session') {
        const key = digest(String(d.ticket || '')), t = tickets.get(key);
        tickets.delete(key);
        if (!t || t.expires < now()) return send(res, 403, { error_code: 'TICKET_EXPIRED' });
        const id = token(), csrf = token();
        sessions.set(id, { ...t, csrf, expires: now() + 60 * 60_000, step: 1 });
        res.setHeader('Set-Cookie', `assistant=${id}; HttpOnly; SameSite=Strict; Path=/`);
        return send(res, 200, { csrf, mode: t.mode, purpose:t.purpose });
      }
      const id = req.headers.cookie?.match(/(?:^|;\s*)assistant=([A-Za-z0-9_-]+)/)?.[1];
      const session = sessions.get(id);
      if (!session || session.expires < now() || req.headers['x-csrf-token'] !== session.csrf) return send(res, 403, { error_code: 'SESSION_REJECTED' });
      if (session.mode === 'live' && live) {
        if(req.url==='/api/init')return send(res,200,session.purpose==='credentials'?{configured:live.store.configured(session.owner),jobs:[],templates:[],toponCategories:{}}:await live.init(session.owner));
        if(req.url==='/api/bind')return send(res,200,await live.bind(session.owner,d));
        if(session.purpose==='credentials')return send(res,403,{error_code:'CREDENTIAL_SESSION_ONLY'});
        if(req.url==='/api/prepare'){session.prepared=await live.prepare(session.owner,d);return send(res,200,session.prepared);}
        if(req.url==='/api/source')return send(res,200,{placements:await live.source(session.owner,d.sourceId)});
        if(req.url==='/api/rules'){session.plan=await live.plan(session.owner,session.prepared,d);session.hash=planHash(session.plan);return send(res,200,{plan:session.plan,hash:session.hash});}
        if(req.url==='/api/execute'){
          if(d.confirmed!==true||d.hash!==session.hash||!session.plan)throw new Error();
          const plan=session.plan;session.plan=null;
          return send(res,200,await live.execute(session.owner,plan,d.hash));
        }
        if(req.url==='/api/jobs')return send(res,200,{jobs:live.store.list(session.owner).map(j=>live.view(j))});
        if(req.url==='/api/retry-delivery')return send(res,200,await live.retryDelivery(session.owner,d.id));
        if(req.url==='/api/template'){
          if(!session.plan)throw new Error();live.store.saveTemplate(session.owner,d.name,session.plan.rules);return send(res,200,{saved:true});
        }
        return send(res,404,{error_code:'NOT_FOUND'});
      }
      if(session.mode!=='synthetic')return send(res,409,{error_code:'LIVE_ADAPTERS_NOT_READY'});
      if (req.url === '/api/prepare') {
        if (!Array.isArray(d.platforms) || !d.platforms.length || d.platforms.some(v => !['topon', 'tradplus'].includes(v))) throw new Error('PLATFORM_REQUIRED');
        const fields = { '正式包名': 'invalid.synthetic.fixture', '商店url': 'https://example.invalid/synthetic-store' };
        const project = resolveProject([{ title: 'FR900（北京）', fields }], d.project);
        session.project = project; session.platforms = [...new Set(d.platforms)]; session.step = 2;
        return send(res, 200, { project, apps: rankSourceApps(syntheticSource, project.name), mode: 'synthetic' });
      }
      if (req.url === '/api/rules') {
        if (session.step < 2) throw new Error('STEP_ORDER_INVALID');
        if (session.platforms.includes('topon') && !syntheticSource.some(a => a.id === d.sourceId)) throw new Error('SOURCE_REQUIRED');
        const trafficGroups = [{ name: '默认流量', isDefault: true, priority: 0, conditions: [] }, { name: '合成地区分组', isDefault: false, priority: 1, conditions: [{ field: 'country', operator: 'in', values: ['SYNTHETIC_COUNTRY'] }] }];
        const topon = session.platforms.includes('topon') ? copyPlacementRules(['test-inter', 'inter'].map(name => ({ name, format: 'interstitial', trafficGroups }))) : [];
        const tradplus = session.platforms.includes('tradplus') ? structuredClone(DEFAULT_TRADPLUS) : [];
        session.plan = { mode: 'synthetic', project: session.project, sourceId: d.sourceId, topon, tradplus };
        session.hash = planHash(session.plan); session.step = 3;
        return send(res, 200, { plan: session.plan, hash: session.hash });
      }
      if (req.url === '/api/execute') {
        if (session.step !== 3 || d.hash !== session.hash || d.confirmed !== true) throw new Error('PLAN_CONFIRMATION_REQUIRED');
        session.step = 4;
        const results = {};
        for (const p of session.platforms) results[p] = { appId: `SYNTHETIC_${p}_APP`, ...(p==='topon'?{appKey:'SYNTHETIC_TOPON_APP_KEY'}:{}), units: session.plan[p].map((u, i) => ({ name: u.name, id: `SYNTHETIC_${p}_${i}` })) };
        const rows = resultBlock(session.project.name, results);
        return send(res, 200, { mode: 'synthetic', rows, stages: ['合成平台创建完成', '合成分组规则核对完成', '本机模板生成完成', '未写入飞书或工作台'] });
      }
      return send(res, 404, { error_code: 'NOT_FOUND' });
    } catch(e) {
      // Only code owned by this project may reach the local UI. Arbitrary errors,
      // platform bodies and traceback text never reach the response.
      const code=e?.constructor?.name==='LocalError'&&/^[A-Z][A-Z_]{2,70}$/.test(e.code)?e.code:'REQUEST_VALIDATION_FAILED';
      return send(res, 400, { error_code: code });
    }
    } finally { release?.(); }
  });
  // Expired capability tickets and sessions do not accumulate indefinitely.
  const cleanup = setInterval(() => {
    for (const [k, v] of tickets) if (v.expires < now()) tickets.delete(k);
    for (const [k, v] of sessions) if (v.expires < now()) sessions.delete(k);
  }, 60_000);
  cleanup.unref(); server.on('close', () => clearInterval(cleanup));
  return { server, issue };
}
