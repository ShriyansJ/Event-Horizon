// Turns the design into the files of the website: node website/build.mjs [another folder for them]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
const here = import.meta.dirname, design = join(here, '../design/website'), out = process.argv[2] ?? join(here, 'public'), page = join(out, 'index.html');
mkdirSync(out, { recursive: true });
// what an earlier build left behind, under names that change with what is in them
for (const f of readdirSync(out)) if (/^(film|geist)\b.*\.(js|woff2)$|^(shots|stills|files)$/.test(f)) rmSync(join(out, f), { recursive: true, force: true });
execFileSync(process.execPath, [join(design, 'build.mjs'), page, 'publish'], { stdio: 'inherit' });
let html = readFileSync(page, 'utf8');
const once = (s, a, b) => { const n = s.split(a).length - 1; if (n !== 1) throw Error(`expected once, found ${n} times: ${String(a).slice(0, 80)}`); return s.replace(a, () => b); }, swap = (a, b) => { html = once(html, a, b); };
const mark = data => createHash('sha256').update(data).digest('hex').slice(0, 8);

/* A name with a mark of what is in it, so that a new page never meets an old file. Browsers still ask each time whether a file is new:
   while a new version spreads over Cloudflare, a file can be missing for a moment, and a rule in _headers that keeps files for good would keep that 404 for good as well. */

/** A folder of pictures. The mark is in the name of the folder, so a script may put the rest of an address together by itself. */
function pictures(name, extra = {}) {
  const files = readdirSync(join(design, name)).filter(f => /\.(webp|png|jpg|avif)$/.test(f)).map(f => [f, readFileSync(join(design, name, f))]).concat(Object.entries(extra));
  if (!files.length) throw Error('no pictures in ' + name);
  const to = `files/${name}/${mark(Buffer.concat(files.flatMap(([f, d]) => [Buffer.from(f), d])))}`;
  mkdirSync(join(out, to), { recursive: true });
  for (const [f, d] of files) writeFileSync(join(out, to, f), d);
  return [`website/${name}/`, `/${to}/`, new Set(files.map(f => f[0]))];
}
const folders = [pictures('shots'), pictures('stills', { 'hole.webp': readFileSync(join(design, 'still.webp')) })];
/** Points every address at the published pictures, and makes sure that each picture is there. */
function published(s, what) {
  s = s.replaceAll('website/still.webp', 'website/stills/hole.webp');
  for (const [a, b, files] of folders) {
    for (const [, f] of s.matchAll(new RegExp(a + '([\\w-]+\\.\\w+)', 'g'))) if (!files.has(f)) throw Error(`${what} needs ${a}${f}, which isn’t there`);
    s = s.replaceAll(a, b);
  }
  if (/website\/(shots|stills)/.test(s)) throw Error('an address in ' + what + ' still points at the design');
  return s;
}

const font = html.match(/url\(data:font\/woff2;base64,([\w+/=]+)\)/);
if (!font) throw Error('the page has no typeface in it');
const geist = Buffer.from(font[1], 'base64'), face = `/files/geist.${mark(geist)}.woff2`;
writeFileSync(join(out, face), geist);
swap(font[0], `url(${face})`);

const from = html.lastIndexOf('<script>'), to = html.lastIndexOf('</script>');
if (from < 0 || to < from) throw Error('the page has no script in it');
// getting the graphics card ready takes a while, so the words are on the screen before that begins
const script = `requestAnimationFrame(()=>setTimeout(()=>{${published(html.slice(from + 8, to).replaceAll('<\\/script', '</script'), 'the script')}}));\n`, film = `/files/film.${mark(script)}.js`;
writeFileSync(join(out, film), script);
html = published(html.slice(0, from) + html.slice(to + 9), 'the page');

// What a chat or a social site shows for a link. The address of the picture has to be a full one, and a new picture needs a new ?v= because they keep the old one.
const at = 'https://event-horizon.shriyans.workers.dev/', about = 'A free storage manager for Windows. Your files orbit a black hole as planets, and what you drag in goes to the Recycle Bin.';
const card = Object.entries({ 'og:type': 'website', 'og:site_name': 'Event Horizon', 'og:url': at, 'og:title': 'Event Horizon, a storage manager for Windows', 'og:description': about, 'og:image': at + 'preview.jpg?v=1', 'og:image:type': 'image/jpeg', 'og:image:width': 1200, 'og:image:height': 630, 'og:image:alt': 'A glowing black hole beside the words: A black hole for your hard drive', 'twitter:card': 'summary_large_image' })
  .map(([k, v]) => `<meta ${k.startsWith('og:') ? 'property' : 'name'}="${k}" content="${v}">`).join('\n');
// Facts for machines. This is data and not a script, so the security policy has nothing against it. The version is the one the page itself names
const version = html.match(/Version (\d+\.\d+\.\d+)/)?.[1], repo = 'https://github.com/ShriyansJ/Event-Horizon';
if (!version) throw Error('the page doesn’t say which version it offers');
const facts = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Event Horizon', description: about, url: at, image: at + 'preview.jpg', applicationCategory: 'UtilitiesApplication', operatingSystem: 'Windows 10, Windows 11 (64-bit)', softwareVersion: version, isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, license: repo + '/blob/main/LICENSE', downloadUrl: repo + '/releases/latest/download/Event-Horizon-Setup.exe', sameAs: repo };
const icons = '<link rel="icon" href="/icon.png" type="image/png" sizes="96x96">\n<link rel="icon" href="/icon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">';
const type = `<link rel="preload" href="${face}" as="font" type="font/woff2" crossorigin>`;
// Until the typeface is there the words stand in one the computer has, stretched to the same size, so that nothing jumps
const spare = [['100 399', ['Segoe UI Light', 'Roboto Light', 'HelveticaNeue-Light', 'Arial'], 106.3], ['400 900', ['Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial'], 102.6]]
  .map(([weight, names, size]) => `@font-face{font-family:Spare;src:${names.map(n => `local("${n}")`)};font-weight:${weight};size-adjust:${size}%;ascent-override:${(10100 / size).toFixed(1)}%;descent-override:${(3000 / size).toFixed(1)}%;line-gap-override:0%}`).join('');
swap('<title>Event Horizon website design</title>', `<title>Event Horizon, a storage manager for Windows</title>\n${type}\n<script src="${film}" defer></script>\n<meta name="description" content="${about}">\n<meta name="theme-color" content="#000000">\n<link rel="canonical" href="${at}">\n${icons}\n${card}\n<script type="application/ld+json">${JSON.stringify(facts)}</script>`);
swap('--sans: Geist,', '--sans: Geist, Spare,');
swap('<style>@font-face{', `<style>${spare}@font-face{`);
writeFileSync(page, html);

// for an address that doesn't exist
let lost = published(readFileSync(join(here, '404.html'), 'utf8'), '404.html');
lost = once(once(lost, '<!--head-->', type + '\n' + icons), '/*type*/', `${spare}@font-face{font-family:Geist;src:url(${face}) format("woff2");font-weight:100 900;font-display:swap}`);
writeFileSync(join(out, '404.html'), lost);
writeFileSync(join(out, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><g transform="rotate(-14 10 10)"><circle cx="10" cy="9.7" r="4.9" fill="none" stroke="#f2b06c" stroke-width="1.6"/><path d="M.6 10.6Q10 9.1 19.4 10.6Q10 13.2 .6 10.6Z" fill="#f8d8b6"/></g></svg>\n');
for (const f of ['_headers', 'preview.jpg', 'robots.txt', 'sitemap.xml', 'icon.png', 'apple-touch-icon.png']) copyFileSync(join(here, f), join(out, f));

const kb = n => (n / 1024).toFixed(1).padStart(7) + ' KB', small = d => kb(brotliCompressSync(d).length);
for (const [n, d] of [['index.html', html], [film.slice(1), script], [face.slice(1), geist], ['404.html', lost]]) console.log(n.padEnd(24), kb(Buffer.byteLength(d)), n.endsWith('woff2') ? '' : small(d) + ' sent');
for (const [, to] of folders) { const list = readdirSync(join(out, to)); console.log(to.slice(1, -1).padEnd(24), kb(list.reduce((n, f) => n + statSync(join(out, to, f)).size, 0)), list.length + ' pictures'); }
