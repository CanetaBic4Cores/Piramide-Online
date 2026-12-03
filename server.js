const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const START = 1000, HIT = 1.9, SEE = 6.5;
const GR = new Set(['lobby', 'cassino', 'banco']);                 // salas com seguranças
const ROOMS = new Set(['lobby', 'cassino', 'clube', 'banco']);
const UP = { loja: [300, 3], esc: [1000, 12], fab: [3000, 40] };            // custo, renda por 10s
const RK = { bala: [10, 1.15, 'Revender bala na feira'], muamba: [45, 2.2, 'Muamba paraguaia na 25 de Março'],
  cripto: [70, 4, 'Cripto duvidosa'], carga: [85, 8, 'Carga misteriosa do porto'] };  // risco %, multiplicador
const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const adminPage = (() => { try { return fs.readFileSync(path.join(__dirname, 'public', 'admin.html')); } catch { return Buffer.from('admin.html não encontrado'); } })();
const editorPage = (() => { try { return fs.readFileSync(path.join(__dirname, 'public', 'editor.html')); } catch { return Buffer.from('editor.html não encontrado'); } })();
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u === '/rooms.json') { r.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return r.end(JSON.stringify(RL, null, 1)); }
  if (u.startsWith('/admin/')) return adminApi(q, r, u);
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  r.end(u === '/editor' ? editorPage : u === '/admin' ? adminPage : page);
});
const wss = new WebSocketServer({ server });
const tokens = new Map(), byId = new Map(), cos = new Map();
const banned = new Set(), bannedNames = new Set();      // banimentos feitos pelo admin
let coins = [], cid = 0, tk = 0;
// ----- layouts das salas: lidos de rooms.json (editável em /editor) -----
const DEFAULT_ROOMS = {"lobby": {"w": 20, "d": 16, "floor": "#8a6a4a", "wall": "#d8d2c4", "bg": "#1b2430", "door": {"wall": "N", "pos": 0, "w": 2}, "guards": 2, "see": 6.5, "ring": null, "boxes": [{"x": 0, "z": 0, "w": 7, "d": 2.6, "h": 1.1, "y": 0, "rot": 0, "kind": "", "face": "S", "c": "#3b2a1e"}]}, "cassino": {"w": 20, "d": 16, "floor": "#3a1050", "wall": "#6a2a8a", "bg": "#120818", "door": {"wall": "N", "pos": 0, "w": 2}, "guards": 2, "see": 6.5, "ring": null, "boxes": [{"x": -4, "z": 0, "w": 3, "d": 2, "h": 1.1, "y": 0, "rot": 0, "kind": "blackjack", "face": "S", "c": "#0a6a2a"}, {"x": 4, "z": 0, "w": 3, "d": 2, "h": 1.1, "y": 0, "rot": 0, "kind": "blackjack", "face": "S", "c": "#0a6a2a"}, {"x": -8, "z": -7.3, "w": 1, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "slot", "face": "S", "c": "#ff3366"}, {"x": -6, "z": -7.3, "w": 1, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "slot", "face": "S", "c": "#ff3366"}, {"x": -4, "z": -7.3, "w": 1, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "slot", "face": "S", "c": "#ff3366"}, {"x": 4, "z": -7.3, "w": 1, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "slot", "face": "S", "c": "#ff3366"}, {"x": 6, "z": -7.3, "w": 1, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "slot", "face": "S", "c": "#ff3366"}, {"x": 8, "z": -7.3, "w": 1, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "slot", "face": "S", "c": "#ff3366"}]}, "clube": {"w": 20, "d": 16, "floor": "#3a0a0a", "wall": "#1a0505", "bg": "#080202", "door": {"wall": "N", "pos": 0, "w": 2}, "guards": 2, "see": 10, "ring": {"x": 0, "z": 0, "w": 8, "d": 8}, "boxes": [{"x": 0, "z": 0, "w": 0.4, "d": 0.4, "h": 0.4, "y": 2.8, "rot": 0, "kind": "", "face": "S", "c": "#ffaa00"}]}, "banco": {"w": 20, "d": 16, "floor": "#b8b2a0", "wall": "#e8e2d0", "bg": "#202a36", "door": {"wall": "N", "pos": 0, "w": 2}, "guards": 2, "see": 6.5, "ring": null, "boxes": [{"x": 0, "z": -3, "w": 10, "d": 1.2, "h": 1.1, "y": 0, "rot": 0, "kind": "", "face": "S", "c": "#4a3b2a"}, {"x": 0, "z": -3, "w": 10.2, "d": 1.4, "h": 0.1, "y": 1.1, "rot": 0, "kind": "", "face": "S", "c": "#c9a227"}, {"x": -6, "z": -6, "w": 1.2, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "", "face": "S", "c": "#2a5a8a"}, {"x": 6, "z": -6, "w": 1.2, "d": 0.8, "h": 2, "y": 0, "rot": 0, "kind": "", "face": "S", "c": "#3a8a4a"}, {"x": 0, "z": 7.7, "w": 12, "d": 0.3, "h": 4, "y": 0.8, "rot": 0, "kind": "telao", "face": "N", "c": "#111418"}]}};
const ROOM_KEYS = ['lobby', 'cassino', 'clube', 'banco'], HEX = /^#[0-9a-f]{6}$/i;
const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
function sanitizeRooms(src) {
  const out = {};
  for (const k of ROOM_KEYS) {
    const d = DEFAULT_ROOMS[k], s = (src && typeof src[k] === 'object' && src[k]) || {};
    const col = (v, def) => HEX.test(v) ? v : def;
    const L = { w: num(s.w, 8, 60, d.w), d: num(s.d, 8, 60, d.d), floor: col(s.floor, d.floor), wall: col(s.wall, d.wall), bg: col(s.bg, d.bg),
      guards: Math.round(num(s.guards, 0, 6, d.guards)), see: num(s.see, 2, 30, d.see) };
    const dr = s.door || d.door, wl = ['N', 'S', 'E', 'W'].includes(dr.wall) ? dr.wall : d.door.wall, dw = num(dr.w, 1, 6, 2);
    const len = wl === 'N' || wl === 'S' ? L.w : L.d, lim = Math.max(0, len / 2 - dw / 2 - .3);
    L.door = { wall: wl, w: dw, pos: num(dr.pos, -lim, lim, 0) };
    L.boxes = (Array.isArray(s.boxes) ? s.boxes : d.boxes).slice(0, 80).map(b => ({ x: num(b.x, -40, 40, 0), z: num(b.z, -40, 40, 0),
      w: num(b.w, .1, 40, 1), d: num(b.d, .1, 40, 1), h: num(b.h, .05, 6, 1), y: num(b.y, 0, 6, 0), rot: num(b.rot, -360, 360, 0),
      kind: ['blackjack', 'slot', 'telao'].includes(b.kind) ? b.kind : '', face: ['N', 'S', 'E', 'W'].includes(b.face) ? b.face : 'S', c: col(b.c, '#888888') }));
    const rg = 'ring' in s ? s.ring : d.ring;
    L.ring = rg ? { x: num(rg.x, -40, 40, 0), z: num(rg.z, -40, 40, 0), w: num(rg.w, 2, 40, 8), d: num(rg.d, 2, 40, 8) } : null;
    out[k] = L;
  }
  return out;
}
let RL;
try { RL = sanitizeRooms(JSON.parse(fs.readFileSync(path.join(__dirname, 'rooms.json'), 'utf8'))); } catch { RL = sanitizeRooms({}); }
const doorInfo = L => {   // ponto da porta na parede + ponto de nascimento (2,6 à frente da porta)
  const d = L.door, hw = L.w / 2, hd = L.d / 2;
  const m = { N: { x: d.pos, z: -hd, nx: 0, nz: 1 }, S: { x: d.pos, z: hd, nx: 0, nz: -1 }, E: { x: hw, z: d.pos, nx: -1, nz: 0 }, W: { x: -hw, z: d.pos, nx: 1, nz: 0 } }[d.wall];
  return { ...m, sx: m.x + m.nx * 2.6, sz: m.z + m.nz * 2.6 };
};
const bounds = L => ({ x0: -L.w / 2 + 1, x1: L.w / 2 - 1, z0: -L.d / 2 + 1, z1: L.d / 2 - 1 });
const setSpawn = p => { const di = doorInfo(RL[p.room]); p.x = di.sx; p.z = di.sz; p.lastMv = Date.now(); };
// proximidade de jogos: mesa de blackjack (perto de qualquer lado) ou frente do caça-níquel
const nearBox = (p, kind) => {
  const L = RL[p.room]; if (!L) return null;
  for (const b of L.boxes) {
    if (b.kind !== kind) continue;
    const t = (b.rot || 0) * Math.PI / 180, dx = p.x - b.x, dz = p.z - b.z;
    const xl = dx * Math.cos(t) - dz * Math.sin(t), zl = dx * Math.sin(t) + dz * Math.cos(t);
    if (kind === 'blackjack') { if (Math.hypot(Math.max(Math.abs(xl) - b.w / 2, 0), Math.max(Math.abs(zl) - b.d / 2, 0)) <= 2.6) return b; }
    else {
      const n = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[b.face || 'S'], fwd = xl * n[0] + zl * n[1], lat = Math.abs(xl * n[1] - zl * n[0]);
      const hn = n[0] ? b.w / 2 : b.d / 2, hl = n[0] ? b.d / 2 : b.w / 2;
      if (fwd >= hn - .3 && fwd <= hn + 2.6 && lat <= hl + 1) return b;
    }
  }
  return null;
};
const roomGuards = {};
function initGuards() {
  for (const k of ROOM_KEYS) {
    const L = RL[k], b = bounds(L);
    roomGuards[k] = Array.from({ length: L.guards }, () => { const x = rnd(b.x0, b.x1), z = rnd(b.z0, b.z1); return { x, z, tx: x, tz: z }; });
  }
}

const rnd = (a, b) => a + Math.random() * (b - a);
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
initGuards();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const all = m => wss.clients.forEach(c => send(c, m));
const feed = t => all({ t: 'feed', text: t });
const money = n => 'R$ ' + n.toLocaleString('pt-BR');
const online = () => [...byId.values()].filter(p => p.ws);
const drop = (x, z, v, from, room) => { if (v > 0) coins.push({ id: ++cid, x: x + rnd(-.5, .5), z: z + rnd(-.5, .5), v, age: 0, from, room }); };
const incOf = p => Object.entries((cos.get(p.id) || { up: {} }).up).reduce((s, [k, n]) => s + UP[k][1] * n, 0);
const ucost = (c, k) => Math.ceil(UP[k][0] * Math.pow(1.15, c ? (c.up[k] || 0) : 0));   // +15% a cada compra
const isCheat = p => norm(p.name) === 'daniel vorcaro' && !!cos.get(p.id) && norm(cos.get(p.id).name) === 'banco master ltda';
const lm = p => 0.5 + p.rep / 100;   // renda legítima: reputação 0 => x0,5 | 50 => x1 | 100 => x1,5
const rm = p => 1.5 - p.rep / 100;   // lucro dos investimentos perigosos: 0 => x1,5 | 50 => x1 | 100 => x0,5
const SKINS = ['#ffdbac', '#f0c8a0', '#e0ac69', '#c68642', '#8d5524', '#5c3a21'], HATS = ['nenhum', 'bone', 'gorro', 'coroa', 'cartola'], GLS = ['nenhum', 'redondo', 'quadrado', 'escuros', 'monoculo'], OUTFITS = ['camiseta', 'jaqueta', 'blazer'];
const card = () => 1 + Math.floor(Math.random() * 52);   // 1-52: rank = ((c-1)%13)+1, naipe = floor((c-1)/13)
const rk = c => ((c - 1) % 13) + 1;
const val = h => { let s = 0, a = 0; for (const c of h) { const r = rk(c); s += r > 10 ? 10 : r === 1 ? 11 : r; if (r === 1) a++; } while (s > 21 && a) { s -= 10; a--; } return s; };
const rep = (p, d) => { p.rep = Math.max(0, Math.min(100, p.rep + d)); };
function checkUnlock(p) {      // cartola (R$ 2.000) e monóculo (R$ 5.000): liberados para sempre ao atingir o patrimônio
  const w = p.cash + p.bank; if (w > p.peak) p.peak = w;
  if (p.peak >= 2000 && !p.u1) { p.u1 = 1; if (p.look.hat === 'nenhum') p.look.hat = 'cartola'; send(p.ws, { t: 'feed', text: '🎩 Você desbloqueou a cartola! Troque acessórios em ☰ Menu → Personagem.' }); }
  if (p.peak >= 5000 && !p.u2) { p.u2 = 1; if (p.look.gl === 'nenhum') p.look.gl = 'monoculo'; send(p.ws, { t: 'feed', text: '🧐 Você desbloqueou o monóculo!' }); }
}
function bjEnd(p, how) {
  const b = p.bj; b.done = 1; let pay = 0;
  if (how === 'bust') b.msg = 'Estourou! A casa ganhou.';
  else {
    while (val(b.d) < 17) b.d.push(card());
    const pv = val(b.p), dv = val(b.d);
    if (how === 'bj' && dv !== 21) { pay = Math.floor(b.bet * 2.5); b.msg = 'Blackjack! Paga 3:2'; }
    else if (dv > 21 || pv > dv) { pay = b.bet * 2; b.msg = 'Você ganhou!'; }
    else if (pv === dv) { pay = b.bet; b.msg = 'Empate, aposta devolvida.'; }
    else b.msg = 'A casa ganhou.';
  }
  p.cash += pay;
  if (pay - b.bet >= 200) feed(`🃏 ${p.name} ganhou ${money(pay - b.bet)} no blackjack!`);
}
const priv = p => ({ t: 'me2', rep: p.rep, bank: p.bank, inc: incOf(p), up: (cos.get(p.id) || {}).up || {}, room: p.room, cheat: isCheat(p), vip: !!p.vip, lucky: !!p.lucky, look: p.look, unl: { hat: p.peak >= 2000, gl: p.peak >= 5000 }, lm: lm(p), rm: rm(p), pos: p.pos,
  ucosts: Object.fromEntries(Object.keys(UP).map(k => [k, ucost(cos.get(p.id), k)])),
  pend: p.pend.map(x => ({ n: x.n, left: Math.max(0, Math.ceil((x.at - Date.now()) / 1000)) })),
  bj: p.bj && { p: p.bj.p, d: p.bj.done ? p.bj.d : [p.bj.d[0]], done: p.bj.done, msg: p.bj.msg, bet: p.bj.bet } });
const pushPriv = p => send(p.ws, priv(p));
const sendRoster = () => all({ t: 'roster', list: [...byId.values()].map(p => ({ id: p.id, name: p.name })) });
// ----- bolsa de valores -----
const stocks = new Map();
const roomSend = (room, m) => online().forEach(p => p.room === room && send(p.ws, m));
const toBolsa = m => online().forEach(p => p.room === 'banco' && send(p.ws, m));
function stepNpc(s) {
  const r = (Math.random() + Math.random() + Math.random() - 1.5) * 2 * s.vol;
  let f = 1 + r + (s.base - s.price) / s.base * 0.01;
  if (Math.random() < .015) f *= 1 + (Math.random() < .5 ? -1 : 1) * rnd(.05, .1);
  s.price = +Math.max(1, s.price * f).toFixed(2);
}
[['TLBR', 'Telecomunicações Brasileiras S.A.', 32, .02], ['MSTC', 'MST Cruzeiros LTDA', 58, .04], ['DPEP', 'Dr. Pinto Estética Peniana', 21, .03]].forEach(([sym, name, base, vol]) => {
  const s = { sym, name, npc: true, price: base, base, vol, hist: [] };
  for (let i = 0; i < 120; i++) { stepNpc(s); s.hist.push(s.price); }
  stocks.set(sym, s);
});
const nameTaken = n => norm(n) === 'banco central' || [...stocks.values()].some(s => s.npc && norm(s.name) === norm(n)) || [...cos.values()].some(c => norm(c.name) === norm(n));
// preço-alvo das empresas de jogadores: reputação, fontes passivas, capital investido; menos falhas de risco e (bem pouco) expulsões
const target = (c, p) => {
  const units = Object.values(c.up).reduce((a, b) => a + b, 0);
  let t = 10 + p.rep * .25 + units * 1.2 + 6 * Math.log10(1 + c.tre / 100);
  if (p.rep < 30) t -= (30 - p.rep) * .3;
  return Math.max(1, t - (c.fail || 0) - .15 * (p.expels || 0));
};
const mkFull = () => ({ t: 'mk', full: 1, s: [...stocks.values()].map(s => ({ sym: s.sym, name: s.name, npc: !!s.npc,
  owner: s.owner || null, on: s.owner && byId.get(s.owner) ? byId.get(s.owner).name : '', hist: s.hist })) });
function delist(sym) {
  const s = stocks.get(sym); if (!s) return;
  const P = Math.max(.01, s.price * .1);
  for (const p of byId.values()) {
    const pos = p.pos[sym]; if (!pos) continue;
    p.cash += pos.q > 0 ? Math.floor(pos.q * P) : Math.max(0, Math.floor(-pos.q * (2 * pos.e - P)));
    delete p.pos[sym];
    send(p.ws, { t: 'feed', text: `🔻 ${s.name} foi extinta. Suas posições foram liquidadas a ${money(P)} por ação.` });
  }
  stocks.delete(sym); toBolsa(mkFull());
}
function pushCo() {
  all({ t: 'co', list: [...cos].map(([o, c]) => ({ o, on: byId.get(o).name, name: c.name, tre: c.tre, inv: c.inv, pub: !!c.pub, sym: c.sym })) });
}

// ----- painel de administração (/admin) -----
// Login padrão pedido: joao987455 / senha123. Para trocar sem mexer no código, defina ADMIN_USER e ADMIN_PASS no servidor.
const ADMIN_USER = process.env.ADMIN_USER || 'joao987455', ADMIN_PASS = process.env.ADMIN_PASS || 'senha123';
const adminTokens = new Map(), loginFails = new Map();
let adminMsgs = true;      // mensagens no chat sobre ações do administrador (ligado/desligado pelo painel)
const hashEq = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
function adminState() {
  return {
    players: [...byId.values()].map(p => ({ id: p.id, name: p.name, online: !!p.ws, room: p.room, cash: p.cash, bank: p.bank, rep: p.rep, company: (cos.get(p.id) || {}).name || '', banned: banned.has(p.token) })),
    companies: [...cos].map(([o, c]) => ({ owner: o, ownerName: byId.get(o).name, name: c.name, tre: c.tre, investors: Object.keys(c.inv).length, pub: !!c.pub, sym: c.sym || '' })),
    msgs: adminMsgs,
    stocks: [...stocks.values()].map(s => ({ sym: s.sym, name: s.name, price: s.price, npc: !!s.npc, owner: s.owner && byId.get(s.owner) ? byId.get(s.owner).name : '' }))
  };
}
function adminAction(m) {      // devolve uma mensagem de erro ou null se deu certo
  const val0 = v => { if (v === '' || v == null) return undefined; v = Math.floor(Number(v)); return Number.isFinite(v) && v >= 0 && v <= 1e12 ? v : NaN; };
  if (m.a === 'money') {
    const p = byId.get(m.id); if (!p) return 'Jogador não encontrado.';
    const c = val0(m.cash), b = val0(m.bank);
    if (Number.isNaN(c) || Number.isNaN(b)) return 'Valor inválido (use números inteiros de 0 a 1 trilhão).';
    if (c !== undefined) p.cash = c; if (b !== undefined) p.bank = b;
    if (adminMsgs) send(p.ws, { t: 'feed', text: '🛠️ Um administrador ajustou o seu saldo.' });
    pushPriv(p); return null;
  }
  if (m.a === 'kick') {
    const p = byId.get(m.id); if (!p) return 'Jogador não encontrado.';
    if (m.ban) { banned.add(p.token); bannedNames.add(norm(p.name)); }
    const w = p.ws; p.ws = null; if (w) w.close(m.ban ? 4003 : 4002, 'kicked');
    if (adminMsgs) feed(`🛠️ ${p.name} foi ${m.ban ? 'banido' : 'expulso'} pelo administrador.`);
    return null;
  }
  if (m.a === 'unban') { const p = byId.get(m.id); if (!p) return 'Jogador não encontrado.'; banned.delete(p.token); bannedNames.delete(norm(p.name)); return null; }
  if (m.a === 'delco') {
    const c = cos.get(m.owner); if (!c) return 'Empresa não encontrada.';
    for (const [id, v] of Object.entries(c.inv)) { const p = byId.get(id); if (p) { p.cash += v; pushPriv(p); } }   // investidores são reembolsados
    if (c.pub) delist(c.sym);
    cos.delete(m.owner); if (adminMsgs) feed(`🛠️ A empresa "${c.name}" foi encerrada por um administrador. Os investidores foram reembolsados.`);
    const o = byId.get(m.owner); if (o) pushPriv(o); pushCo(); return null;
  }
  if (m.a === 'price') {
    const st = stocks.get(m.sym); if (!st) return 'Ação não encontrada.';
    const v = Number(m.price); if (!(v >= 1 && v <= 1e6)) return 'Preço inválido (de 1 a 1.000.000).';
    st.price = +v.toFixed(2); if (m.base && st.npc) st.base = st.price;
    st.hist.push(st.price); if (st.hist.length > 240) st.hist.shift();
    toBolsa({ t: 'mk', p: { [st.sym]: st.price } }); return null;
  }
  if (m.a === 'rep') {
    const p = byId.get(m.id); if (!p) return 'Jogador não encontrado.';
    const v = Math.round(Number(m.rep)); if (!(v >= 0 && v <= 100)) return 'Reputação inválida (0 a 100).';
    p.rep = v; if (adminMsgs) send(p.ws, { t: 'feed', text: '🛠️ Um administrador alterou a sua reputação.' });
    pushPriv(p); return null;
  }
  if (m.a === 'room') {
    const p = byId.get(m.id); if (!p) return 'Jogador não encontrado.';
    if (!ROOM_KEYS.includes(m.room)) return 'Sala inválida.';
    if (p.room === m.room) return 'O jogador já está nessa sala.';
    p.room = m.room; setSpawn(p); if (m.room === 'banco') send(p.ws, mkFull());      // o admin ignora a regra de acesso ao clube e da porta
    if (adminMsgs) send(p.ws, { t: 'feed', text: '🛠️ Um administrador moveu você para outra sala.' });
    pushPriv(p); return null;
  }
  if (m.a === 'msgs') { adminMsgs = !!m.on; return null; }
  return 'Ação desconhecida.';
}
function adminApi(q, r, u) {
  const out = (code, obj) => { r.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); r.end(JSON.stringify(obj)); };
  if (q.method !== 'POST') return out(405, { error: 'Método inválido.' });
  let body = '';
  q.on('data', c => { body += c; if (body.length > 20000) q.destroy(); });
  q.on('end', () => {
    let m; try { m = JSON.parse(body || '{}'); } catch { return out(400, { error: 'JSON inválido.' }); }
    const ip = String(q.headers['x-forwarded-for'] || q.socket.remoteAddress || '').split(',')[0].trim();
    if (u === '/admin/login') {
      const f = loginFails.get(ip) || { n: 0, until: 0 };
      if (Date.now() < f.until) return out(429, { error: 'Muitas tentativas erradas. Aguarde 5 minutos.' });
      if (hashEq(m.user, ADMIN_USER) && hashEq(m.pass, ADMIN_PASS)) {
        loginFails.delete(ip); const t = crypto.randomBytes(24).toString('hex'); adminTokens.set(t, Date.now() + 12 * 3600e3); return out(200, { token: t });
      }
      f.n++; if (f.n >= 5) { f.until = Date.now() + 5 * 60e3; f.n = 0; } loginFails.set(ip, f);
      return out(401, { error: 'Usuário ou senha incorretos.' });
    }
    const exp = adminTokens.get(m.token);
    if (!exp || exp < Date.now()) { adminTokens.delete(m.token); return out(401, { error: 'Sessão expirada. Entre de novo.' }); }
    if (u === '/admin/logout') { adminTokens.delete(m.token); return out(200, { ok: 1 }); }
    if (u === '/admin/state') return out(200, adminState());
    if (u === '/admin/action') { const err = adminAction(m); return err ? out(400, { error: err }) : out(200, { ok: 1, state: adminState() }); }
    out(404, { error: 'Rota inexistente.' });
  });
}

wss.on('connection', ws => {
  let me = null;
  const fail = t => send(ws, { t: 'err', text: t });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join') {
      if (me) return;   // ignora um segundo 'join' no mesmo socket
      let p = m.token && tokens.get(m.token);
      if (p && banned.has(p.token)) { fail('Você foi banido pelo administrador.'); return ws.close(4003); }
      if (!p) {
        if (byId.size >= 100) { fail('Sala cheia.'); return ws.close(4001); }
        const name = String(m.name || 'Jogador').trim().slice(0, 16) || 'Jogador';
        if ([...byId.values()].some(o => norm(o.name) === norm(name))) { fail('Já existe um jogador com esse nome. Escolha outro.'); return ws.close(4001); }
        if (bannedNames.has(norm(name))) { fail('Este nome foi banido.'); return ws.close(4003); }
        p = { token: crypto.randomUUID(), id: crypto.randomBytes(3).toString('hex'),
          name,
          x: doorInfo(RL.lobby).sx, z: doorInfo(RL.lobby).sz, ry: 0, cash: START, bank: 0, rep: 50, room: 'lobby', pend: [], bj: null, pos: {}, expels: 0,
          look: { shirt: '#' + crypto.randomBytes(3).toString('hex'), skin: '#f0c8a0', hat: 'nenhum', gl: 'nenhum', outfit: 'camiseta', jcol: '#2b2b33' },
          peak: START, u1: 0, u2: 0,
          jail: 0, warn: 0, sp: 0, talk: 0, last: 0, ws: null };
        tokens.set(p.token, p); byId.set(p.id, p);
        feed(`${p.name} entrou com ${money(START)}`);
      }
      if (m.name) {        // quem volta com o mesmo navegador pode trocar de nome, se o novo nome estiver livre
        const nn = String(m.name).trim().slice(0, 16);
        if (nn && nn !== p.name && !bannedNames.has(norm(nn)) && ![...byId.values()].some(o => o !== p && norm(o.name) === norm(nn))) p.name = nn;
      }
      if (p.ws && p.ws !== ws) p.ws.close(4000, 'replaced');
      p.ws = ws; me = p;
      send(ws, { t: 'rooms', rooms: RL }); send(ws, { t: 'me', id: p.id, token: p.token });
      sendRoster(); pushPriv(p); return pushCo();
    }
    if (!me) return;
    if (m.t === 'mv') {
      if (me.jail > 0) return;
      const now = Date.now(), dt = Math.min(.5, (now - (me.lastMv || now)) / 1000); me.lastMv = now;
      const bd = bounds(RL[me.room]); let nx = Math.max(bd.x0, Math.min(bd.x1, +m.x || 0)), nz = Math.max(bd.z0, Math.min(bd.z1, +m.z || 0));
      const dx = nx - me.x, dz = nz - me.z, d = Math.hypot(dx, dz), max = 8 * dt + .4;   // limite de velocidade
      if (d > max) { nx = me.x + dx / d * max; nz = me.z + dz / d * max; }
      me.x = nx; me.z = nz; me.ry = +m.ry || 0; return;
    }
    if (m.t === 'sp') { me.sp = m.v ? 1 : 0; return; }
    if (m.t === 'look') {
      if (HEX.test(m.shirt)) me.look.shirt = m.shirt;
      if (HEX.test(m.jcol)) me.look.jcol = m.jcol;
      if (SKINS.includes(m.skin)) me.look.skin = m.skin;
      if (OUTFITS.includes(m.outfit)) me.look.outfit = m.outfit;
      if (HATS.includes(m.hat) && (m.hat !== 'cartola' || me.peak >= 2000)) me.look.hat = m.hat;
      if (GLS.includes(m.gl) && (m.gl !== 'monoculo' || me.peak >= 5000)) me.look.gl = m.gl;
      return pushPriv(me);
    }
    if (m.t === 'sig') { const o = byId.get(m.to); if (o) send(o.ws, { t: 'sig', from: me.id, d: m.d }); return; }
    if (m.t === 'chat') {
      const text = String(m.text || '').trim().slice(0, 200);
      if (text) { me.talk = 60; all({ t: 'chat', id: me.id, name: me.name, text }); } return;
    }
    if (m.t === 'room') {
      if (!ROOMS.has(m.r) || m.r === me.room || me.jail > 0) return;
      { const di = doorInfo(RL[me.room]); if (Math.hypot(me.x - di.x, me.z - di.z) > 3.2) return fail('Chegue perto da porta de saída para trocar de sala.'); }
      if (m.r === 'clube' && me.rep >= 30 && !me.vip) return fail('Acesso negado. 🕶️');
      me.room = m.r; setSpawn(me); me.lastMv = Date.now(); if (m.r === 'banco') send(ws, mkFull()); return pushPriv(me);
    }
    if (m.t === 'hit') {
      const now = Date.now();
      if (me.jail > 0 || now - me.last < 400) return; me.last = now;
      roomSend(me.room, { t: 'pn', id: me.id });      // animação de soco para quem está na sala
      let tg = null, bd = HIT;
      for (const p of online()) if (p !== me && p.room === me.room && p.jail <= 0) { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < bd) { bd = d; tg = p; } }
      if (!tg) return;
      const L = RL[me.room], gs = roomGuards[me.room] || [];
      if (L.ring) {      // salas com ringue: só se pode brigar dentro dele
        const inRing = q => Math.abs(q.x - L.ring.x) <= L.ring.w / 2 && Math.abs(q.z - L.ring.z) <= L.ring.d / 2;
        if ((!inRing(me) || !inRing(tg)) && gs.some(g => Math.hypot(g.x - me.x, g.z - me.z) < L.see)) {
          me.room = 'lobby'; setSpawn(me);
          feed(`🛡️ ${me.name} foi jogado para fora do Clube Secreto por agredir fora do ringue!`);
          return pushPriv(me);
        }
      }
      if (!L.ring && gs.some(g => Math.hypot(g.x - me.x, g.z - me.z) < L.see)) {
        if (++me.warn >= 3) {
          me.warn = 0; me.jail = 200; me.expels = (me.expels || 0) + 1; const f = Math.round(me.cash * .1); me.cash -= f; setSpawn(me);
          drop(me.x, me.z, f, me.id, me.room); feed(`🛡️ ${me.name} foi expulso por agressão. A multa (${money(f)}) caiu na entrada!`);
        } else send(ws, { t: 'feed', text: `🛡️ Agressão bloqueada! Aviso ${me.warn}/3` });
        return;
      }
      const a = Math.min(tg.cash, Math.max(1, Math.round(tg.cash * rnd(.05, .1)))); if (a <= 0) return;
      tg.cash -= a; drop(tg.x, tg.z, a, tg.id, tg.room);
      if (gs.length && !L.ring) rep(me, -3);
      all({ t: 'hit', a: me.id, v: tg.id });
      return feed(`👊 ${me.name} bateu em ${tg.name}! ${money(a)} caíram no chão`);
    }
    const a = Math.floor(Number(m.amount));
    // ----- bolsa -----
    if (m.t === 'ipo') {
      const c = cos.get(me.id); if (!c || c.pub) return fail('Indisponível.');
      const sym = String(m.sym || '').trim().toUpperCase();
      if (!/^[A-Z]{3,5}$/.test(sym)) return fail('A sigla deve ter de 3 a 5 letras (A-Z).');
      if (stocks.has(sym)) return fail('Essa sigla já está em uso.');
      c.pub = true; c.sym = sym; const pr = +target(c, me).toFixed(2);
      stocks.set(sym, { sym, name: c.name, owner: me.id, price: pr, hist: [pr] });
      feed(`📣 ${me.name} abriu o capital de "${c.name}" na Bolsa (código ${sym})`);
      toBolsa(mkFull()); pushCo(); return pushPriv(me);
    }
    if (m.t === 'trade') {
      if (me.room !== 'banco') return fail('Vá à Recepção do Banco Central para negociar ações.');
      const s = stocks.get(m.sym), q = Math.floor(Number(m.qty));
      if (!s || !(q > 0) || q > 100000) return fail('Ordem inválida.');
      if (s.owner === me.id) return fail('Você não pode negociar ações da própria empresa.');
      const P = s.price, pos = me.pos[s.sym] || (me.pos[s.sym] = { q: 0, e: 0 });
      let err = null;
      if (m.a === 'buy') {
        if (pos.q < 0) err = 'Feche o short antes (Cobrir).'; else if (me.cash < Math.ceil(P * q)) err = 'Dinheiro insuficiente.';
        else { me.cash -= Math.ceil(P * q); pos.e = (pos.e * pos.q + P * q) / (pos.q + q); pos.q += q; }
      } else if (m.a === 'sell') {
        if (pos.q < q) err = 'Você não tem tantas ações.'; else { me.cash += Math.floor(P * q); pos.q -= q; }
      } else if (m.a === 'short') {
        if (pos.q > 0) err = 'Venda suas ações antes de fazer short.'; else if (me.cash < Math.ceil(P * q)) err = 'Colateral insuficiente (precisa do valor da posição em dinheiro).';
        else { me.cash -= Math.ceil(P * q); pos.e = (pos.e * -pos.q + P * q) / (-pos.q + q); pos.q -= q; }
      } else if (m.a === 'cover') {
        if (pos.q > -q) err = 'Você não tem short suficiente.'; else { me.cash += Math.max(0, Math.floor(q * (2 * pos.e - P))); pos.q += q; }
      } else err = 'Ordem inválida.';
      if (pos.q === 0) delete me.pos[s.sym];
      if (err) return fail(err);
      const dir = m.a === 'buy' || m.a === 'cover' ? 1 : -1;
      s.price = +Math.max(1, s.price * (1 + dir * Math.min(.05, q * .0005))).toFixed(2);   // impacto da ordem no preço
      return pushPriv(me);
    }
    // ----- menu de trapaças (Daniel Vorcaro + Banco Master LTDA) -----
    if (m.t === 'cheat') {
      if (!isCheat(me)) return fail('Sem permissão.');
      if (m.k === 'money') me.cash += 100000; else if (m.k === 'rep0') me.rep = 0; else if (m.k === 'rep100') me.rep = 100;
      else if (m.k === 'lucky') me.lucky = !me.lucky; else if (m.k === 'vip') me.vip = !me.vip; else return;
      return pushPriv(me);
    }
    // ----- banco central -----
    if (m.t === 'dep') { if (me.room !== 'banco') return fail('Vá à Recepção do Banco Central.'); if (!(a > 0) || a > me.cash) return fail('Valor inválido.'); me.cash -= a; me.bank += a; return pushPriv(me); }
    if (m.t === 'wd') { if (me.room !== 'banco') return fail('Vá à Recepção do Banco Central.'); if (!(a > 0) || a > me.bank) return fail('Valor inválido.'); me.bank -= a; me.cash += a; return pushPriv(me); }
    // ----- negócios próprios -----
    if (m.t === 'up') {
      const c = cos.get(me.id), u = UP[m.k]; if (!c || !u) return fail('Indisponível.');
      const cost = ucost(c, m.k); if (me.cash < cost) return fail('Dinheiro insuficiente.');
      me.cash -= cost; c.up[m.k] = (c.up[m.k] || 0) + 1; return pushPriv(me);
    }
    if (m.t === 'risk') {
      const r = RK[m.k]; if (!cos.has(me.id) || !r || !(a > 0) || a > me.cash) return fail('Operação inválida (você precisa de empresa e saldo).');
      me.cash -= a; me.pend.push({ k: m.k, n: r[2], amt: a, at: Date.now() + 12000 });
      return pushPriv(me);
    }
    // ----- jogos -----
    if (m.t === 'slot') {
      if (!nearBox(me, 'slot')) return fail('Chegue perto da frente de um caça-níquel.');
      if (!(a > 0) || a > me.cash) return fail('Aposta inválida.');
      me.cash -= a; const r = [0, 0, 0].map(() => Math.floor(Math.random() * 5)), S = ['🍒', '🍋', '🔔', '⭐', '7️⃣'];
      let pay = 0, text = 'Perdeu.';
      if (r[0] === r[1] && r[1] === r[2]) { pay = a * 15; text = 'JACKPOT! x15'; }
      else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) { pay = Math.floor(a * .6); text = 'Par: devolve 60%'; }
      me.cash += pay; send(ws, { t: 'slot', r: r.map(i => S[i]), text });
      if (pay >= 1500) feed(`🎰 ${me.name} ganhou ${money(pay)} no caça-níquel!`);
      return pushPriv(me);
    }
    if (m.t === 'bj') {
      if (!nearBox(me, 'blackjack')) return fail('Chegue perto de uma mesa de blackjack.');
      if (m.a === 'start') {
        if ((me.bj && !me.bj.done) || !(a > 0) || a > me.cash) return fail('Aposta inválida.');
        me.cash -= a; me.bj = { bet: a, p: [card(), card()], d: [card(), card()], done: 0, msg: '' };
        if (val(me.bj.p) === 21) bjEnd(me, 'bj');
      } else if (me.bj && !me.bj.done) {
        if (m.a === 'hit') { me.bj.p.push(card()); if (val(me.bj.p) > 21) bjEnd(me, 'bust'); }
        else if (m.a === 'stand') bjEnd(me, 'stand');
      }
      return pushPriv(me);
    }
    if (m.t === 'rr') {
      if (me.room !== 'clube' || (me.rep >= 30 && !me.vip)) return fail('Acesso negado.');
      if (me.lucky || Math.random() < 1 / 6) { me.cash *= 6; feed(`🕶️ ${me.name} sobreviveu à roleta e multiplicou o dinheiro por 6!`); }
      else {
        const c = cos.get(me.id);
        if (c) { for (const [id, s] of Object.entries(c.inv)) { const p = byId.get(id); if (p) p.cash += s; } cos.delete(me.id); if (c.pub) delist(c.sym); }
        me.cash = 0; me.pend = []; me.bj = null;
        feed(`💥 ${me.name} perdeu na roleta: empresa extinta e o dinheiro voltou aos investidores!`);
      }
      pushPriv(me); return pushCo();
    }
    // ----- empresas -----
    if (m.t === 'co') {
      if (!cos.has(me.id)) { const n = String(m.name || '').trim().slice(0, 24) || 'Empresa'; if (nameTaken(n)) return fail('Já existe uma empresa (ou instituição) com esse nome.'); cos.set(me.id, { name: n, tre: 0, inv: {}, up: {} }); feed(`🏢 ${me.name} abriu a empresa "${n}"`); }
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
      me.cash -= paid; if (paid > 0) rep(me, 5);
      feed(`🤝 ${me.name} pagou ${money(paid)} de dividendos aos investidores de "${c.name}"`);
    } else if (m.t === 'golpe') {
      const c = cos.get(me.id); if (!c || c.tre <= 0) return fail('Não há caixa para sacar.');
      const v = c.tre, n = Object.keys(c.inv).length; me.cash += v; c.tre = 0; c.inv = {}; rep(me, -30);
      feed(`💀 GOLPE! ${me.name} sumiu com ${money(v)} de ${n} investidor(es) da "${c.name}"`);
    } else return;
    pushPriv(me); pushCo();
  });
  ws.on('close', () => { if (me && me.ws === ws) me.ws = null; });
});

setInterval(() => {
  tk++;
  for (const k of ROOM_KEYS) {
    const L = RL[k], b = bounds(L);
    for (const g of roomGuards[k]) {
      const dx = g.tx - g.x, dz = g.tz - g.z, d = Math.hypot(dx, dz);
      if (d < .3) {
        let tries = 0;
        do { g.tx = rnd(b.x0, b.x1); g.tz = rnd(b.z0, b.z1); }
        while (L.ring && ++tries < 20 && Math.abs(g.tx - L.ring.x) < L.ring.w / 2 + 1 && Math.abs(g.tz - L.ring.z) < L.ring.d / 2 + 1);
      } else { g.x += dx / d * .15; g.z += dz / d * .15; }
    }
  }
  const ps = online();
  ps.forEach(p => { if (p.jail > 0) p.jail--; if (p.talk > 0) p.talk--; });
  coins = coins.filter(c => {
    c.age++;
    for (const p of ps) {
      if (p.room !== c.room || p.jail > 0 || (p.id === c.from && c.age < 60)) continue;
      if (Math.hypot(p.x - c.x, p.z - c.z) < 1.1) { p.cash += c.v; return false; }
    }
    if (c.age > 600) { const o = byId.get(c.from); if (o) o.cash += c.v; return false; }
    return true;
  });
  if (tk % 200 === 0) for (const p of byId.values()) { const i = Math.floor(incOf(p) * lm(p)); if (i) p.cash += i; }   // renda passiva
  if (tk % 20 === 0) {
    for (const p of byId.values()) {
      const done = p.pend.filter(x => x.at <= Date.now()); if (!done.length) continue;
      p.pend = p.pend.filter(x => x.at > Date.now());
      for (const x of done) {
        const r = RK[x.k];
        if (p.lucky || Math.random() * 100 >= r[0]) { const g = Math.floor(x.amt * (1 + (r[1] - 1) * rm(p))); p.cash += g; send(p.ws, { t: 'feed', text: `✅ ${x.n}: deu certo! Você recebeu ${money(g)}.` }); }
        else { const cc = cos.get(p.id); if (cc) cc.fail = (cc.fail || 0) + 2 + Math.min(6, x.amt / 300); send(p.ws, { t: 'feed', text: `❌ ${x.n}: deu errado! Você perdeu ${money(x.amt)}.` }); }
      }
    }
    ps.forEach(p => { checkUnlock(p); pushPriv(p); });
  }
  if (tk % 40 === 0) {
    for (const c of cos.values()) if (c.fail) c.fail *= .97;
    const upd = {};
    for (const st of stocks.values()) {
      if (st.npc) stepNpc(st);
      else {
        const o = byId.get(st.owner), c = cos.get(st.owner); if (!o || !c) continue;
        st.price = +Math.max(1, st.price + (target(c, o) - st.price) * .08 + st.price * (Math.random() - .5) * .02).toFixed(2);
      }
      st.hist.push(st.price); if (st.hist.length > 240) st.hist.shift(); upd[st.sym] = st.price;
    }
    for (const p of byId.values()) for (const [sym, pos] of Object.entries(p.pos)) {      // margin call nos shorts
      const st = stocks.get(sym);
      if (pos.q < 0 && st && st.price >= pos.e * 1.8) {
        p.cash += Math.max(0, Math.floor(-pos.q * (2 * pos.e - st.price))); delete p.pos[sym];
        send(p.ws, { t: 'feed', text: `⚠️ Margin call: seu short em ${st.name} foi liquidado.` });
      }
    }
    toBolsa({ t: 'mk', p: upd });
  }
  const tot = [...byId.values()].reduce((s, p) => s + p.cash + p.bank, 0) + [...cos.values()].reduce((s, c) => s + c.tre, 0) + coins.reduce((s, c) => s + c.v, 0)
    + Math.round([...byId.values()].reduce((s, p) => s + Object.entries(p.pos).reduce((a, [k, v]) => { const st = stocks.get(k); return a + (st ? (v.q > 0 ? st.price * v.q : v.e * -v.q) : 0); }, 0), 0));
  const rooms = {};
  ps.forEach(p => (rooms[p.room] = rooms[p.room] || []).push(p));
  for (const r in rooms) {
    const msg = JSON.stringify({ t: 's', r, tot,
      p: rooms[r].map(p => [p.id, p.name, +p.x.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), p.cash, p.sp || p.talk > 0 ? 1 : 0, p.jail > 0 ? 1 : 0,
        p.look.shirt, p.look.skin, p.look.hat, p.look.gl, p.look.outfit, p.look.jcol]),
      g: (roomGuards[r] || []).map(g => [+g.x.toFixed(2), +g.z.toFixed(2)]),
      c: coins.filter(c => c.room === r).map(c => [c.id, +c.x.toFixed(2), +c.z.toFixed(2)]) });
    rooms[r].forEach(p => p.ws.readyState === 1 && p.ws.send(msg));
  }
}, 50);

server.listen(process.env.PORT || 3000, () => console.log('Rodando!'));
