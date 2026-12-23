// Bundles the interface into dist\, which the program carries inside itself.
import { context, build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
const font = name => `node_modules/@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`;

if (!watch) await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('src/index.html', 'dist/index.html');
await cp(font('geist'), 'dist/geist.woff2');
await cp(font('geist-mono'), 'dist/geist-mono.woff2');
await cp('node_modules/@fontsource-variable/geist/LICENSE', 'dist/fonts-license.txt');

const options = { entryPoints: { app: 'src/main.ts', style: 'src/style.css' }, bundle: true, outdir: 'dist', target: 'chrome140', format: 'esm', minify: !watch, external: ['*.woff2'], logLevel: 'info', legalComments: 'none' };
if (watch) await (await context({ ...options, sourcemap: 'inline' })).watch(); else await build(options);
