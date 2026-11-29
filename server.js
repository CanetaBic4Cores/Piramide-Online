const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const START = 1000, HIT = 1.9, SEE = 6.5;
const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const server = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(page); });
const wss = new WebSocketServer({ server });
const tokens = new Map(), byId = new Map(), cos = new Map();
let coins = [], cid = 0;
const guards = [0, 1].map(i => ({ x: i ? -7 : 7, z: i ? -4 : 4, tx: 0, tz: 0 }));
const rnd = (a, b) => a + Math.random() * (b - a);
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const all = m => wss.clients.forEach(c => send(c, m));
const feed = t => all({ t: 'feed', text: t });
const money = n => 'R$ ' + n.toLocaleString('pt-BR');
const online = () => [...byId.values()].filter(p => p.ws);
const drop = (x, z, v, from) => { if (v > 0) coins.push({ id: ++cid, x: x + rnd(-.5, .5), z: z + rnd(-.5, .5), v, age: 0, from }); };
function pushCo() {
  all({ t: 'co', list: [...cos].map(([o, c]) => ({ o, on: byId.get(o).name, name: c.name, tre: c.tre, inv: c.inv })) });
}

wss.on('connection', ws => {
  let me = null;
  const fail = t => send(ws, { t: 'err', text: t });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join') {
      let p = m.token && tokens.get(m.token);
      if (!p) {
        if (byId.size >= 100) return fail('Sala cheia.');
        p = { token: crypto.randomUUID(), id: crypto.randomBytes(3).toString('hex'),
          name: String(m.name || 'Jogador').trim().slice(0, 16) || 'Jogador',
          x: 0, z: 5, ry: 0, cash: START, jail: 0, warn: 0, sp: 0, talk: 0, last: 0, ws: null };
        tokens.set(p.token, p); byId.set(p.id, p);
        feed(`${p.name} entrou com ${money(START)}`);
      }
      if (p.ws && p.ws !== ws) p.ws.close();
      p.ws = ws; me = p;
      send(ws, { t: 'me', id: p.id, token: p.token });
      return pushCo();
    }
    if (!me) return;
    if (m.t === 'mv') {
      if (me.jail > 0) return;
      me.x = Math.max(-9, Math.min(9, +m.x || 0)); me.z = Math.max(-7, Math.min(7.5, +m.z || 0)); me.ry = +m.ry || 0; return;
    }
    if (m.t === 'sp') { me.sp = m.v ? 1 : 0; return; }
    if (m.t === 'sig') { const o = byId.get(m.to); if (o) send(o.ws, { t: 'sig', from: me.id, d: m.d }); return; }
    if (m.t === 'chat') {
      const text = String(m.text || '').trim().slice(0, 200);
      if (text) { me.talk = 60; all({ t: 'chat', name: me.name, text }); } return;
    }
    if (m.t === 'hit') {
      const now = Date.now();
      if (me.jail > 0 || now - me.last < 400) return; me.last = now;
      let tg = null, bd = HIT;
      for (const p of online()) if (p !== me && p.jail <= 0) { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < bd) { bd = d; tg = p; } }
      if (!tg) return;
      if (guards.some(g => Math.hypot(g.x - me.x, g.z - me.z) < SEE)) {
        if (++me.warn >= 3) {
          me.warn = 0; me.jail = 200; const f = Math.round(me.cash * .1); me.cash -= f; me.x = 0; me.z = 7.4;
          drop(0, 7, f, me.id); feed(`🛡️ ${me.name} foi expulso por agressão. A multa (${money(f)}) caiu na entrada!`);
        } else send(ws, { t: 'feed', text: `🛡️ Agressão bloqueada! Aviso ${me.warn}/3` });
        return;
      }
      const a = Math.min(tg.cash, Math.max(1, Math.round(tg.cash * rnd(.05, .1)))); if (a <= 0) return;
      tg.cash -= a; drop(tg.x, tg.z, a, tg.id);
      all({ t: 'hit', a: me.id, v: tg.id });
      return feed(`👊 ${me.name} bateu em ${tg.name}! ${money(a)} caíram no chão`);
    }
    // ----- empresas -----
    const a = Math.floor(Number(m.amount));
    if (m.t === 'co') {
      if (!cos.has(me.id)) { const n = String(m.name || '').trim().slice(0, 24) || 'Empresa'; cos.set(me.id, { name: n, tre: 0, inv: {} }); feed(`🏢 ${me.name} abriu a empresa "${n}"`); }
    } else if (m.t === 'inv') {
      const c = cos.get(m.to);
      if (!c || m.to === me.id || !(a > 0) || a > me.cash) return fail('Investimento inválido.');
      me.cash -= a; c.tre += a; c.inv[me.id] = (c.inv[me.id] || 0) + a;
      feed(`📈 ${me.name} investiu ${money(a)} em "${c.name}"`);
    } else if (m.t === 'res') {
      const c = cos.get(m.to), s = c && c.inv[me.id]; if (!s) return;
      const v = Math.min(s, c.tre); if (v <= 0) return fail('O caixa está vazio. Será que foi golpe?');
      c.tre -= v; me.cash += v; c.inv[me.id] -= v; if (c.inv[me.id] <= 0) delete c.inv[me.id];
      feed(`↩️ ${me.name} resgatou ${money(v)} de "${c.name}"`);
    } else if (m.t === 'div') {
      const c = cos.get(me.id); if (!c || !(a > 0) || a > me.cash) return fail('Valor inválido.');
      const sum = Object.values(c.inv).reduce((x, y) => x + y, 0); if (!sum) return fail('Você não tem investidores.');
      let paid = 0;
      for (const [id, s] of Object.entries(c.inv)) { const part = Math.floor(a * s / sum), p = byId.get(id); if (p) { p.cash += part; paid += part; } }
      me.cash -= paid; feed(`🤝 ${me.name} pagou ${money(paid)} de dividendos aos investidores de "${c.name}"`);
    } else if (m.t === 'golpe') {
      const c = cos.get(me.id); if (!c || c.tre <= 0) return fail('Não há caixa para sacar.');
      const v = c.tre, n = Object.keys(c.inv).length; me.cash += v; c.tre = 0; c.inv = {};
      feed(`💀 GOLPE! ${me.name} sumiu com ${money(v)} de ${n} investidor(es) da "${c.name}"`);
    } else return;
    pushCo();
  });
  ws.on('close', () => { if (me && me.ws === ws) me.ws = null; });
});

setInterval(() => {
  guards.forEach(g => {
    const dx = g.tx - g.x, dz = g.tz - g.z, d = Math.hypot(dx, dz);
    if (d < .3) { g.tx = rnd(-9, 9); g.tz = rnd(-7, 7); } else { g.x += dx / d * .15; g.z += dz / d * .15; }
  });
  const ps = online();
  ps.forEach(p => { if (p.jail > 0) p.jail--; if (p.talk > 0) p.talk--; });
  coins = coins.filter(c => {
    c.age++;
    for (const p of ps) {
      if (p.jail > 0 || (p.id === c.from && c.age < 60)) continue;
      if (Math.hypot(p.x - c.x, p.z - c.z) < 1.1) { p.cash += c.v; return false; }
    }
    if (c.age > 600) { const o = byId.get(c.from); if (o) o.cash += c.v; return false; }
    return true;
  });
  const tot = [...byId.values()].reduce((s, p) => s + p.cash, 0) + [...cos.values()].reduce((s, c) => s + c.tre, 0) + coins.reduce((s, c) => s + c.v, 0);
  all({ t: 's', tot,
    p: ps.map(p => [p.id, p.name, +p.x.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), p.cash, p.sp || p.talk > 0 ? 1 : 0, p.jail > 0 ? 1 : 0]),
    g: guards.map(g => [+g.x.toFixed(2), +g.z.toFixed(2)]), c: coins.map(c => [c.id, +c.x.toFixed(2), +c.z.toFixed(2)]) });
}, 50);

server.listen(process.env.PORT || 3000, () => console.log('Rodando!'));
