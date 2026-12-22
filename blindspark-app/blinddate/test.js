// Run: npm test  (starts a server with a 1-second date and two fake users)
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const WebSocket = require('ws');
const DB = require('path').join(require('os').tmpdir(), `bd-${process.pid}.json`);
const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT: 3999, DATE_SECONDS: 1, DB_FILE: DB } });
const client = () => new Promise(res => {
  const ws = new WebSocket('ws://localhost:3999'), got = [];
  ws.on('message', d => got.push(JSON.parse(d)));
  ws.on('open', () => res({ got, send: m => ws.send(JSON.stringify(m)),
    async wait(type, ok = () => true) {
      for (let i = 0; i < 300; i++) {
        const k = got.findIndex(m => m.type === type && ok(m));
        if (k >= 0) return got.splice(k, 1)[0];
        await new Promise(r => setTimeout(r, 10));
      }
      throw new Error('no ' + type);
    } }));
});
const user = (n, extra) => ({ type: 'register', phone: '900000000' + n, fullName: 'Test ' + n, nickname: 'u' + n,
  dob: '2000-01-01', gender: 'woman', seeking: 'anyone', job: 'job' + n, consent: 'on',
  photo: 'data:image/jpeg;base64,AAAA', ...extra });
srv.stdout.once('data', async () => {
  try {
    const kid = await client(); kid.send(user(9, { dob: '2015-01-01' }));
    assert.match((await kid.wait('error')).error, /18/);
    const a = await client(), b = await client();
    a.send(user(1)); b.send(user(2)); await a.wait('me'); await b.wait('me');
    a.send({ type: 'demoPlan', plan: 'pro' }); await a.wait('me');
    a.send({ type: 'find' }); await a.wait('waiting'); b.send({ type: 'find' });
    const da = await a.wait('date'), db = await b.wait('date');
    assert.strictEqual(da.partner.job, 'job2');          // Pro sees profile
    assert.strictEqual(db.partner.job, undefined);       // Free does not
    assert.strictEqual(da.partner.photo, undefined);     // photos hidden
    assert.strictEqual(da.voiceAllowed, false);          // Free partner: text only
    a.send({ type: 'chat', body: 'hi' }); assert.strictEqual((await b.wait('chat')).body, 'hi');
    a.send({ type: 'chat', body: 'call me 98765 43210' });
    assert.match((await a.wait('error')).error, /contact/);
    a.send({ type: 'icebreaker' }); assert.ok((await b.wait('suggestion')).body);
    assert.ok(!b.got.some(x => x.type === 'chat'));      // blocked message not delivered
    await a.wait('decide'); await b.wait('decide');
    a.send({ type: 'choice', match: true }); b.send({ type: 'choice', match: true });
    const m = await a.wait('me', x => x.matches.length === 1);
    assert.ok(m.matches[0].photo);
    console.log('All checks passed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  srv.kill(); fs.rmSync(DB, { force: true }); process.exit();
});
