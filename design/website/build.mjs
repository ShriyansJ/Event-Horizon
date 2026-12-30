// Puts the design of the website together as one file that needs nothing else: node design/website/build.mjs
// Another place for the file, and a fixed height in pixels for showing it inside another page: node design/website/build.mjs <out.html> [height]
// website/build.mjs says publish instead of a height: everything as small as it goes
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createRequire } from 'node:module';
const here = import.meta.dirname, root = join(here, '../..'), ui = join(root, 'src/EventHorizon/ui'), [out = join(here, '../website.html'), how] = process.argv.slice(2), publish = how === 'publish', fixed = publish ? '' : how;
const { build, transform } = createRequire(join(ui, 'package.json'))('esbuild');
const read = f => readFileSync(join(here, 'src', f), 'utf8');
/** Swaps something that has to be there exactly once. */
const swap = (s, a, b) => { if (s.split(a).length !== 2) throw Error('expected once: ' + a); return s.replace(a, () => b); };
const js = (await build({ absWorkingDir: root, entryPoints: [join(here, 'src/film.js')], bundle: true, write: false, format: 'iife', target: 'chrome120', minify: !!how, legalComments: 'none', alias: { '@app': join(ui, 'src') }, loader: { '.js': 'js' } })).outputFiles[0].text;
const shapes = Object.fromEntries([...readFileSync(ui + '/src/icons.ts', 'utf8').matchAll(/^\s*(\w+): '(<.*?>)'/gm)].map(m => [m[1], m[2]]));
for (const [, k, v] of readFileSync(ui + '/src/icons.ts', 'utf8').matchAll(/(\w+): '(<[^']*>)'/g)) shapes[k] = v;
shapes.down = '<path d="M12 5v14M6 13l6 6 6-6"/>';
// a part of the page in a file of its own: <!--@name.html-->
const body0 = read('body.html').replace(/<!--@([\w.]+)-->/g, (_, f) => read(f).trimEnd()), icon = n => `<svg class="i"><use href="#${n}"/></svg>`;
const logo = '<svg viewBox="0 0 20 20" aria-hidden="true"><g transform="rotate(-14 10 10)"><circle cx="10" cy="9.7" r="4.9" fill="none" style="stroke:var(--amber)" stroke-width="1.25"/><path d="M.6 10.6Q10 9.1 19.4 10.6Q10 13.2 .6 10.6Z" style="fill:color-mix(in srgb, var(--amber) 55%, #fff)" stroke="#000" stroke-width=".9" paint-order="stroke"/></g></svg>';
const side = [['overview', 'Overview', '', 'on'], ['storage', 'My Storage', '71<i>%</i>'], ['large', 'Large Files', '3'], ['apps', 'Applications', '22.1<i>GB</i>'], ['dup', 'Duplicate Files', '2.9<i>GB</i>'], ['temp', 'Temporary Files', '12.4<i>GB</i>'], ['grew', 'What Grew', '+21.7<i>GB</i>'], ['bin', 'Recently Deleted', '1.3<i>GB</i>'], ['well', 'Gravity Well', '117<i>GB</i>', 'well'], ['settings', 'Settings', '']];
const kinds = [[123.3, '#e0a066'], [63, '#86aee6'], [22.1, '#b4bec9'], [36.7, '#dcc08a'], [9.7, '#c08468'], [6.2, '#ece6da'], [77.6, '#8d919c']], N = 100;
const ticks = Array.from({ length: N }, (_, i) => { let at = (i + .5) / N * 476.3; for (const [gb, c] of kinds) { if (at < gb) return `<u style="background:${c}"></u>`; at -= gb; } return '<u></u>'; }).join('');
const rows = [['Photo Studio cache', 'Untouched for 8 months', '9.1'], ['Temporary files', 'Left behind by programs', '5.8'], ['Starfall logs', 'Old logs', '3.4'], ['Holiday film (1).mp4', 'A second copy', '2.9'], ['Browser cache', 'Made again when needed', '2.2'], ['website packages', 'Untouched for 11 months', '1.6']];
// each with its picture in shots/, made by shots.mjs, what can be seen in it, and where in it that is: 0 at the left, 1 at the right
const more = [
  ['What grew', 'Compare a drive with yesterday, last week or last month, and see what took the space.', 'grew', 'The app says the drive gained 21.7 GB in seven days, and lists the folders that gained the most: the game Starfall with 14.2 GB, then screen recordings and photos', 1],
  ['Photos that look alike', 'Five shots of the same moment, side by side. One always stays.', 'alike', 'Five nearly identical photos of a lake at dusk in a list, one marked as the best and two ticked, above three of a beach', 1],
  ['Identical files', 'The same file twice, whatever each copy is called. One always stays.', 'copies', 'Pairs of identical files with the folder each is in. The newer copy of each is ticked, and the oldest stays', 1],
  ['Programs you don’t use', 'When you last opened each one, with its own uninstaller.', 'unused', 'Games and programs that have not been opened for months, each with the date it was last opened and an Uninstall button', 1],
  ['Move instead of delete', 'Send large things to another drive when they don’t have to go.', 'move', 'Large folders that could move to drive D. Two are ticked, 63.9 GB together', 1],
  ['A keep list', 'Whatever you put on it is never suggested, and the app asks before it goes.', 'keep', 'The keep list in Settings with three folders on it: Photos 2024, University and Holiday films', 1],
  ['Several at once', 'Hold Ctrl and click, or draw a box around them. Drag one in and they all go.', 'several', 'Two planets are already selected, and a box is being drawn around three more', .85],
  ['A plain list', 'The same drive as rows. Sort them by name, size, type or date.', 'list', 'The folders on drive C as rows, with the size, type and date of each, the largest first', 0],
  ['A map of blocks', 'The same drive again. The larger the block, the more space it takes.', 'map', 'The whole drive as a map: blocks of different sizes for games, films, photos and Windows, and the black hole in the free space', 0],
].map(([h, p, f, alt, at]) => `<li data-glow><h3>${h}</h3><p>${p}</p><a class="more-pic" href="website/shots/${f}.webp" data-at="${at}"><picture><source media="(max-width: 620px)" srcset="website/shots/${f}-close.webp" width="792" height="836"><img src="website/shots/${f}.webp" width="1440" height="1104" alt="${alt}" loading="lazy" decoding="async"></picture></a></li>`).join('');
const rules = [['delete anything by itself', 'It suggests. You choose, and you look through the list before anything goes.'], ['skip the Recycle Bin behind your back', 'What you delete can be put back. Emptying the bin always asks first, and so does deleting something it has no room for.'], ['touch Windows itself', 'Windows’ own files can’t be thrown in. Programs go through their own uninstaller.'], ['tell anyone about your files', 'What it finds stays on your PC. Once a day it asks GitHub for a newer version, and you can turn that off.']];
const fill = { SIDE: `<div class="brand">${logo}Event Horizon</div>` + side.map(([i, n, v, c]) => `<div class="${c ?? ''}">${icon(i)}${n}${v ? `<span>${v}</span>` : ''}</div>`).join(''), TICKS: ticks, LOGO: logo,
  ROWS: rows.map(([n, s, g]) => `<li><span>${n}<small>${s}</small></span><b>${g}<i>GB</i></b></li>`).join(''), MORE: more, RULES: rules.map(([h, p]) => `<li data-glow="one"><h3>${h}</h3><p>${p}</p></li>`).join('') };
let body = body0.replace(/<!--(\w+)-->/g, (_, k) => { if (fill[k] === undefined) throw Error('nothing for ' + k); return fill[k]; });
// what the page says before the script runs, and all it ever says without one: the chart, and the class for plain.css
const { usedAt } = await import('data:text/javascript;base64,' + Buffer.from((await build({ absWorkingDir: root, entryPoints: [join(here, 'src/data.js')], bundle: true, write: false, format: 'esm', minify: true, alias: { '@app': join(ui, 'src') } })).outputFiles[0].text).toString('base64'));
const high = u => 1 - (usedAt(u) - 185) / 175, line = Array.from({ length: 51 }, (_, i) => `${i * 20},${(high(i / 50) * 200).toFixed(1)}`).join(' ');
body = swap(body, '<polygon id="under"/><polyline id="line"/>', `<polygon id="under" points="0,200 ${line} 1000,200"/><polyline id="line" points="${line}"/>`);
for (const [a, b] of [['<div id="mark"><span id="when">Now</span>', `<div id="mark" style="--y:${(high(0) * 100).toFixed(1)}%"><span id="when">29 May</span>`], ['<span id="used">339</span>', `<span id="used">${usedAt(0).toFixed(0)}</span>`], ['<span id="sum">0.0</span>', '<span id="sum">25.0</span>']]) body = swap(body, a, b);
body = swap(body, '<div id="site">', '<div id="site" class="nojs">');
const defs = [...new Set([...body.matchAll(/href="#(\w+)"\/>/g)].map(m => m[1]).concat(['group', 'folder', 'games', 'video', 'apps', 'image', 'zip', 'doc', 'other']))].map(k => { if (!shapes[k]) throw Error('no icon ' + k); return `<symbol id="${k}" viewBox="0 0 24 24">${shapes[k]}</symbol>`; }).join('');
const font = readFileSync(ui + '/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2').toString('base64');
// the picture that keeps the hole's place. Whoever has the film never needs it, so on the website it is only fetched when it is about to show
const hole = publish ? 'url(website/still.webp)' : `url(data:image/webp;base64,${readFileSync(join(here, 'still.webp')).toString('base64')})`;
const still = `#still{--hole:${hole}}:is(.soon,.wait,.plain) #still{background-image:var(--hole)}@keyframes plain-in{to{opacity:1;background-image:var(--hole)}}`;
/* The narrow layout hangs on a class that film.js sets. Without scripts the same rules go by the shape of the window. */
function narrow(css) {
  let out = '';
  for (let i = 0; i < css.length;) {
    const a = css.indexOf('{', i);
    if (a < 0) break;
    let b = a + 1;
    for (let deep = 1; deep; b++) { if (b >= css.length) throw Error('a bracket is missing in the css'); deep += css[b] === '{' ? 1 : css[b] === '}' ? -1 : 0; }
    const head = css.slice(i, a).replace(/\/\*[^]*?\*\//g, '').trim(), inside = css.slice(a + 1, b - 1);
    if (head.startsWith('@')) { const some = /^@(container|media|supports)/.test(head) && narrow(inside); if (some) out += `${head}{${some}}`; }
    else if (head.includes('.tall')) out += head.replaceAll('.tall', '.nojs') + `{${inside}}\n`;
    i = b;
  }
  return out;
}
const main = ['style', 'nav', 'play', 'more', 'get'].map(f => read(f + '.css')).join('');
// The pictures for browsers without scripts. Everybody else never sees these lines, so nothing is fetched for nothing
const STILLS = ['size', 'age', 'drag', 'free', 'time', 'type', 'app', 'end'], shots = f => STILLS.map(n => `.nojs #${n} .pin{background-image:url(website/stills/${f}${n}.webp)}`).join('');
const noscript = `<noscript><style>.nojs #still{background-image:var(--hole);animation-delay:0s;animation-duration:0s}.nojs .pin{background:50% 46%/min(100cqw,190cqh) auto no-repeat}.nojs #time .pin{background-position:50% 10%}.nojs #end .pin{background-size:cover}${shots('')}@container site (max-aspect-ratio:1.22){.nojs .pin{background:50% 0/auto min(62cqh,134.1cqw) no-repeat}.nojs #end .pin{background-size:cover}${shots('n-')}}</style></noscript>`;
let css = main + `@container site (max-aspect-ratio: 1.22) {\n${narrow(main)}}\n` + read('plain.css');
if (publish) css = (await transform(css, { loader: 'css', minify: true, target: 'chrome120' })).code;
const size = fixed ? `#site{height:${fixed}px;border-radius:10px}` : 'html,body,#site{height:100%}body{background:#000}';
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Event Horizon website design</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
${css}${size}${still}
</style>
<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900;font-display:${publish ? 'swap' : 'block'}}</style>
${noscript}
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${defs}</defs></svg>
${body}
<script>
${js.replaceAll('</script', '<\\/script')}</script>
</body>
</html>
`;
writeFileSync(out, html);
if (!publish) console.log(basename(out), (html.length / 1024).toFixed(0) + ' KB', 'script', (js.length / 1024).toFixed(0) + ' KB');
