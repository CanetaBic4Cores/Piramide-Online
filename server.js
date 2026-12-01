const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const START = 1000, HIT = 1.9, SEE = 6.5;
const GR = new Set(['lobby', 'cassino', 'banco']);                 // salas com seguranças
const ROOMS = new Set(['lobby', 'cassino', 'clube', 'banco']);
const UP = { loja: [300, 3], esc: [1000, 12], fab: [3000, 40] };            // custo, renda por 10s
const RK = { bala: [10, 1.15, 'Revender bala na feira'], muamba: [45, 2.2, 'Muamba paraguaia na 25 de Março'],
  cripto: [70, 4, 'Cripto duvidosa'], carga: [85, 8, 'Carga misteriosa do porto'] };  // risco %, multiplicador
const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const server = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(page); });
const wss = new WebSocketServer({ server });
const tokens = new Map(), byId = new Map(), cos = new Map();
let coins = [], cid = 0, tk = 0;
const guards = [0, 1].map(i => ({ x: i ? -7 : 7, z: i ? -4 : 4, tx: 0, tz: 0 }));
const clubGuards = [0, 1].map(i => ({ x: i ? -7 : 7, z: i ? 6 : -6, tx: i ? -7 : 7, tz: i ? 6 : -6, club: true }));
const rnd = (a, b) => a + Math.random() * (b - a);
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const all = m => wss.clients.forEach(c => send(c, m));
const feed = t => all({ t: 'feed', text: t });
const money = n => 'R$ ' + n.toLocaleString('pt-BR');
const online = () => [...byId.values()].filter(p => p.ws);
const drop = (x, z, v, from, room) => { if (v > 0) coins.push({ id: ++cid, x: x + rnd(-.5, .5), z: z + rnd(-.5, .5), v, age: 0, from, room }); };
const incOf = p => Object.entries((cos.get(p.id) || { up: {} }).up).reduce((s, [k, n]) => s + UP[k][1] * n, 0);
const ucost = (c, k) => Math.ceil(UP[k][0] * Math.pow(1.15, c ? (c.up[k] || 0) : 0));   // +15% a cada compra
const isCheat = p => p.name === 'Daniel Vorcaro' && !!cos.get(p.id) && cos.get(p.id).name === 'Banco Master LTDA';
const lm = p => 0.5 + p.rep / 100;   // renda legítima: reputação 0 => x0,5 | 50 => x1 | 100 => x1,5
const rm = p => 1.5 - p.rep / 100;   // lucro dos investimentos perigosos: 0 => x1,5 | 50 => x1 | 100 => x0,5
const SKINS = ['#ffdbac', '#f0c8a0', '#e0ac69', '#c68642', '#8d5524', '#5c3a21'], ACCS = ['nenhum', 'bone', 'gorro', 'coroa'];
const card = () => 1 + Math.floor(Math.random() * 13);
const val = h => { let s = 0, a = 0; for (const c of h) { s += c > 10 ? 10 : c === 1 ? 11 : c; if (c === 1) a++; } while (s > 21 && a) { s -= 10; a--; } return s; };
const rep = (p, d) => { p.rep = Math.max(0, Math.min(100, p.rep + d)); };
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
const priv = p => ({ t: 'me2', rep: p.rep, bank: p.bank, inc: incOf(p), up: (cos.get(p.id) || {}).up || {}, room: p.room, cheat: isCheat(p), vip: !!p.vip, lucky: !!p.lucky, look: p.look, lm: lm(p), rm: rm(p), pos: p.pos,
  ucosts: Object.fromEntries(Object.keys(UP).map(k => [k, ucost(cos.get(p.id), k)])),
  pend: p.pend.map(x => ({ n: x.n, left: Math.max(0, Math.ceil((x.at - Date.now()) / 1000)) })),
  bj: p.bj && { p: p.bj.p, d: p.bj.done ? p.bj.d : [p.bj.d[0]], done: p.bj.done, msg: p.bj.msg, bet: p.bj.bet } });
const pushPriv = p => send(p.ws, priv(p));
const sendRoster = () => all({ t: 'roster', list: [...byId.values()].map(p => ({ id: p.id, name: p.name })) });
// ----- bolsa de valores -----
const stocks = new Map();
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

wss.on('connection', ws => {
  let me = null;
  const fail = t => send(ws, { t: 'err', text: t });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join') {
      if (me) return;   // ignora um segundo 'join' no mesmo socket
      let p = m.token && tokens.get(m.token);
      if (!p) {
        if (byId.size >= 100) { fail('Sala cheia.'); return ws.close(4001); }
        const name = String(m.name || 'Jogador').trim().slice(0, 16) || 'Jogador';
        if ([...byId.values()].some(o => norm(o.name) === norm(name))) { fail('Já existe um jogador com esse nome. Escolha outro.'); return ws.close(4001); }
        p = { token: crypto.randomUUID(), id: crypto.randomBytes(3).toString('hex'),
          name,
          x: 0, z: 5, ry: 0, cash: START, bank: 0, rep: 50, room: 'lobby', pend: [], bj: null, pos: {}, expels: 0,
          look: { shirt: '#' + crypto.randomBytes(3).toString('hex'), skin: '#f0c8a0', acc: 'nenhum', tex: '' },
          jail: 0, warn: 0, sp: 0, talk: 0, last: 0, ws: null };
        tokens.set(p.token, p); byId.set(p.id, p);
        feed(`${p.name} entrou com ${money(START)}`);
      }
      if (p.ws && p.ws !== ws) p.ws.close(4000, 'replaced');
      p.ws = ws; me = p;
      send(ws, { t: 'me', id: p.id, token: p.token });
      sendRoster(); for (const o of byId.values()) if (o.look.tex) send(ws, { t: 'tex', id: o.id, tex: o.look.tex }); pushPriv(p); return pushCo();
    }
    if (!me) return;
    if (m.t === 'mv') {
      if (me.jail > 0) return;
      const now = Date.now(), dt = Math.min(.5, (now - (me.lastMv || now)) / 1000); me.lastMv = now;
      let nx = Math.max(-9, Math.min(9, +m.x || 0)), nz = Math.max(-7, Math.min(7.5, +m.z || 0));
      const dx = nx - me.x, dz = nz - me.z, d = Math.hypot(dx, dz), max = 8 * dt + .4;   // limite de velocidade
      if (d > max) { nx = me.x + dx / d * max; nz = me.z + dz / d * max; }
      me.x = nx; me.z = nz; me.ry = +m.ry || 0; return;
    }
    if (m.t === 'sp') { me.sp = m.v ? 1 : 0; return; }
    if (m.t === 'look') {
      if (/^#[0-9a-f]{6}$/i.test(m.shirt)) me.look.shirt = m.shirt;
      if (SKINS.includes(m.skin)) me.look.skin = m.skin;
      if (ACCS.includes(m.acc)) me.look.acc = m.acc;
      if (typeof m.tex === 'string') {   // só guardamos o LINK; a imagem nunca passa pelo servidor
        const t = m.tex.trim(); me.look.tex = /^https:\/\/\S{4,280}$/.test(t) ? t : '';
        all({ t: 'tex', id: me.id, tex: me.look.tex });
      }
      return pushPriv(me);
    }
    if (m.t === 'sig') { const o = byId.get(m.to); if (o) send(o.ws, { t: 'sig', from: me.id, d: m.d }); return; }
    if (m.t === 'chat') {
      const text = String(m.text || '').trim().slice(0, 200);
      if (text) { me.talk = 60; all({ t: 'chat', id: me.id, name: me.name, text }); } return;
    }
    if (m.t === 'room') {
      if (!ROOMS.has(m.r) || m.r === me.room || me.jail > 0) return;
      if (!(me.z < -6 && Math.abs(me.x) < 2.2)) return fail('Chegue perto da porta de saída para trocar de sala.');
      if (m.r === 'clube' && me.rep >= 30 && !me.vip) return fail('Acesso negado. 🕶️');
      me.room = m.r; me.x = 0; me.z = 6; me.lastMv = Date.now(); if (m.r === 'banco') send(ws, mkFull()); return pushPriv(me);
    }
    if (m.t === 'hit') {
      const now = Date.now();
      if (me.jail > 0 || now - me.last < 400) return; me.last = now;
      let tg = null, bd = HIT;
      for (const p of online()) if (p !== me && p.room === me.room && p.jail <= 0) { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < bd) { bd = d; tg = p; } }
      if (!tg) return;
      if (me.room === 'clube') {      // guardas do clube: só se pode brigar dentro do ringue (8x8 no centro)
        const inRing = q => Math.abs(q.x) <= 4 && Math.abs(q.z) <= 4;
        if ((!inRing(me) || !inRing(tg)) && clubGuards.some(g => Math.hypot(g.x - me.x, g.z - me.z) < 10)) {
          me.room = 'lobby'; me.x = 0; me.z = 6; me.lastMv = Date.now();
          feed(`🛡️ ${me.name} foi jogado para fora do Clube Secreto por agredir fora do ringue!`);
          return pushPriv(me);
        }
      }
      if (GR.has(me.room) && guards.some(g => Math.hypot(g.x - me.x, g.z - me.z) < SEE)) {
        if (++me.warn >= 3) {
          me.warn = 0; me.jail = 200; me.expels = (me.expels || 0) + 1; const f = Math.round(me.cash * .1); me.cash -= f; me.x = 0; me.z = 7.4;
          drop(0, 7, f, me.id, me.room); feed(`🛡️ ${me.name} foi expulso por agressão. A multa (${money(f)}) caiu na entrada!`);
        } else send(ws, { t: 'feed', text: `🛡️ Agressão bloqueada! Aviso ${me.warn}/3` });
        return;
      }
      const a = Math.min(tg.cash, Math.max(1, Math.round(tg.cash * rnd(.05, .1)))); if (a <= 0) return;
      tg.cash -= a; drop(tg.x, tg.z, a, tg.id, tg.room);
      if (GR.has(me.room)) rep(me, -3);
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
      if (me.room !== 'cassino' || !(a > 0) || a > me.cash) return fail('Aposta inválida.');
      me.cash -= a; const r = [0, 0, 0].map(() => Math.floor(Math.random() * 5)), S = ['🍒', '🍋', '🔔', '⭐', '7️⃣'];
      let pay = 0, text = 'Perdeu.';
      if (r[0] === r[1] && r[1] === r[2]) { pay = a * 15; text = 'JACKPOT! x15'; }
      else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) { pay = Math.floor(a * .6); text = 'Par: devolve 60%'; }
      me.cash += pay; send(ws, { t: 'slot', r: r.map(i => S[i]), text });
      if (pay >= 1500) feed(`🎰 ${me.name} ganhou ${money(pay)} no caça-níquel!`);
      return pushPriv(me);
    }
    if (m.t === 'bj') {
      if (me.room !== 'cassino') return;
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
  guards.concat(clubGuards).forEach(g => {
    const dx = g.tx - g.x, dz = g.tz - g.z, d = Math.hypot(dx, dz);
    if (d < .3) { do { g.tx = rnd(-9, 9); g.tz = rnd(-7, 7); } while (g.club && Math.abs(g.tx) < 5 && Math.abs(g.tz) < 5); } else { g.x += dx / d * .15; g.z += dz / d * .15; }
  });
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
    ps.forEach(pushPriv);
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
        p.look.shirt, p.look.skin, p.look.acc, p.cash + p.bank >= 5000 ? 2 : p.cash + p.bank >= 2000 ? 1 : 0]),
      g: (r === 'clube' ? clubGuards : GR.has(r) ? guards : []).map(g => [+g.x.toFixed(2), +g.z.toFixed(2)]),
      c: coins.filter(c => c.room === r).map(c => [c.id, +c.x.toFixed(2), +c.z.toFixed(2)]) });
    rooms[r].forEach(p => p.ws.readyState === 1 && p.ws.send(msg));
  }
}, 50);

server.listen(process.env.PORT || 3000, () => console.log('Rodando!'));
