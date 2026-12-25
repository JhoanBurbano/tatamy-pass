/**
 * Demo pública en Vercel (ver docs/DEMO.md §Demo en línea): el mismo host de
 * `npm run demo`, empaquetado como una función de Node por `scripts/demo/build-vercel.mts`.
 *
 *  - Base SQLite en `/tmp` de la instancia, sembrada con el evento inventado al arrancar
 *    y otra vez cada 30 minutos: nada de lo que haga un visitante dura.
 *  - Clave de firma de DEMO derivada de una frase pública (no es secreta ni sirve para
 *    nada real: kid `demo`, evento `demo2026`); así todas las instancias firman igual y
 *    el scanner valida los QR de cualquiera de ellas.
 *  - `/demo/enroll` y `/demo/scenarios` reemplazan al servidor auxiliar local.
 *  - Bloquea lo que no tiene sentido en una demo abierta: restaurar, promover, purgar,
 *    nube (evita que el host llame a URLs de terceros), subir imágenes, volver a la
 *    plantilla del evento real y tocar usuarios.
 *
 * Nunca usa `data/`, `backups/`, `USB/`, la clave real ni bases reales.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { publicKeyFromPrivate, type EventConfig, type KeyPair } from '@tatami/core';
import { buildApp } from '../../apps/host/src/server.js';
import baseConfig from '../../apps/host/event.config.json' with { type: 'json' };
import { demoConfig, seedDemoWorld } from './world.mjs';

const RESET_MS = 30 * 60_000;
const DEMO_SEED_PHRASE = 'tatami-pass · demo pública · solo datos inventados';

function demoKey(): KeyPair {
  const privateKeyHex = createHash('sha256').update(DEMO_SEED_PHRASE).digest('hex');
  return { kid: 'demo', privateKeyHex, publicKeyHex: publicKeyFromPrivate(privateKeyHex) };
}

/** Rutas de escritura que la demo pública no deja usar (método + patrón). */
const BLOCKED: Array<[string, RegExp]> = [
  ['POST', /^\/backup\/restore/], ['POST', /^\/system\/(promote|purge)/],
  ['POST', /^\/sync\/cloud\//], ['PUT', /^\/sync\/cloud\//],
  ['POST', /^\/print\/template\/(assets|reset)/], ['DELETE', /^\/print\/template\/assets/],
  ['POST', /^\/users/], ['PUT', /^\/photos/], ['POST', /^\/photos/]
];

type DemoApp = Awaited<ReturnType<typeof buildApp>>;

async function boot(n: number): Promise<{ app: DemoApp; startedAt: number }> {
  const dir = `/tmp/tatami-demo-${n}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const app = await buildApp({
    dbPath: join(dir, 'tatami.db'), config: demoConfig(baseConfig as unknown as EventConfig), signingKey: demoKey(),
    configPath: join(dir, 'event.config.json'), backupsDir: join(dir, 'backups'), backupsDir2: null, logger: false,
    cloud: { intervalMinutes: 0 }, piiPassphrase: 'demo-solo-datos-inventados', demo: true
  });
  const world = seedDemoWorld(app.ctx);
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (BLOCKED.some(([m, re]) => m === req.method && re.test(path))) {
      return reply.code(403).send({ error: 'En la demo pública esta acción está desactivada. Pruébala con npm run demo en tu equipo.' });
    }
  });
  app.addHook('onSend', async (_req, reply) => { reply.header('x-robots-tag', 'noindex, nofollow'); });
  /** Enrolamiento del scanner de demo; la URL del host sale de la petición (detrás del proxy de Vercel). */
  app.get('/demo/enroll', async (req) => {
    const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
    const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol);
    return { hostUrl: `${proto}://${host}`, ...world.enrollScanner() };
  });
  /** QR de los cuatro estados que el scanner de demo dispara con las teclas 1–4. */
  app.get('/demo/scenarios', async () => world.scenarios);
  app.get('/robots.txt', async (_req, reply) => reply.type('text/plain').send('User-agent: *\nDisallow: /\n'));
  await app.ready();
  return { app, startedAt: Date.now() };
}

let generation = 0;
let current = boot(generation);

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const pending = current;
  const live = await pending;
  if (Date.now() - live.startedAt > RESET_MS && current === pending) {
    // una sola petición dispara el reinicio; las que llegan mientras tanto esperan la base nueva
    const dir = `/tmp/tatami-demo-${generation}`;
    current = boot(++generation);
    setTimeout(() => void live.app.close().finally(() => rmSync(dir, { recursive: true, force: true })), 60_000).unref();
  }
  const next = await current;
  next.app.server.emit('request', req, res);
}
