// node design/website/shots.mjs [another folder] [name name ...]
// Makes the pictures beside "What else it does": the real interface, with the invented files from docs/example and a few more from here.
// Needs Chrome or Edge, and the node_modules of src/EventHorizon/ui. EH_LOCK names a folder that stands for "a browser is open" while others wait for it.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';

const here = import.meta.dirname, ui = join(here, '../../src/EventHorizon/ui'), args = process.argv.slice(2), out = args.find(a => /[\\/]/.test(a)) ?? join(here, 'shots'), want = args.filter(a => !/[\\/]/.test(a));
const wait = ms => new Promise(r => setTimeout(r, ms)), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
/** The app in a window of this size, and the picture this much larger. On a phone only the part that matters is shown, and it is this wide. */
const W = 960, H = 736, SCALE = 1.5, CLOSE = 792;
mkdirSync(out, { recursive: true });

/* ---------- the interface, as its own build makes it, in a folder of our own ---------- */

const folder = mkdtempSync(join(tmpdir(), 'event-horizon-shots-')), page = join(folder, 'ui'), profile = join(folder, 'browser');
mkdirSync(page);
copyFileSync(join(ui, 'src/index.html'), join(page, 'index.html'));
for (const f of ['geist', 'geist-mono']) copyFileSync(join(ui, `node_modules/@fontsource-variable/${f}/files/${f}-latin-wght-normal.woff2`), join(page, f + '.woff2'));
await createRequire(join(ui, 'package.json'))('esbuild').build({ absWorkingDir: ui, entryPoints: { app: 'src/main.ts', style: 'src/style.css' }, bundle: true, outdir: page, target: 'chrome140', format: 'esm', minify: true, external: ['*.woff2'], logLevel: 'error', legalComments: 'none' });

/* ---------- what docs/example has no files for ---------- */

const MORE = `(() => {
  const GB = 2 ** 30, MB = 2 ** 20, ME = 'C:\\\\Users\\\\You\\\\', now = Date.now(), ago = days => new Date(now - days * 864e5).toISOString();
  const [GAMES, VIDEO, APPS, IMAGE, ZIP, DOC, OTHER] = [0, 1, 2, 3, 4, 5, 6], sum = l => l.reduce((n, w) => n + w.bytes, 0);
  const file = (name, dir, cat, bytes, days, more) => ({ key: dir + name, name, file: name, in: dir.replace(/\\\\$/, ''), cat, folder: false, bytes: Math.round(bytes), files: 1, days, group: false, care: false, audio: false, online: false, hidden: false, ...more });
  const view = (section, bundles, more) => { const all = bundles.flatMap(b => b.items); return { drive: 'C:\\\\', section, key: section, worlds: all, bytes: sum(all), count: all.length, bin: [], rows: all, bundles, crumbs: [], links: [], compared: true, ...more }; };
  // no more planets than there is room for, and only whole sets of them, as the program does it
  const whole = (l, most) => { const w = [], links = []; for (const b of l) if (w.length + b.items.length <= most) { w.push(...b.items); links.push(...b.items.slice(1).map(o => [b.items[0].key, o.key])); } return { worlds: w, links }; };
  const largest = (l, most) => { const rest = l.find(w => w.group), all = l.filter(w => w !== rest).sort((a, b) => b.bytes - a.bytes), left = all.slice(most); return rest && left.length ? [...all.slice(0, most), { ...rest, name: 412 + left.length + ' smaller items', bytes: rest.bytes + sum(left) }] : l; };
  const sets = l => ({ bytes: l.reduce((n, b) => n + b.bytes, 0), count: l.length });
  const photo = (scene, n, name, mb, size) => file(name, ME + 'Pictures\\\\Photos 2026\\\\', IMAGE, mb * MB, scene === 'lake' ? 143 : scene === 'sea' ? 118 : 96, { note: size ?? '6000 \\u00d7 4000', shot: scene + n });
  const looks = [
    ['lake', [photo('lake', 0, 'IMG_2214.jpg', 11.8), photo('lake', 1, 'IMG_2211.jpg', 11.2), photo('lake', 2, 'IMG_2212.jpg', 11.4), photo('lake', 3, 'IMG_2213.jpg', 10.9), photo('lake', 4, 'IMG_2215.jpg', 11.6)]],
    ['sea', [photo('sea', 0, 'IMG_2380.jpg', 9.7), photo('sea', 1, 'IMG_2379.jpg', 9.4), photo('sea', 2, 'IMG_2381.jpg', 9.1)]],
    ['hill', [photo('hill', 0, 'IMG_2467.jpg', 10.3), photo('hill', 0, 'IMG_2467 small.jpg', 1.4, '1600 \\u00d7 1067')]],
  ].map(([id, items]) => ({ id: 'look:' + id, title: items[0].name, text: 'photo', act: 'similar', bytes: sum(items.slice(1)), count: items.length, items }));
  const pair = (id, l) => ({ id, title: l[0].name, text: '', act: 'copies', bytes: sum(l.slice(1)), count: l.length, items: l });
  const copies = [
    pair('a', [file('Holiday film.mp4', ME + 'Videos\\\\Holiday films\\\\', VIDEO, 2.9 * GB, 480, { note: 'Oldest copy' }), file('Holiday film (1).mp4', ME + 'Downloads\\\\', VIDEO, 2.9 * GB, 410)]),
    pair('b', [file('House plans.pdf', ME + 'Documents\\\\House\\\\', DOC, 18.4 * MB, 620, { note: 'Oldest copy' }), file('plans final.pdf', ME + 'Desktop\\\\', DOC, 18.4 * MB, 602)]),
    pair('c', [file('IMG_1180.jpg', ME + 'Pictures\\\\Photos 2024\\\\', IMAGE, 9.2 * MB, 730, { note: 'Oldest copy' }), file('birthday.jpg', ME + 'Downloads\\\\', IMAGE, 9.2 * MB, 540)]),
  ];
  let example = null; // everything docs/example has on its drive, asked for when it is needed
  const mine = async names => { example ??= (await real('view', { section: 'overview' })).worlds; return names.map(n => example.find(w => w.name === n)); };
  const kept = [], D = { root: 'D:\\\\', label: 'Second drive', total: 931.5 * GB, free: 612 * GB, system: false, removable: false, scannedUtc: ago(.01), partial: false, denied: 0, read: 319 * GB, files: 48210, folders: 3900, byCategory: [0, 140 * GB, 0, 96 * GB, 41 * GB, 12 * GB, 30 * GB] };
  const program = (name, gb, days, opened = true) => file(name, 'C:\\\\Program Files\\\\', APPS, gb * GB, days, { folder: true, lock: 'program', ...(opened ? { note: 'opened', usedUtc: ago(days) } : {}) });
  const sections = {
    dup: a => view('dup', copies, { ...sets(copies), ...whole(copies, a.most) }),
    similar: a => view('similar', looks, { ...sets(looks), ...whole(looks, a.most), lookedUtc: ago(1) }),
    moveto: async () => { const items = await mine(['Holiday films', 'Photos 2024', 'Photos 2026', 'Screen recordings', 'Old laptop.zip', 'Raw clips']); return view('moveto', [{ id: 'moveto', title: '', text: '', act: 'moveto', bytes: sum(items), count: items.length, items }], { to: D.root, room: D.free }); },
    unused: async () => {
      const [a, b] = await mine(['Deep Harbour', 'Rally Nights']), idle = [a, b].map(w => ({ ...w, note: 'opened', usedUtc: ago(w.days) })).concat(program('Label Maker', 1.2, 233)), silent = [program('Scanner Tools', .4, 512, false)];
      return view('unused', [{ id: 'idle', title: '', text: '', act: 'uninstall', bytes: sum(idle), count: idle.length, items: idle }, { id: 'silent', title: '', text: '', act: 'uninstall', bytes: sum(silent), count: 1, items: silent }]);
    },
  };
  // what lies directly on the drive, as File Explorer would list it
  const top = (name, cat, gb, days, more) => file(name, 'C:\\\\', cat, gb * GB, days, { folder: true, note: 'Folder', ...more });
  const root = () => [top('Users', IMAGE, 148.2, 0), top('Games', GAMES, 123.3, 3, { lock: 'program' }), top('Windows', OTHER, 34.8, 0, { lock: 'windows' }), top('Program Files', APPS, 17, 1, { lock: 'windows' }), top('pagefile.sys', OTHER, 8, 0, { folder: false, note: 'System file', lock: 'windows', hidden: true }),
    top('ProgramData', APPS, 3.6, 0, { lock: 'windows' }), top('Program Files (x86)', APPS, 2.4, 12, { lock: 'windows' }), top('$Recycle.Bin', OTHER, 1.3, 1, { lock: 'windows', hidden: true }), top('Recovery', OTHER, .6, 300, { lock: 'windows', hidden: true }), top('Drivers', OTHER, .2, 512)];
  const EXTRA = {
    view: async (a, r) => { const v = sections[a.section] && !a.folder ? await sections[a.section](a) : await r(); if (v.section === 'overview') v.worlds = largest(v.worlds, a.most); for (const l of [v.worlds, v.rows]) for (const w of l) if (kept.includes(w.key)) w.kept = 'yes'; return v; },
    drives: async (_, r) => [...await r(), D], start: async (_, r) => { const s = await r(); s.drives.push(D); return s; },
    list: () => { const l = root(); return { path: 'C:\\\\', crumbs: [{ name: 'C:', path: 'C:\\\\' }], count: l.length, bytes: sum(l), largest: l[0].bytes, from: 0, rows: l }; },
    keep: async (a, r) => { const s = await r(); for (const p of a.paths) { const i = kept.indexOf(p); if (a.on && i < 0) kept.push(p); else if (!a.on && i >= 0) kept.splice(i, 1); } return { ...s, keep: [...kept] }; },
    set: async (_, r) => ({ ...await r(), keep: [...kept] }),
  };
  // every question goes past here on its way to docs/example/example.js
  const v = window.chrome.webview, post = v.postMessage, heard = [], open = new Map(); let last = 1e6;
  v.addEventListener(null, ({ data }) => { const f = open.get(data.id); if (f) { open.delete(data.id); f(data.answer); } });
  const real = (call, a) => new Promise(yes => { open.set(++last, yes); post({ id: last, call, with: a }); });
  v.addEventListener = (_, f) => heard.push(f);
  v.postMessage = async ({ id, call, with: a }) => { const answer = EXTRA[call] ? await EXTRA[call](a, () => real(call, a)) : await real(call, a); for (const f of heard) f({ data: { id, answer: structuredClone(answer) } }); };
  window.shotOf = key => looks.flatMap(b => b.items).find(w => w.key === key)?.shot;
})()`;

/* Nobody's photos: three places that don't exist, drawn here. The number is which shot of the same moment it is. */
const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function ridge(seed, base, high, rough) {
  const r = rnd(seed), a = Array.from({ length: 5 }, () => [r() * 6.28, r()]), y = x => base - high * (.5 + a.reduce((s, [p, k], i) => s + Math.sin(x / 600 * 6.28 * (.55 + i * rough) + p) * (.35 + k * .4) / (1 + i * 1.5), 0) * .42);
  return Array.from({ length: 81 }, (_, i) => `${i * 10 - 100},${y(i * 10 - 100).toFixed(1)}`).join(' ');
}
function photo(id) {
  const n = +id.slice(-1), at = id.slice(0, -1), [x, y, z, light] = [[0, 0, 1, 1], [-13, 5, 1.03, .93], [10, -5, 1.06, 1.05], [17, 7, 1.02, .87], [-7, -9, 1.1, 1.08]][n];
  const grain = '<filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  .9 0 0 0 -.33"/></filter>', wave = (fx, fy, s) => `<filter id="w" x="-10%" width="120%"><feTurbulence type="fractalNoise" baseFrequency="${fx} ${fy}" numOctaves="3" seed="${n + 3}"/><feDisplacementMap in="SourceGraphic" scale="${s}" xChannelSelector="R" yChannelSelector="G"/></filter>`, blur = (i, s) => `<filter id="${i}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${s}"/></filter>`;
  const ramp = (i, ...c) => `<linearGradient id="${i}" x2="0" y2="1">${c.map((k, j) => `<stop offset="${j / (c.length - 1)}" stop-color="${k}"/>`).join('')}</linearGradient>`;
  const scenes = {
    lake() {
      const land = `<ellipse cx="392" cy="262" rx="200" ry="70" fill="#ffd9a0" opacity=".55" filter="url(#b)"/><polygon points="${ridge(71, 255, 120, .7)} 700,330 -100,330" fill="#8f8aa6"/><polygon points="${ridge(23, 285, 95, .8)} 700,330 -100,330" fill="#66647f"/><polygon points="${ridge(47, 312, 80, 1.1)} 700,330 -100,330" fill="#3b4158"/><polygon points="${ridge(11, 328, 34, 1.9)} 700,332 -100,332" fill="#1d2432"/>`;
      const bx = 236 + n * 22;
      return `<defs>${ramp('s', '#33466f', '#8a86a8', '#e8ae8c', '#f7d3a0')}${ramp('d', '#0000', '#0b1322cc')}${wave('.012', '.13', 16)}${blur('b', 34)}</defs><rect x="-100" y="-100" width="800" height="432" fill="url(#s)"/>${land}
        <g filter="url(#w)"><g transform="matrix(1 0 0 -1 0 662)"><rect x="-100" y="-100" width="800" height="432" fill="url(#s)"/>${land}</g></g><rect x="-100" y="331" width="800" height="400" fill="url(#d)"/>
        <g fill="#0b0f18"><path d="M${bx} 420q34 13 74 0l-8 13q-28 7-56 0z"/><circle cx="${bx + 32}" cy="396" r="5.4"/><path d="M${bx + 25} 421q0-19 7-19t9 19z"/><path d="M${bx + 40} 408l25 20" stroke="#0b0f18" stroke-width="2"/></g><path d="M${bx + 4} 437q34 9 66 0l-9 17q-24 6-46 0z" fill="#0b0f18" opacity=".45" filter="url(#w)"/>
        <g stroke="#090d14" stroke-width="2.6" fill="none">${Array.from({ length: 26 }, (_, i) => `<path d="M${470 + i * 6.4} 640q${(i % 5) * 3 - 7}-${60 + i * 37 % 50} ${(i * 7) % 19 - 6}-${96 + i * 53 % 74}"/>`).join('')}</g>`;
    },
    sea() {
      const px = 330 + n * 26;
      return `<defs>${ramp('s', '#5f93b8', '#a9cbd6', '#efe3cb')}${ramp('m', '#4d8b9c', '#2f7186', '#6fb0b2')}${ramp('g', '#cdb48c', '#a98a60')}${wave('.01', '.16', 22)}${blur('b', 9)}</defs><rect x="-100" y="-100" width="800" height="400" fill="url(#s)"/><g fill="#fff" opacity=".5" filter="url(#b)"><ellipse cx="150" cy="120" rx="130" ry="13"/><ellipse cx="430" cy="78" rx="170" ry="11"/><ellipse cx="330" cy="172" rx="210" ry="8"/></g>
        <polygon points="${ridge(5, 268, 36, 1.4)} 700,292 -100,292" fill="#7f9ba3"/><rect x="-100" y="286" width="800" height="190" fill="url(#m)"/><g filter="url(#w)" fill="#f7fbf8">${[[318, 3, .35], [346, 4, .5], [380, 6, .7], [424, 11, .95]].map(([v, h, o], i) => `<rect x="${-120 + i * 37}" y="${v + n * 2}" width="900" height="${h}" opacity="${o}"/>`).join('')}</g>
        <path d="M-100 ${452 + n * 2}q200 ${26 - n * 7} 420 4t400 6v260h-820z" fill="url(#g)"/><path d="M-100 ${452 + n * 2}q200 ${26 - n * 7} 420 4t400 6v16q-200-14-400-5t-420-3z" fill="#fff" opacity=".55" filter="url(#w)"/>
        <g fill="#26313a"><circle cx="${px}" cy="398" r="8"/><path d="M${px - 10} 452q-3-42 10-44 13 2 10 44z" fill="#b8493c"/><path d="M${px - 7} 450h6l-1 41h-5zM${px + 2} 450h6l${2 + n} 40h-5z"/></g><path d="M${px - 6} 491l-52 15 60-10z" fill="#4e3c26" opacity=".5"/>`;
    },
    hill() {
      return `<defs>${ramp('s', '#7ba5cf', '#cfe0e8', '#f4ead2')}${ramp('g', '#94a854', '#4a6a30')}${ramp('h', '#6d8f4a', '#34552b')}${blur('b', 14)}</defs><rect x="-100" y="-100" width="800" height="500" fill="url(#s)"/><g fill="#fff" opacity=".8" filter="url(#b)"><ellipse cx="170" cy="130" rx="86" ry="24"/><ellipse cx="230" cy="112" rx="60" ry="26"/><ellipse cx="480" cy="190" rx="96" ry="18"/></g>
        <polygon points="${ridge(31, 330, 80, .8)} 700,420 -100,420" fill="#8fa9b4"/><polygon points="${ridge(63, 372, 60, .7)} 700,720 -100,720" fill="url(#h)"/><path d="M-100 470Q180 330 420 400T720 440V720H-100z" fill="url(#g)"/><path d="M250 640Q330 520 300 462T366 397" fill="none" stroke="#d9c79c" stroke-width="11" opacity=".8"/>
        <g fill="#24401f"><path d="M430 404h8v-34h-8z"/><circle cx="434" cy="346" r="32"/><circle cx="414" cy="360" r="20"/><circle cx="456" cy="358" r="22"/></g><circle cx="424" cy="334" r="18" fill="#4d7436"/>`;
    },
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><g style="filter:brightness(${light})"><g transform="translate(${300 + x} ${300 + y}) scale(${z}) translate(-300 -300)">${scenes[at]()}</g></g><defs>${grain}</defs><rect width="600" height="600" filter="url(#n)" opacity=".16"/></svg>`;
}

/* The page gets a clock that only moves when it is told to, as in docs/example/record.mjs. */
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

/* ---------- a hidden browser ---------- */

const server = createServer(async (q, a) => {
  const at = new URL(q.url, 'http://x');
  if (at.pathname === '/thumb' || at.pathname === '/media') { const id = await js(`shotOf(${JSON.stringify(at.searchParams.get('p'))}) ?? ''`).catch(() => ''); if (id) { a.setHeader('content-type', 'image/svg+xml'); a.end(photo(id)); } else { a.statusCode = 404; a.end(); } return; }
  const file = join(page, at.pathname === '/' ? 'index.html' : at.pathname.slice(1));
  if (!existsSync(file)) { a.statusCode = 404; a.end(); return; }
  a.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream'); a.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const lock = process.env.EH_LOCK;
while (lock) { try { mkdirSync(lock); break; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 12e4) { rmSync(lock, { recursive: true, force: true }); continue; } } catch { /* it has just been let go */ } await wait(500); } }
const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync), port = 9700 + Math.floor(Math.random() * 200);
const run = spawn(browser, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--hide-scrollbars', '--use-angle=d3d11', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore', windowsHide: true });
try { os.setPriority(run.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* it is only a kindness */ }

let socket, last = 0; const waiting = new Map();
const send = (method, params = {}) => new Promise((yes, no) => { waiting.set(++last, [yes, no]); socket.send(JSON.stringify({ id: last, method, params })); });
const js = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
async function open() {
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 100 && !await js('!!(window.EH && EH.S.data && window.advance)').catch(() => false); i++) await wait(100);
  for (let i = 0; i < 60; i++) { await js('advance(1, 20)'); if (i > 20 && await js('!!EH.live.intro')) break; }
  await js('hold(); EH.skip(); advance(420)');
}
const planet = name => js(`(() => { const b = EH.sky.shown.find(b => b.w.name === ${JSON.stringify(name)} && b.st === 'ok'), r = document.querySelector('#stage').getBoundingClientRect(); return [b.p.x + r.x, b.p.y + r.y]; })()`);
const spot = css => js(`(() => { const e = document.querySelector(${JSON.stringify(css)}); if (!e) throw Error('not there: ' + ${JSON.stringify(css)}); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const mouse = (type, [x, y], o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...o });
const press = async (at, modifiers = 0) => { const o = { button: 'left', clickCount: 1, modifiers }; await mouse('mousePressed', at, { ...o, buttons: 1 }); await mouse('mouseReleased', at, o); };
const click = async (css, frames = 60) => { const at = await spot(css); await mouse('mouseMoved', at); await press(at); await wait(60); await js(`advance(${frames}, 30)`); };
/** Puts this at the top of the page at the side, this far below its edge. */
const scrollTo = (css, gap) => js(`(() => { const p = document.querySelector('#pin'), e = ${css}; p.scrollTop += e.getBoundingClientRect().top - p.getBoundingClientRect().top - ${gap}; })()`);
const heading = text => `[...document.querySelectorAll('#pin h3')].find(e => e.textContent.trim() === '${text}')`;

/** The whole window, and for phones the part of it that matters: where it begins, and how wide and high it is. */
async function save(name, [x, y, w, h], rest = [560, 4], frames = 150) {
  if (rest) await mouse('mouseMoved', rest);
  await js(`advance(${frames}, 80)`); await js('advance(4, 60)');
  for (const [file, clip, scale] of [[name, [0, 0, W, H], 1], [name + '-close', [x, y, w, h], CLOSE / w / SCALE]]) {
    const f = Buffer.from((await send('Page.captureScreenshot', { format: 'webp', quality: 80, clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3], scale } })).data, 'base64');
    writeFileSync(join(out, file + '.webp'), f); console.log(file, Math.round(f.length / 1024) + ' KB');
  }
}
const PANEL = y => [W - 360, y, 360, 380];

const SHOTS = {
  async grew() { await click('#nav [data-arg=grew]', 200); await save('grew', PANEL(48)); },
  async alike() { await click('#nav [data-arg=dup]'); await click('#pin .tabs [data-arg=similar]', 200); for (const n of ['IMG_2212.jpg', 'IMG_2213.jpg']) await click(`#pin label[title$="${n}"]`); await scrollTo("document.querySelector('#pin .grp')", 58); await wait(900); await save('alike', PANEL(96)); },
  async copies() { await click('#nav [data-arg=dup]', 200); await click('#pin [data-do=spare]'); await js("document.querySelector('#pin').scrollTop = 0"); await save('copies', PANEL(290)); },
  async unused() { await click('#nav [data-arg=apps]'); await click('#pin .tabs [data-arg=unused]', 200); await save('unused', PANEL(270)); },
  async move() { await click('#nav [data-arg=large]'); await click('#pin .tabs [data-arg=moveto]', 200); for (const n of ['Holiday films', 'Photos 2024']) await click(`#pin [title$="${n}"]`); await save('move', PANEL(200)); },
  async map() { await click('#nav [data-arg=overview]'); await click('[data-do=mode][data-arg=treemap]', 200); await save('map', [80, 64, 520, 549]); },
  async list() { await click('[data-do=mode][data-arg=explorer]', 200); await save('list', [60, 56, 384, 405]); await click('[data-do=mode][data-arg=orbit]', 200); },
  async several() {
    await click('#nav [data-arg=overview]', 240);
    for (const n of ['Holiday films', 'Raw clips']) { const at = await planet(n); await mouse('mouseMoved', at, { modifiers: 2 }); await press(at, 2); await js('advance(40, 30)'); }
    // and a box that is still being drawn, round three or four more: where nothing stands on its edge, and clear of the hole
    await js('advance(150, 60)');
    const [x0, y0, x1, y1] = await js(`(() => {
      const l = EH.sky.shown.filter(b => b.p && b.op > .3).map(b => ({ x: b.p.x + 56, y: b.p.y, r: b.dia * b.k / 2, free: b.st === 'ok' && !b.w.lock && !b.w.group && !b.w.care, on: EH.S.pick.has(b.w.key) })), hole = [508, 330, 100]; let best = [-1e9];
      for (let x0 = 90; x0 < 700; x0 += 15) for (let y0 = 140; y0 < 420; y0 += 15) for (let x1 = x0 + 200; x1 < 930; x1 += 15) for (let y1 = y0 + 130; y1 < 500; y1 += 15) {
        const inside = l.filter(b => b.x > x0 && b.x < x1 && b.y > y0 && b.y < y1), free = inside.filter(b => b.free && !b.on).length;
        if (free < 2 || inside.some(b => b.on) || x0 < hole[0] + hole[2] && x1 > hole[0] - hole[2] && y0 < hole[1] + hole[2] && y1 > hole[1] - hole[2]) continue;
        const gap = Math.min(...l.map(b => Math.min(...[[x0, y0, x0, y1], [x1, y0, x1, y1], [x0, y0, x1, y0], [x0, y1, x1, y1]].map(([a, c, d, e]) => Math.hypot(Math.max(a - b.x, b.x - d, 0), Math.max(c - b.y, b.y - e, 0)) - b.r * 1.3))));
        const score = Math.min(gap, 28) + Math.min(free, 3) * 14 - (inside.length - free) * 9 - (x1 - x0) * (y1 - y0) / 6000;
        if (score > best[0]) best = [score, x0, y0, x1, y1];
      }
      return best.slice(1);
    })()`), held = { button: 'left', buttons: 1, modifiers: 2 };
    await mouse('mousePressed', [x0, y0], { ...held, clickCount: 1 }); await mouse('mouseMoved', [(x0 + x1) / 2, (y0 + y1) / 2], held); await mouse('mouseMoved', [x1, y1], held);
    await js(`(() => { const e = document.createElement('div'); e.id = 'arrow'; e.style.cssText = 'position:fixed;z-index:99;pointer-events:none;left:${x1 - 2}px;top:${y1 - 1}px'; e.innerHTML = '<svg width="20" height="28" viewBox="0 0 20 28"><path d="M2 1.5v20.2l4.9-4.5 3.2 7.6 3.7-1.6-3.2-7.4h6.6z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>'; document.body.append(e); })()`);
    const cx = Math.max(0, Math.min(W - 520, (x0 + x1) / 2 - 260)); await save('several', [cx, 130, 520, 549], null, 4); await mouse('mouseReleased', [x1, y1], { button: 'left', clickCount: 1, modifiers: 2 }); await js("document.querySelector('#arrow').remove(); advance(30, 30)");
  },
  async keep() {
    await click('#nav [data-arg=overview]', 200); await js('EH.S.pick.clear()');
    for (const n of ['Photos 2024', 'University', 'Holiday films']) { const at = await planet(n); await mouse('mouseMoved', at, { modifiers: 2 }); await press(at, 2); await js('advance(20, 30)'); }
    await click('[data-do=pickKeep]', 60); await js('advance(480)'); await click('[data-arg=settings]', 200); await scrollTo(heading('Keep list'), 60); await save('keep', PANEL(92));
  },
};

const stop = setTimeout(() => { console.error('took too long'); void end(1); }, 100_000);
async function end(code) {
  clearTimeout(stop); try { await Promise.race([send('Browser.close'), wait(1500)]); } catch { /* it is gone already */ }
  run.kill(); server.close(); if (lock) rmSync(lock, { recursive: true, force: true });
  await wait(500); try { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows clears it one day */ }
  process.exit(code);
}
try {
  let to; for (let i = 0; i < 100 && !to; i++) { try { to = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch { /* not up yet */ } if (!to) await wait(100); }
  socket = new WebSocket(to.webSocketDebuggerUrl); await new Promise(r => { socket.onopen = r; });
  socket.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const [yes, no] = waiting.get(d.id); waiting.delete(d.id); if (d.error) no(Error(d.error.message)); else yes(d.result); } else if (d.method === 'Runtime.exceptionThrown') console.error(d.params.exceptionDetails.exception?.description); };
  await send('Runtime.enable'); await send('Page.enable');
  for (const source of [CLOCK, readFileSync(join(here, '../../docs/example/example.js'), 'utf8'), MORE]) await send('Page.addScriptToEvaluateOnNewDocument', { source });
  await open();
  for (const [name, f] of Object.entries(SHOTS)) if (!want.length || want.includes(name)) await f();
  await end(0);
} catch (e) { console.error(e); await end(1); }
