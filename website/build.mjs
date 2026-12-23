// Turns the design into the files of the website: node website/build.mjs
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const here = import.meta.dirname, out = join(here, 'public'), page = join(out, 'index.html');
mkdirSync(out, { recursive: true });
execFileSync(process.execPath, [join(here, '../design/website/build.mjs'), page], { stdio: 'inherit' });
let html = readFileSync(page, 'utf8');
const swap = (a, b) => { if (html.split(a).length !== 2) throw Error('expected once: ' + a); html = html.replace(a, () => b); };
const from = html.lastIndexOf('<script>'), to = html.lastIndexOf('</script>');
writeFileSync(join(out, 'film.js'), html.slice(from + 8, to).replaceAll('<\\/script', '</script'));
html = html.slice(0, from) + '<script src="/film.js"></script>' + html.slice(to + 9);
swap('<title>Event Horizon website design</title>', '<title>Event Horizon, a storage manager for Windows</title>\n<meta name="description" content="A free storage manager for Windows. Your files orbit a black hole as planets, and what you drag in goes to the Recycle Bin.">\n<meta name="theme-color" content="#000000">\n<link rel="icon" href="/icon.svg" type="image/svg+xml">');
writeFileSync(page, html);
writeFileSync(join(out, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><g transform="rotate(-14 10 10)"><circle cx="10" cy="9.7" r="4.9" fill="none" stroke="#f2b06c" stroke-width="1.6"/><path d="M.6 10.6Q10 9.1 19.4 10.6Q10 13.2 .6 10.6Z" fill="#f8d8b6"/></g></svg>\n');
copyFileSync(join(here, '_headers'), join(out, '_headers'));
