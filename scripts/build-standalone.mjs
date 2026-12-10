#!/usr/bin/env node
// Builds the 100% engine-free standalone web bundle of CrownForge into standalone-dist/.
// Works with ZERO @forgeax/engine runtime — needs only Node.js >= 22 (and esbuild via local node_modules or npx).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const OUT_DIR = path.resolve(ROOT, 'standalone-dist');
const UI_DIR = path.resolve(ROOT, 'assets/ui');
const ENTRY = path.resolve(ROOT, 'standalone/entry.ts');

async function resolveEsbuild() {
  const req = createRequire(import.meta.url);
  try {
    return req('esbuild');
  } catch {}
  const pnpmDir = path.join(ROOT, 'node_modules', '.pnpm');
  if (fs.existsSync(pnpmDir)) {
    const match = fs.readdirSync(pnpmDir).find((d) => d.startsWith('esbuild@'));
    if (match) {
      const candidate = path.join(pnpmDir, match, 'node_modules', 'esbuild', 'lib', 'main.js');
      if (fs.existsSync(candidate)) return req(candidate);
    }
  }
  return null;
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

async function main() {
  const t0 = Date.now();
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const outJs = path.join(OUT_DIR, 'app.js');
  const esbuild = await resolveEsbuild();
  if (esbuild) {
    await esbuild.build({
      entryPoints: [ENTRY],
      outfile: outJs,
      bundle: true,
      format: 'esm',
      target: ['es2022'],
      minify: true,
      sourcemap: false,
      logLevel: 'info',
    });
  } else {
    execFileSync(
      'npx',
      ['--yes', 'esbuild', ENTRY, '--bundle', '--format=esm', '--target=es2022', '--minify', `--outfile=${outJs}`],
      { stdio: 'inherit' },
    );
  }

  // Copy CSS & images
  const cssPath = path.join(UI_DIR, 'guide.ui.css');
  const outCss = path.join(OUT_DIR, 'guide.ui.css');
  fs.copyFileSync(cssPath, outCss);
  copyDir(path.join(UI_DIR, 'images'), path.join(OUT_DIR, 'images'));

  // Build index.html embedding guide.ui.html cleanly inside <template> with cache-busting build version!
  const jsBuf = fs.readFileSync(outJs);
  const cssBuf = fs.readFileSync(outCss);
  const uiHtml = fs.readFileSync(path.join(UI_DIR, 'guide.ui.html'), 'utf8');
  const buildVer = crypto
    .createHash('sha1')
    .update(jsBuf)
    .update(cssBuf)
    .update(uiHtml)
    .digest('hex')
    .slice(0, 10);

  const indexHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>CrownForge · 冠铸</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #170805;
      color: #f9e8c3;
    }
  </style>
</head>
<body>
  <template id="cf-ui-template">
${uiHtml}
  </template>
  <script>window.__CF_BUILD_VER__ = "${buildVer}";</script>
  <script type="module" src="./app.js?v=${buildVer}"></script>
</body>
</html>
`;
  const outHtml = path.join(OUT_DIR, 'index.html');
  fs.writeFileSync(outHtml, indexHtml, 'utf8');

  // Report exact initial payload sizes
  const htmlBuf = fs.readFileSync(outHtml);
  const gz = (b) => (zlib.gzipSync(b, { level: 6 }).length / 1024).toFixed(1);
  const kb = (b) => (b.length / 1024).toFixed(1);
  console.log(`\nCrownForge Standalone build complete in ${Date.now() - t0} ms -> ${OUT_DIR}`);
  console.log(`  app.js       ${kb(jsBuf)} KB  (gzip ${gz(jsBuf)} KB)`);
  console.log(`  guide.ui.css ${kb(cssBuf)} KB  (gzip ${gz(cssBuf)} KB)`);
  console.log(`  index.html   ${kb(htmlBuf)} KB  (gzip ${gz(htmlBuf)} KB)`);
  const bootGzKB = (
    zlib.gzipSync(jsBuf, { level: 6 }).length +
    zlib.gzipSync(cssBuf, { level: 6 }).length +
    zlib.gzipSync(htmlBuf, { level: 6 }).length
  ) / 1024;
  console.log(`  Core Boot (JS+CSS+HTML): ${bootGzKB.toFixed(1)} KB gzipped (~${(bootGzKB / 1024).toFixed(2)} MB)\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
