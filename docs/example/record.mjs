// node docs/example/record.mjs [stills] [clip]
// Makes the pictures in the README: the real interface, with the invented files from example.js. Needs Chrome or Edge, and a built interface.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const here = import.meta.dirname, page = join(here, '../../src/EventHorizon/ui/dist'), out = join(here, '..'), want = process.argv.slice(2);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }, wait = ms => new Promise(r => setTimeout(r, ms));

/* The page gets a clock that only moves when a picture has been taken, so that every frame is there however long it takes. */
const CLOCK = `(() => {
  let t = 1000, id = 1e6, frames = [], timers = [], held = false; const real = setTimeout.bind(window), old = clearTimeout.bind(window), begun = new WeakMap();
  window.requestAnimationFrame = f => frames.push(f);
  window.setTimeout = (f, ms = 0, ...a) => held ? (timers.push([++id, t + ms, f, a]), id) : real(f, ms, ...a);
  window.clearTimeout = n => { if (n > 1e6) timers = timers.filter(q => q[0] !== n); else old(n); };
  window.hold = () => { held = true; };
  window.advance = (n, pause = 0) => new Promise(done => {
    for (; n > 0; n--) {
      t += 1000 / 60;
      for (const q of timers.filter(q => q[1] <= t)) { timers = timers.filter(o => o !== q); q[2](...q[3]); }
      const now = frames; frames = []; for (const f of now) f(t);
      for (const a of document.getAnimations()) { const at = (begun.get(a) ?? 0) + 1000 / 60, end = a.effect.getComputedTiming().endTime; begun.set(a, at); if (at >= end) a.finish(); else { a.pause(); a.currentTime = at; } }
    }
    real(done, pause);
  });
})()`;

const server = createServer((q, a) => {
  const file = join(page, q.url === '/' ? 'index.html' : q.url.slice(1).split('?')[0]);
  if (!existsSync(file)) { a.statusCode = 404; a.end(); return; }
  a.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream'); a.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const profile = mkdtempSync(join(tmpdir(), 'event-horizon-example-')), port = 9700 + Math.floor(Math.random() * 200);
const run = spawn(browser, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--use-angle=d3d11', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });

let socket, last = 0; const waiting = new Map();
const send = (method, params = {}) => new Promise((yes, no) => { waiting.set(++last, [yes, no]); socket.send(JSON.stringify({ id: last, method, params })); });
const js = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };

async function open(width, height, scale) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 100 && !await js('!!(window.EH && EH.S.data && window.advance)').catch(() => false); i++) await wait(100);
  for (let i = 0; i < 60; i++) { await js('advance(1, 20)'); if (i > 20 && await js('!!EH.live.intro')) break; }
  await js('hold(); EH.skip(); advance(420)');
}
const planet = name => js(`(() => { const b = EH.sky.shown.find(b => b.w.name === ${JSON.stringify(name)} && b.st === 'ok'), r = document.querySelector('#stage').getBoundingClientRect(); return [b.p.x + r.x, b.p.y + r.y]; })()`);
const spot = css => js(`(() => { const r = document.querySelector(${JSON.stringify(css)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const hole = () => js(`(() => { const r = document.querySelector('#stage').getBoundingClientRect(), p = document.querySelector('#panel'); return [r.x + (EH.V.W - (p.classList.contains('on') ? p.offsetWidth : 0)) / 2, r.y + EH.V.H * .45]; })()`);
const mouse = (type, [x, y], o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...o });
const press = async (at, modifiers = 0, button = 'left') => { const o = { button, clickCount: 1, modifiers }; await mouse('mousePressed', at, { ...o, buttons: button === 'left' ? 1 : 2 }); await mouse('mouseReleased', at, o); };
const click = async (css) => { const at = await spot(css); await mouse('mouseMoved', at); await press(at); await wait(60); await js('advance(150)'); };
const picture = async (quality) => Buffer.from((await send('Page.captureScreenshot', { format: 'webp', quality })).data, 'base64');

/* ---------- an animated WebP: a list of ordinary ones with a time for each ---------- */

const n24 = n => Buffer.from([n & 255, n >> 8 & 255, n >> 16 & 255]);
const chunk = (name, data) => { const size = Buffer.alloc(4); size.writeUInt32LE(data.length); return Buffer.concat([Buffer.from(name), size, data, Buffer.alloc(data.length % 2)]); };
function film(frames, width, height, ms) {
  const inside = f => { const l = []; for (let i = 12; i < f.length;) { const name = f.toString('latin1', i, i + 4), size = f.readUInt32LE(i + 4); if (['VP8 ', 'VP8L', 'ALPH'].includes(name)) l.push(chunk(name, f.subarray(i + 8, i + 8 + size))); i += 8 + size + size % 2; } return Buffer.concat(l); };
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', Buffer.concat([Buffer.from([2, 0, 0, 0]), n24(width - 1), n24(height - 1)])), chunk('ANIM', Buffer.alloc(6)),
    ...frames.map(f => chunk('ANMF', Buffer.concat([n24(0), n24(0), n24(width - 1), n24(height - 1), n24(ms), Buffer.from([2]), inside(f)])))]);
  const head = Buffer.alloc(8); head.write('RIFF'); head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

async function stills() {
  // the pointer rests where there is nothing to light up
  const save = async name => { if (name !== 'menu.webp') { await mouse('mouseMoved', [700, 6]); await js('advance(40, 60); advance(40)'); } const f = await picture(88); writeFileSync(join(out, name), f); console.log(name, Math.round(f.length / 1024), 'KB'); };
  await open(1440, 880, 1.5);
  const at = await planet('Holiday films'); await mouse('mouseMoved', at); await press(at, 0, 'right'); await wait(150); await js('advance(60)'); await save('menu.webp');
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', windowsVirtualKeyCode: 27 });
  await click('[data-arg=well]'); await js('advance(120)'); await click('#pin [data-do=goal][data-arg="25"]'); await js('advance(120)'); await save('free-up.webp');
  await click('[data-arg=grew]'); await js('advance(240)'); await save('what-grew.webp');
  await click('#pin .tabs [data-arg=time]'); await js('advance(240)'); for (let i = 0; i < 11; i++) await click('#pin [data-do=step][data-arg="-1"]'); await js('advance(240)'); await save('time-travel.webp');
  await click('[data-arg=settings]'); await js('advance(60)'); await click('.discs [data-arg=blue]'); await click('[data-arg=overview]'); await js('advance(300)'); await save('blue.webp');
  await click('[data-arg=settings]'); await js('advance(60)'); await click('.discs [data-arg=amber]'); await js('advance(240)');
  await click('[data-arg=overview]'); await click('[data-do=mode][data-arg=galaxy]'); await js('advance(240)'); await save('galaxy.webp');
}

async function clip() {
  const width = 1160, height = 700, rate = 20, frames = [];
  await open(width, height, 1);
  await js(`(() => { const e = document.createElement('div'); e.style.cssText = 'position:fixed;left:0;top:0;z-index:99;pointer-events:none'; e.innerHTML = '<svg width="20" height="28" viewBox="0 0 20 28"><path d="M2 1.5v20.2l4.9-4.5 3.2 7.6 3.7-1.6-3.2-7.4h6.6z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>'; document.documentElement.append(e); window.pointer = (x, y) => { e.style.transform = 'translate(' + (x - 2) + 'px,' + (y - 1) + 'px)'; }; })()`);
  let me = [width * .60, height * .86], held = {};
  const frame = async () => { await js(`pointer(${me}); advance(${60 / rate}, 8)`); frames.push(await picture(+(process.env.QUALITY ?? 42))); };
  const stay = async s => { for (let i = 0; i < s * rate; i++) await frame(); };
  // the target moves, so it is looked up again for every frame
  const move = async (to, s) => { const from = [...me], n = Math.round(s * rate); for (let i = 1; i <= n; i++) { const x = i / n, e = x < .5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2, b = await to(); me = [from[0] + (b[0] - from[0]) * e, from[1] + (b[1] - from[1]) * e]; await mouse('mouseMoved', me, held); await frame(); } };
  const CTRL = 2;
  await stay(.7);
  for (const name of ['Raw clips', 'Old laptop.zip', 'University']) { await move(() => planet(name), .75); await press(me, CTRL); await stay(.3); }
  await stay(.5);
  await mouse('mousePressed', me, { button: 'left', buttons: 1, clickCount: 1 }); held = { button: 'left', buttons: 1 };
  await move(hole, 1.3); await stay(.5);
  await mouse('mouseReleased', me, { button: 'left', clickCount: 1 }); held = {};
  await stay(2.1);
  await move(() => spot('#read [data-do=goal]'), .8); await press(me); await stay(.7);
  await move(() => spot('#pin [data-do=goal][data-arg="50"]'), .7); await press(me); await stay(2);
  const f = film(frames, width, height, 1000 / rate); writeFileSync(join(out, 'clip.webp'), f); console.log('clip.webp', frames.length, 'frames', (f.length / 2 ** 20).toFixed(1), 'MB');
}

const stop = setTimeout(() => { console.error('took too long'); run.kill(); process.exit(1); }, 180_000);
try {
  let to; for (let i = 0; i < 100 && !to; i++) { try { to = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch { await wait(100); } }
  socket = new WebSocket(to.webSocketDebuggerUrl); await new Promise(r => { socket.onopen = r; });
  socket.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const [yes, no] = waiting.get(d.id); waiting.delete(d.id); if (d.error) no(Error(d.error.message)); else yes(d.result); } else if (d.method === 'Runtime.exceptionThrown') console.error(d.params.exceptionDetails.exception?.description); };
  await send('Runtime.enable'); await send('Page.enable');
  for (const source of [CLOCK, readFileSync(join(here, 'example.js'), 'utf8')]) await send('Page.addScriptToEvaluateOnNewDocument', { source });
  if (!want.length || want.includes('stills')) await stills();
  if (!want.length || want.includes('clip')) await clip();
} finally { clearTimeout(stop); run.kill(); server.close(); await wait(500); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
process.exit(0);
