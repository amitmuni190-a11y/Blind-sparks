// BlindSpark MVP. Demo only: no OTP, no real ID check, no real payments.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { check, icebreaker } = require('./assist');

const PORT = process.env.PORT || 3000;
const DATE_MS = Number(process.env.DATE_SECONDS || 300) * 1000;
const DECIDE_MS = 60000;
const DB = process.env.DB_FILE || path.join(__dirname, 'data.json');
const PLANS = {
  free:    { dates: 3,  voice: false, profileView: false },
  premium: { dates: 6,  voice: true,  profileView: false },
  pro:     { dates: 10, voice: true,  profileView: true },
};

let db = { users: {}, reports: [] };
if (fs.existsSync(DB)) db = JSON.parse(fs.readFileSync(DB, 'utf8'));
const save = () => fs.writeFileSync(DB, JSON.stringify(db));

const online = new Map();   // userId -> socket
const queue = [];           // userIds waiting
const rooms = new Map();    // userId -> room

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const used = u => (u.day === today() ? u.used : 0);
const age = dob => {
  const [y, m, d] = dob.split('-').map(Number);
  const [ty, tm, td] = today().split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
};
const send = (id, msg) => { const s = online.get(id); if (s && s.readyState === 1) s.send(JSON.stringify(msg)); };
const text = (v, max) => String(v || '').trim().slice(0, max);
const me = u => ({ type: 'me', nickname: u.nickname, plan: u.plan, used: used(u), limit: PLANS[u.plan].dates,
  matches: u.matches.map(id => db.users[id]).filter(o => o && !u.blocked.includes(o.id) && !o.blocked.includes(u.id))
    .map(o => ({ nickname: o.nickname, photo: o.photo })) });

function register(d) {
  const phone = text(d.phone, 15);
  if (!/^\+?\d{10,14}$/.test(phone)) return { error: 'Enter a valid mobile number.' };
  if (Object.values(db.users).some(u => u.phone === phone)) return { error: 'This number is already registered. Use the device you signed up on.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob || '') || !(age(d.dob) >= 18 && age(d.dob) < 100)) return { error: 'You must be 18 or older.' };
  if (!text(d.fullName, 80) || !text(d.nickname, 20)) return { error: 'Name and nickname are required.' };
  const genders = ['man', 'woman', 'nonbinary'];
  if (!genders.includes(d.gender) || ![...genders, 'anyone'].includes(d.seeking)) return { error: 'Choose your gender and who you want to meet.' };
  if (!d.consent) return { error: 'Please accept the rules and privacy notice.' };
  const photo = String(d.photo || '');
  if (photo && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]{1,200000}$/.test(photo)) return { error: 'Photo could not be read.' };
  const u = { id: crypto.randomUUID(), token: crypto.randomBytes(24).toString('hex'), phone,
    fullName: text(d.fullName, 80), nickname: text(d.nickname, 20), dob: d.dob, gender: d.gender, seeking: d.seeking,
    city: text(d.city, 40), interests: text(d.interests, 120), bio: text(d.bio, 300), job: text(d.job, 80),
    photo, plan: 'free', day: today(), used: 0, matches: [], blocked: [], met: {} };
  db.users[u.id] = u; save();
  return { user: u };
}

const wants = (a, b) => a.seeking === 'anyone' || a.seeking === b.gender;
const compatible = (a, b) => wants(a, b) && wants(b, a) && !a.blocked.includes(b.id) && !b.blocked.includes(a.id)
  && !a.matches.includes(b.id) && a.met[b.id] !== today();
const leaveQueue = id => { const i = queue.indexOf(id); if (i >= 0) queue.splice(i, 1); };

function card(viewer, other) {
  const c = { nickname: other.nickname, age: age(other.dob), interests: other.interests };
  if (PLANS[viewer.plan].profileView) Object.assign(c, { bio: other.bio, job: other.job, city: other.city });
  return c; // never includes photo, full name or phone
}

function tryPair(id) {
  const a = db.users[id];
  const otherId = queue.find(q => q !== id && compatible(a, db.users[q]));
  if (!otherId) { if (!queue.includes(id)) queue.push(id); return send(id, { type: 'waiting' }); }
  leaveQueue(id); leaveQueue(otherId);
  const b = db.users[otherId];
  const room = { ids: [a.id, b.id], phase: 'date', choice: {}, voice: new Set(), asked: new Set(),
    voiceAllowed: PLANS[a.plan].voice && PLANS[b.plan].voice };
  for (const [u, o] of [[a, b], [b, a]]) {
    u.used = used(u) + 1; u.day = today(); u.met[o.id] = today();
    rooms.set(u.id, room);
    send(u.id, { type: 'date', partner: card(u, o), endsIn: DATE_MS, voiceAllowed: room.voiceAllowed });
    send(u.id, me(u));
  }
  save();
  room.timer = setTimeout(() => decide(room), DATE_MS);
}

function decide(room) {
  clearTimeout(room.timer);
  room.phase = 'decide';
  room.ids.forEach(id => send(id, { type: 'decide' }));
  room.timer = setTimeout(() => close(room, 'No match this time.'), DECIDE_MS);
}

function close(room, note) {
  clearTimeout(room.timer);
  room.ids.forEach(id => { rooms.delete(id); send(id, { type: 'ended', note }); send(id, me(db.users[id])); });
}

function handle(id, m) {
  const u = db.users[id];
  const room = rooms.get(id);
  const other = room && room.ids.find(x => x !== id);
  if (m.type === 'find' && !room) {
    if (used(u) >= PLANS[u.plan].dates) return send(id, { type: 'error', error: 'You have used all your dates for today.' });
    tryPair(id);
  } else if (m.type === 'cancel') {
    leaveQueue(id); send(id, { type: 'ended', note: '' });
  } else if (m.type === 'demoPlan' && PLANS[m.plan] && !room) {
    u.plan = m.plan; save(); send(id, me(u));   // replace with verified store purchase
  } else if (m.type === 'chat' && room && room.phase === 'date') {
    const body = text(m.body, 500);
    const flag = body && check(body);
    if (flag) {
      (db.flags ||= []).push({ by: id, reason: flag, at: new Date().toISOString() }); save();
      send(id, { type: 'error', error: `Message not sent: it looks like it has ${flag}.` });
    } else if (body) room.ids.forEach(x => send(x, { type: 'chat', mine: x === id, body }));
  } else if (m.type === 'icebreaker' && room && room.phase === 'date') {
    const q = icebreaker(u, db.users[other], room.asked);
    if (q) room.ids.forEach(x => send(x, { type: 'suggestion', body: q }));
  } else if (m.type === 'voiceAsk' && room && room.phase === 'date' && room.voiceAllowed) {
    if (room.voice.has(id)) return;
    room.voice.add(id);
    if (room.voice.size === 2) room.ids.forEach((x, i) => send(x, { type: 'voiceStart', caller: i === 0 }));
    else send(other, { type: 'voiceAsked' });
  } else if (m.type === 'signal' && room && room.phase === 'date' && room.voice.size === 2) {
    send(other, { type: 'signal', data: m.data });
  } else if (m.type === 'choice' && room && room.phase === 'decide' && !(id in room.choice)) {
    room.choice[id] = m.match === true;
    if (Object.keys(room.choice).length < 2) return;
    if (room.ids.every(x => room.choice[x])) {
      db.users[id].matches.push(other); db.users[other].matches.push(id); save();
      close(room, "It's a match! Their photo is now in your matches.");
    } else close(room, 'No match this time.');
  } else if ((m.type === 'report' || m.type === 'leave') && room) {
    if (m.type === 'report') {
      u.blocked.push(other);
      db.reports.push({ by: id, against: other, reason: text(m.reason, 300), at: new Date().toISOString() });
      save();
    }
    close(room, 'The date has ended.');
  }
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' || req.url.split('?')[0] !== '/') { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
});

new WebSocketServer({ server, maxPayload: 300000 }).on('connection', ws => {
  let id = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (!id) {
      let u;
      if (m.type === 'register') {
        const r = register(m); if (r.error) return ws.send(JSON.stringify({ type: 'error', error: r.error }));
        u = r.user;
      } else if (m.type === 'login') u = Object.values(db.users).find(x => x.token === m.token);
      if (!u) return ws.send(JSON.stringify({ type: 'signedOut' }));
      if (online.has(u.id)) return ws.send(JSON.stringify({ type: 'error', error: 'You are already open in another tab.' }));
      id = u.id; online.set(id, ws);
      send(id, { type: 'token', token: u.token }); send(id, me(u));
    } else handle(id, m);
  });
  ws.on('close', () => {
    if (!id) return;
    leaveQueue(id); online.delete(id);
    const room = rooms.get(id); if (room) close(room, 'The other person disconnected.');
  });
});

server.listen(PORT, () => console.log(`Open http://localhost:${PORT}`));
