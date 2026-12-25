/**
 * Arma la demo pública para Vercel (`npm run demo:vercel`, ver docs/DEMO.md §Demo en línea)
 * en `.demo-vercel/`, dos carpetas listas para `vercel deploy`:
 *
 *  - `host/`: el host empaquetado con esbuild como una función de Node
 *    (`api/index.mjs`, entrada `scripts/demo/vercel-entry.mts`) más las migraciones, el panel
 *    compilado y las fuentes de la credencial. `better-sqlite3` queda fuera del paquete:
 *    Vercel lo instala para Linux al desplegar.
 *  - `scanner/`: la PWA compilada en modo demo (`VITE_DEMO=1`) apuntando al host de
 *    `DEMO_HOST_URL` (obligatoria para armar el scanner).
 *
 * Solo copia código y datos inventados: nunca `data/`, `backups/`, `USB/`, `keys/` ni `.env`.
 */
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, '.demo-vercel');
const only = process.argv[2]; // 'host' | 'scanner' | undefined (los dos)
const run = (cmd: string, env: Record<string, string> = {}) => execSync(cmd, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
const json = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
const NOINDEX = { source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] };

if (!only || only === 'host') {
  const dir = join(OUT, 'host');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'static'), { recursive: true });
  run('npm run build -w packages/core && npm run build -w apps/print && npm run build -w apps/host-admin');
  await build({
    entryPoints: [join(ROOT, 'scripts', 'demo', 'vercel-entry.mts')],
    outfile: join(dir, 'api', 'index.mjs'),
    bundle: true, platform: 'node', format: 'esm', target: 'node22',
    external: ['better-sqlite3', 'sharp'],
    // dependencias CommonJS dentro de un paquete ESM
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: 'warning'
  });
  // las rutas se resuelven desde api/: ../migrations, ../public/admin y ../fonts
  cpSync(join(ROOT, 'apps', 'host', 'migrations'), join(dir, 'migrations'), { recursive: true });
  cpSync(join(ROOT, 'apps', 'host', 'public', 'admin'), join(dir, 'public', 'admin'), { recursive: true });
  cpSync(join(ROOT, 'apps', 'print', 'fonts'), join(dir, 'fonts'), { recursive: true });
  writeFileSync(join(dir, 'static', 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  const sqlite = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'better-sqlite3', 'package.json'), 'utf8')).version as string;
  json(join(dir, 'package.json'), { name: 'tatami-pass-demo', private: true, type: 'module', engines: { node: '22.x' }, dependencies: { 'better-sqlite3': sqlite } });
  json(join(dir, 'vercel.json'), {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    framework: null, buildCommand: '', outputDirectory: 'static',
    functions: { 'api/index.mjs': { includeFiles: '{migrations,public,fonts}/**', maxDuration: 60, memory: 1024 } },
    rewrites: [{ source: '/(.*)', destination: '/api/index' }],
    headers: [NOINDEX]
  });
  console.log(`[demo:vercel] host listo en ${dir}`);
}

if (!only || only === 'scanner') {
  const hostUrl = process.env.DEMO_HOST_URL;
  if (!hostUrl) throw new Error('Falta DEMO_HOST_URL (la URL pública del host de demo) para armar el scanner.');
  const dir = join(OUT, 'scanner');
  rmSync(dir, { recursive: true, force: true });
  run('npm run build -w packages/core && cd apps/scanner && npx vite build --mode demo --outDir ../../.demo-vercel/scanner/static --emptyOutDir', { VITE_DEMO: '1', VITE_DEMO_HELPER: hostUrl.replace(/\/$/, '') });
  json(join(dir, 'vercel.json'), {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    framework: null, buildCommand: '', installCommand: '', outputDirectory: 'static',
    rewrites: [{ source: '/((?!.*\\.).*)', destination: '/index.html' }],
    headers: [NOINDEX, { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] }]
  });
  console.log(`[demo:vercel] scanner listo en ${dir} (host ${hostUrl})`);
}
