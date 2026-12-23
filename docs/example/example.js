/*
 * Made-up files, for the pictures in the README. This is not part of the app, and the app never loads it.
 *
 * The interface asks the program behind it for everything it shows. Here that program is replaced by this file, which answers with an
 * invented drive called "Example". Nothing on the PC is read or changed.
 */
(() => {
  const GB = 2 ** 30, ROOT = 'C:\\', ME = 'C:\\Users\\You\\', now = Date.now(), ago = hours => new Date(now - hours * 36e5).toISOString();
  const [GAMES, VIDEO, APPS, IMAGE, ZIP, DOC, OTHER] = [0, 1, 2, 3, 4, 5, 6];
  let next = 1;
  const thing = (name, dir, cat, gb, days, more = {}) => ({ key: dir + name, name, file: name, in: dir.replace(/\\$/, '') || ROOT, cat, folder: !/\.\w{3,4}$/.test(name), bytes: Math.round(gb * GB), files: 1 + Math.round(gb * 90), days, group: false, care: false, audio: false, online: false, hidden: false, ...more });

  let files = [
    thing('Starfall', 'C:\\Games\\', GAMES, 61.4, 3, { lock: 'program' }), thing('Deep Harbour', 'C:\\Games\\', GAMES, 38.2, 410, { lock: 'program' }), thing('Rally Nights', 'C:\\Games\\', GAMES, 23.7, 860, { lock: 'program' }),
    thing('Holiday films', ME + 'Videos\\', VIDEO, 41.3, 480), thing('Screen recordings', ME + 'Videos\\', VIDEO, 12.8, 64), thing('Raw clips', ME + 'Videos\\', VIDEO, 8.9, 790),
    thing('Photos 2024', ME + 'Pictures\\', IMAGE, 22.6, 520), thing('Photos 2026', ME + 'Pictures\\', IMAGE, 14.1, 2),
    thing('Old laptop.zip', ME + 'Downloads\\', ZIP, 9.7, 1240), thing('University', ME + 'Documents\\', DOC, 6.2, 900),
    thing('Photo Studio', 'C:\\Program Files\\', APPS, 9.4, 21, { lock: 'program' }), thing('Code Workshop', 'C:\\Program Files\\', APPS, 7.6, 1, { lock: 'program' }), thing('Browser data', ME + 'AppData\\Local\\', APPS, 5.1, 0, { care: true }),
    thing('Windows', ROOT, OTHER, 34.8, 0, { lock: 'windows' }), thing('Page file', ROOT, OTHER, 8, 0, { lock: 'windows', folder: false }), thing('Temporary files', ME + 'AppData\\Local\\', OTHER, 9.2, 0, { care: true }),
  ];
  const rest = { ...thing('412 smaller items', '', OTHER, 18.3, 12), key: '~more:16', in: '', group: true, folder: true };
  let bin = [{ ...thing('Setup files', ME + 'Downloads', OTHER, 1.3, 1), key: 'bin:0', in: ME + 'Downloads' }];
  const idea = (name, dir, gb, days, note, more) => thing(name, dir, OTHER, gb, days, { note, folder: true, ...more });
  const safe = () => [
    idea('Photo Studio cache', ME + 'AppData\\Local\\Photo Studio\\', 9.1, 240, 'Caches'), idea('Temporary files', ME + 'AppData\\Local\\Temp\\', 5.8, 30, 'Left behind by programs'), idea('Starfall logs', ME + 'AppData\\Local\\Starfall\\', 3.4, 95, 'Old logs'),
    idea('Holiday film (1).mp4', ME + 'Downloads\\', 2.9, 410, `Also in ${ME}Videos`, { cat: VIDEO, folder: false }), idea('Browser cache', ME + 'AppData\\Local\\Browser\\', 2.2, 16, 'Caches'), idea('website packages', ME + 'Documents\\Code\\', 1.6, 320, 'Project packages'),
  ];
  const likely = () => [idea('Office setup.exe', ME + 'Downloads\\', 2.7, 380, 'Installers', { cat: APPS, folder: false }), idea('Printer driver.exe', ME + 'Downloads\\', .6, 700, 'Installers', { cat: APPS, folder: false })];
  const yours = () => files.filter(f => !f.lock && !f.care && f.days > 365).map(f => ({ ...f, note: 'Left alone for years' }));
  const sum = l => l.reduce((n, w) => n + w.bytes, 0), sized = l => [...l].sort((a, b) => b.bytes - a.bytes);
  const pack = (id, title, text, items) => ({ id, title, text, act: 'recycle', bytes: sum(items), count: items.length, items });

  const settings = { motion: true, dim: false, explorerUnits: true, showHidden: true, findDuplicates: true, startWithWindows: false, updates: true, disc: 'amber', sounds: false, brief: false, watch: false, watchBelow: 10, skip: [], keep: [] };
  const used = () => sum(files) + rest.bytes + sum(bin) + 6 * GB, total = 476.3 * GB;
  const drive = () => { const by = Array(7).fill(0); for (const f of [...files, rest]) by[f.cat] += f.bytes; return { root: ROOT, label: 'Example', total, free: total - used(), system: true, removable: false, scannedUtc: ago(.06), partial: false, denied: 4, read: used() - 2 * GB, files: 412806, folders: 63110, byCategory: by }; };
  const view = (section, more) => ({ drive: ROOT, section, key: section, worlds: [], bytes: 0, count: 0, bin: [], rows: [], bundles: [], crumbs: [], links: [], compared: true, ...more });

  const grew = () => {
    const rows = [['Starfall', 14.2], ['Screen recordings', 6.6], ['Photos 2026', 3.9], ['Temporary files', 2.4], ['Browser data', .8]].map(([n, gb]) => ({ ...files.find(f => f.name === n), by: gb * GB })).filter(w => w.key);
    return view('grew', { worlds: rows, rows, count: rows.length, bytes: rows.reduce((n, w) => n + w.by, 0), difference: { with: ago(168), net: 21.7 * GB, others: [ago(24), ago(168), ago(720)], shrank: [{ ...thing('Old backup', ME + 'Documents\\', ZIP, 4.1, 700), key: 'gone:old', by: -4.1 * GB }, { ...files.find(f => f.name === 'Code Workshop'), by: -2.1 * GB }] } });
  };
  const well = section => { const bundles = [pack('cache', 'Caches', 'Copies that programs keep to save time. They make them again when they need them.', safe().filter(w => w.note === 'Caches')), pack('temp', 'Temporary files', 'Programs left these behind and have not touched them for two weeks.', safe().slice(1, 3)), pack('dup', 'Identical copies', 'Each of these matches another file byte for byte. The other copy stays.', safe().slice(3, 4)), pack('installers', 'Installers', 'You only need these once, and can download them again.', likely()), pack('old', 'Left alone for years', '', yours())]; return view(section, { bundles, worlds: sized(bundles.flatMap(b => b.items)).slice(0, 11), bytes: sum(bundles.flatMap(b => b.items)), count: 12 }); };
  const SECTIONS = {
    overview: a => { const l = a.cat === null || a.cat === undefined ? files : files.filter(f => f.cat === a.cat); return view('overview', { key: `drive:${a.cat}`, worlds: a.cat == null ? [...l, rest] : l, bin: a.cat == null ? bin : [], bytes: sum(l), count: l.length }); },
    large: () => { const l = sized(files.filter(f => !f.folder)); return view('large', { worlds: l, rows: l, count: l.length, bytes: sum(l) }); },
    apps: () => { const l = sized(files.filter(f => f.cat === APPS)); return view('apps', { worlds: l, rows: l, count: l.length, bytes: sum(l) }); },
    bin: () => view('bin', { bin, rows: bin, count: bin.length, bytes: sum(bin) }), grew, well: () => well('well'), temp: () => well('temp'),
    dup: () => view('dup'),
  };

  // seven months of scans: each thing arrives at some point, and grows until now
  const past = () => {
    const n = 26, at = i => i / (n - 1), begun = { Starfall: .5, 'Raw clips': .05, 'Holiday films': .18, 'Photos 2026': .12, 'Screen recordings': .34, 'Deep Harbour': -.4, 'Photo Studio': .28 };
    const worlds = [...files.map(f => ({ world: f, bytes: Array.from({ length: n }, (_, i) => { const from = begun[f.name] ?? -1, k = from < -.9 ? .9 + .1 * at(i) : Math.max(0, Math.min(1, (at(i) - from) / .42)); return Math.round(f.bytes * (i === n - 1 ? 1 : k)); }) })),
      { world: { ...thing('Old backup', ME + 'Documents\\', ZIP, 0, 60), key: 'gone:' + ME + 'Documents\\Old backup', folder: true, note: 'No longer there' }, bytes: Array.from({ length: n }, (_, i) => at(i) < .72 ? 33 * GB : 0) }].sort((a, b) => Math.max(...b.bytes) - Math.max(...a.bytes));
    return { drive: ROOT, times: Array.from({ length: n }, (_, i) => ago((1 - at(i)) * 5000)), used: Array.from({ length: n }, (_, i) => worlds.reduce((s, w) => s + w.bytes[i], rest.bytes)), worlds };
  };

  const ANSWERS = {
    past, brief: () => ({ drive: ROOT, with: ago(720), net: 21.7 * GB, grew: grew().rows.slice(0, 3), safe: sum(safe()), movable: 0 }), shots: () => ({ count: 0, items: [] }), cleaned: () => ({ freed: 0, thisMonth: 0, best: 0, times: 0, months: [], entries: [] }),
    start: () => ({ settings, drives: [drive()], drive: ROOT, version: '1.2.0', tips: false }), drives: () => [drive()],
    view: a => a.folder ? view('overview', { key: 'folder:' + a.folder, crumbs: [{ name: 'C:', path: ROOT }, { name: a.folder.split('\\').pop(), path: a.folder }] }) : (SECTIONS[a.section] ?? SECTIONS.overview)(a),
    facts: () => ({ drive: ROOT, large: 3, apps: 22.1 * GB, copies: 2.9 * GB, temporary: 12.4 * GB, bin: sum(bin), binCount: bin.length, binLimit: 60 * GB, well: sum([...safe(), ...likely(), ...yours()]), grew: 21.7 * GB, compared: true }),
    plan: a => {
      const chosen = [], need = a.goal - sum(bin); let got = 0;
      for (const w of [...safe(), ...likely()]) if (got < need) { chosen.push(w.key); got += w.bytes; }
      return { drive: ROOT, goal: a.goal, bin: sum(bin), found: sum([...safe(), ...likely()]), chosen, tiers: [pack('safe', '', '', safe()), pack('likely', '', '', likely()), pack('yours', '', '', yours())] };
    },
    map: () => Array.from({ length: 7 }, (_, cat) => { const l = files.filter(f => f.cat === cat); return { cat, bytes: sum(l) + (cat === OTHER ? rest.bytes : 0), items: sized(l) }; }),
    list: () => ({ path: ROOT, crumbs: [{ name: 'C:', path: ROOT }], count: files.length, bytes: sum(files), largest: sized(files)[0].bytes, from: 0, rows: sized(files) }),
    describe: a => {
      const world = files.find(f => f.key === a.key) ?? [...safe(), ...likely()].find(f => f.key === a.key), locked = world.lock === 'windows' || world.lock === 'program';
      const verdict = world.lock === 'windows' ? { level: 'keep', title: 'Keep it', text: 'This is part of Windows, so the app leaves it alone.' } : world.lock ? { level: 'uninstall', title: 'Uninstall it instead', text: 'Uninstalling it properly leaves nothing behind.' } : { level: 'think', title: 'Think first', text: 'This is your own folder. Look inside before it goes.' };
      return { world, kind: world.folder ? 'Folder' : 'File', length: world.bytes, folders: 12, createdUtc: ago(world.days * 24 + 900), modifiedUtc: ago(world.days * 24), verdict, guard: locked ? 'no' : world.care ? 'ask' : 'free', guardText: '', contents: [], inside: 0, uninstall: world.lock === 'program' ? 'own' : undefined, copies: [], missing: false };
    },
    search: a => { const l = files.filter(f => f.name.toLowerCase().includes(a.text.toLowerCase())); return { chips: [], count: l.length, bytes: sum(l), hits: l }; },
    recycle: a => {
      const l = files.filter(f => a.keys.includes(f.key));
      files = files.filter(f => !l.includes(f));
      bin = sized([...bin, ...l.map(f => ({ ...f, key: 'bin:' + next++, days: 0 }))]);
      return { outcome: 'Done', text: '', gone: l.map(f => f.key), bytes: sum(l) };
    },
    recycleCopies: a => ANSWERS.recycle(a),
    set: a => Object.assign(settings, a), keep: () => settings, update: () => ({ reached: true }),
  };

  const heard = [];
  window.chrome = Object.assign(window.chrome ?? {}, { webview: {
    addEventListener: (_, f) => heard.push(f),
    postMessage: ({ id, call, with: a }) => queueMicrotask(() => { const answer = structuredClone(ANSWERS[call]?.(a) ?? null); for (const f of heard) f({ data: { id, answer } }); }),
  } });
})();
