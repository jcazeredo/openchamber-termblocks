// Builds the parts OpenChamber loads. The outputs are committed, because
// OpenChamber never compiles an extension.
//   panel/index.html  one document, script inlined (sandboxed frames may lose
//                     the Access cookie on a second request)
//   service/main.js   Node ESM; service/ptyrelay.py and service/shell/ ship as they are

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = (p) => join(root, p);
for (const d of ['panel', 'service']) mkdirSync(out(d), { recursive: true });

const nodeBanner = { js: "import { createRequire as __ocCreateRequire } from 'node:module'; const require = __ocCreateRequire(import.meta.url);" };
const version = JSON.parse(readFileSync(out('package.json'), 'utf8')).version;
const define = { __OC_VERSION__: JSON.stringify(version) };

await Promise.all([
  build({
    entryPoints: [out('src/panel/main.ts')],
    outfile: out('panel/main.js'),
    define, bundle: true, format: 'iife', platform: 'browser', target: ['es2022'], legalComments: 'none', logLevel: 'warning',
  }),
  build({
    entryPoints: [out('src/service/main.ts')],
    outfile: out('service/main.js'),
    define, bundle: true, format: 'esm', platform: 'node', target: ['node20'], banner: nodeBanner, legalComments: 'none', logLevel: 'warning',
  }),
]);

// xterm.js' own stylesheet is committed inside the page too (no request for it, ever); the version is the one pinned in package.json.
const xtermCss = readFileSync(out('node_modules/@xterm/xterm/css/xterm.css'), 'utf8');
if (/<\/style/i.test(xtermCss)) throw new Error('Cannot inline the xterm stylesheet safely');
const html = readFileSync(out('src/panel/index.html'), 'utf8').replace('/* XTERM_CSS */', () => xtermCss);
const script = readFileSync(out('panel/main.js'), 'utf8');
if (!html.includes('.xterm {') || !html.includes('<!-- SCRIPT_BUNDLE -->') || /<\/script/i.test(script)) throw new Error('Cannot inline the panel script safely');
writeFileSync(out('panel/index.html'), html.replace('<!-- SCRIPT_BUNDLE -->', () => `<script>\n${script}\n</script>`));
console.log(`built panel/ and service/ (v${version})`);
