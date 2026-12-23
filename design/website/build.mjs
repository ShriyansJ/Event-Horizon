// Puts the design of the website together as one file that needs nothing else: node design/website/build.mjs
// Another place for the file, and a fixed height in pixels for showing it inside another page: node design/website/build.mjs <out.html> [height]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const here = import.meta.dirname, root = join(here, '../..'), ui = join(root, 'src/EventHorizon/ui'), [out = join(here, '../website.html'), fixed] = process.argv.slice(2);
const { build } = createRequire(join(ui, 'package.json'))('esbuild');
const read = f => readFileSync(join(here, 'src', f), 'utf8');
const js = (await build({ absWorkingDir: root, entryPoints: [join(here, 'src/film.js')], bundle: true, write: false, format: 'iife', target: 'chrome120', minify: !!fixed, legalComments: 'none', alias: { '@app': join(ui, 'src') }, loader: { '.js': 'js' } })).outputFiles[0].text;
const shapes = Object.fromEntries([...readFileSync(ui + '/src/icons.ts', 'utf8').matchAll(/^\s*(\w+): '(<.*?>)'/gm)].map(m => [m[1], m[2]]));
for (const [, k, v] of readFileSync(ui + '/src/icons.ts', 'utf8').matchAll(/(\w+): '(<[^']*>)'/g)) shapes[k] = v;
shapes.down = '<path d="M12 5v14M6 13l6 6 6-6"/>';
const body0 = read('body.html'), icon = n => `<svg class="i"><use href="#${n}"/></svg>`;
const logo = '<svg viewBox="0 0 20 20" aria-hidden="true"><g transform="rotate(-14 10 10)"><circle cx="10" cy="9.7" r="4.9" fill="none" style="stroke:var(--amber)" stroke-width="1.25"/><path d="M.6 10.6Q10 9.1 19.4 10.6Q10 13.2 .6 10.6Z" style="fill:color-mix(in srgb, var(--amber) 55%, #fff)" stroke="#000" stroke-width=".9" paint-order="stroke"/></g></svg>';
const side = [['overview', 'Overview', '', 'on'], ['storage', 'My Storage', '71<i>%</i>'], ['large', 'Large Files', '3'], ['apps', 'Applications', '22.1<i>GB</i>'], ['dup', 'Duplicate Files', '2.9<i>GB</i>'], ['temp', 'Temporary Files', '12.4<i>GB</i>'], ['grew', 'What Grew', '+21.7<i>GB</i>'], ['bin', 'Recently Deleted', '1.3<i>GB</i>'], ['well', 'Gravity Well', '117<i>GB</i>', 'well'], ['settings', 'Settings', '']];
const kinds = [[123.3, '#e0a066'], [63, '#86aee6'], [22.1, '#b4bec9'], [36.7, '#dcc08a'], [9.7, '#c08468'], [6.2, '#ece6da'], [77.6, '#8d919c']], N = 100;
const ticks = Array.from({ length: N }, (_, i) => { let at = (i + .5) / N * 476.3; for (const [gb, c] of kinds) { if (at < gb) return `<u style="background:${c}"></u>`; at -= gb; } return '<u></u>'; }).join('');
const rows = [['Photo Studio cache', 'Untouched for 8 months', '9.1'], ['Temporary files', 'Left behind by programs', '5.8'], ['Starfall logs', 'Old logs', '3.4'], ['Holiday film (1).mp4', 'A second copy', '2.9'], ['Browser cache', 'Made again when needed', '2.2'], ['website packages', 'Untouched for 11 months', '1.6']];
const more = [['What grew', 'Compare a drive with yesterday, last week or last month.'], ['Photos that look alike', 'Five shots of the same moment, side by side. One always stays.'], ['Identical files', 'The same file twice, whatever each copy is called.'], ['Programs you don’t use', 'When you last opened each one, with its own uninstaller.'], ['Move instead of delete', 'Send large things to another drive.'], ['A keep list', 'Whatever you put on it is never suggested.'], ['Several at once', 'Hold Ctrl and click, or draw a box around them.'], ['A list and a map', 'The same drive as rows, or as a map of blocks.']];
const rules = [['delete anything by itself', 'It suggests. You choose, and you look through the list before anything goes.'], ['skip the Recycle Bin behind your back', 'What you delete can be put back. Emptying the bin always asks first, and so does deleting something it has no room for.'], ['touch Windows itself', 'Windows’ own files can’t be thrown in. Programs go through their own uninstaller.'], ['tell anyone about your files', 'What it finds stays on your PC. Once a day it asks GitHub for a newer version, and you can turn that off.']];
const fill = { SIDE: `<div class="brand">${logo}Event Horizon</div>` + side.map(([i, n, v, c]) => `<div class="${c ?? ''}">${icon(i)}${n}${v ? `<span>${v}</span>` : ''}</div>`).join(''), TICKS: ticks, LOGO: logo,
  ROWS: rows.map(([n, s, g]) => `<li><span>${n}<small>${s}</small></span><b>${g}<i>GB</i></b></li>`).join(''), MORE: more.map(([h, p]) => `<li data-glow><h3>${h}</h3><p>${p}</p></li>`).join(''), RULES: rules.map(([h, p]) => `<li data-glow="one"><h3>${h}</h3><p>${p}</p></li>`).join('') };
let body = body0.replace(/<!--(\w+)-->/g, (_, k) => fill[k]);
const defs = [...new Set([...body.matchAll(/href="#(\w+)"\/>/g)].map(m => m[1]).concat(['group', 'folder', 'games', 'video', 'apps', 'image', 'zip', 'doc', 'other']))].map(k => { if (!shapes[k]) throw Error('no icon ' + k); return `<symbol id="${k}" viewBox="0 0 24 24">${shapes[k]}</symbol>`; }).join('');
const font = readFileSync(ui + '/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2').toString('base64');
const still = existsSync(join(here, 'still.webp')) ? `#still{background:url(data:image/webp;base64,${readFileSync(join(here, 'still.webp')).toString('base64')}) center/100% 100% no-repeat}` : '';
const size = fixed ? `#site{height:${fixed}px;border-radius:10px}` : 'html,body,#site{height:100%}body{background:#000}';
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Event Horizon website design</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
${read('style.css')}${size}${still}
</style>
<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900;font-display:block}</style>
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
console.log(out, (html.length / 1024).toFixed(0) + ' KB', 'script', (js.length / 1024).toFixed(0) + ' KB');
