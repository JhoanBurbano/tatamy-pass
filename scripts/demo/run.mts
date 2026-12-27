/**
 * Modo demo (`npm run demo`, ver docs/DEMO.md; `.mts` para poder usar await de nivel superior): levanta Tatami Pass con datos
 * inventados para grabar y mostrar el producto, sin tocar ninguna base real.
 *
 *  - Base aparte en `.demo/` (se borra y se vuelve a sembrar en cada arranque).
 *  - Evento inventado "Open Demo de Taekwondo ITF", vigente hoy, 2.000 credenciales
 *    ficticias, 9 puertas y el tráfico de una mañana (más un goteo en vivo).
 *  - Host en http://localhost:8788 (panel en /admin), scanner en http://localhost:5180
 *    y un servidor auxiliar en :8789 que entrega al scanner su enrolamiento y los QR
 *    de los cuatro estados (válido, anti-passback, revocado, alterado).
 *
 * Nunca usa `data/`, `backups/`, `USB/` ni la clave de firma real: genera una clave
 * de demo en memoria. Variables: DEMO_HOST_PORT, DEMO_HELPER_PORT, DEMO_SCANNER_PORT,
 * DEMO_NO_SCANNER=1 (solo host).
 */
import { spawn, execSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPair } from '@tatami/core';
import { buildApp } from '../../apps/host/src/server.js';
import { loadEventConfig } from '../../apps/host/src/config.js';
import { demoConfig, seedDemoWorld, DEMO_PIN } from './world.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(ROOT, '.demo');
const HOST_PORT = Number(process.env.DEMO_HOST_PORT ?? 8788);
const HELPER_PORT = Number(process.env.DEMO_HELPER_PORT ?? 8789);
const SCANNER_PORT = Number(process.env.DEMO_SCANNER_PORT ?? 5180);
const HOST_URL = `http://localhost:${HOST_PORT}`;

// ---------- carpeta aparte ----------
if (basename(DIR) !== '.demo') throw new Error('La demo solo escribe en .demo/.');
rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });
writeFileSync(join(DIR, 'LEEME.txt'), 'Datos inventados de `npm run demo`. Se borran en cada arranque.\n');

// ---------- evento inventado, vigente hoy ----------
const config = demoConfig(loadEventConfig(join(ROOT, 'apps', 'host', 'event.config.json')));
const key = generateKeyPair('demo');

if (!existsSync(join(ROOT, 'apps', 'host', 'public', 'admin', 'index.html'))) {
  console.log('[demo] compilando el panel del host (una sola vez)…');
  execSync('npm run build -w apps/host-admin', { cwd: ROOT, stdio: 'inherit' });
}

const app = await buildApp({
  dbPath: join(DIR, 'tatami.db'), config, signingKey: key, configPath: join(DIR, 'event.config.json'),
  backupsDir: join(DIR, 'backups'), backupsDir2: null, logger: false,
  cloud: { intervalMinutes: 0 }, piiPassphrase: 'demo-solo-datos-inventados', demo: true
});
const ctx = app.ctx;

const world = seedDemoWorld(ctx);

await app.listen({ port: HOST_PORT, host: '127.0.0.1' });

// ---------- servidor auxiliar para el scanner ----------
const helper = http.createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('content-type', 'application/json; charset=utf-8');
  if (req.url === '/demo/enroll') {
    res.end(JSON.stringify({ hostUrl: HOST_URL, ...world.enrollScanner() }));
  } else if (req.url === '/demo/scenarios') {
    res.end(JSON.stringify(world.scenarios));
  } else { res.statusCode = 404; res.end(JSON.stringify({ error: 'Ruta de demo desconocida.' })); }
});
helper.listen(HELPER_PORT, '127.0.0.1');

let scanner: ChildProcess | undefined;
if (process.env.DEMO_NO_SCANNER !== '1') {
  scanner = spawn('npx', ['vite', '--mode', 'demo', '--port', String(SCANNER_PORT), '--strictPort'], {
    cwd: join(ROOT, 'apps', 'scanner'), stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, VITE_DEMO: '1', VITE_DEMO_HELPER: `http://localhost:${HELPER_PORT}` }
  });
}

const sample = world.sample;
console.log(`
Tatami Pass · modo demo (datos inventados, base en .demo/)
  Evento        ${config.name} · ${config.startDate} a ${config.endDate}
  Credenciales  ${world.total} · ${world.devices} puertas · ${world.events} escaneos de la mañana

  Panel         ${HOST_URL}/admin            usuario admin / admin123
  Scanner       http://localhost:${SCANNER_PORT}           se enrola solo · PIN ${DEMO_PIN}
                teclas 1 válido · 2 anti-passback · 3 revocado · 4 alterado · h oculta la barra
  Credencial    ${HOST_URL}/admin#/credenciales  (p. ej. ${sample.id} · ${sample.displayName})

Ctrl+C para salir. Todo se borra y se vuelve a sembrar en el próximo npm run demo.
`);

const stop = async () => { world.stop(); scanner?.kill(); helper.close(); await app.close(); process.exit(0); };
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
