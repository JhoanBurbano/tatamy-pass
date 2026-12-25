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
import { generateKeyPair, type EventConfig, type ScanEvent } from '@tatami/core';
import { buildApp } from '../../apps/host/src/server.js';
import { USER_ROLES } from '../../apps/host/src/auth.js';
import { enrollDemoDevices, rng, seedCredentials, SEED_USERS } from '../../apps/host/src/seed-data.js';
import { loadEventConfig } from '../../apps/host/src/config.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(ROOT, '.demo');
const HOST_PORT = Number(process.env.DEMO_HOST_PORT ?? 8788);
const HELPER_PORT = Number(process.env.DEMO_HELPER_PORT ?? 8789);
const SCANNER_PORT = Number(process.env.DEMO_SCANNER_PORT ?? 5180);
const HOST_URL = `http://localhost:${HOST_PORT}`;
const DEMO_PIN = '123456';
const rand = rng(1114);

// ---------- carpeta aparte ----------
if (basename(DIR) !== '.demo') throw new Error('La demo solo escribe en .demo/.');
rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });
writeFileSync(join(DIR, 'LEEME.txt'), 'Datos inventados de `npm run demo`. Se borran en cada arranque.\n');

// ---------- evento inventado, vigente hoy ----------
const OFFSET = -300; // Colombia
const localDay = (deltaDays: number) => new Date(Date.now() + OFFSET * 60_000 + deltaDays * 86_400_000).toISOString().slice(0, 10);
const base = loadEventConfig(join(ROOT, 'apps', 'host', 'event.config.json'));
const config: EventConfig = {
  ...base,
  eventId: 'demo2026', name: 'Open Demo de Taekwondo ITF', idPrefix: 'TP-2026',
  startDate: localDay(0), endDate: localDay(2), utcOffsetMinutes: OFFSET,
  signingKeys: [], updatedAt: new Date().toISOString()
};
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

// ---------- usuarios, credenciales y puertas ----------
for (const role of USER_ROLES) ctx.users.create(SEED_USERS[role].username, SEED_USERS[role].password, role);
const seeded = seedCredentials(ctx, 2000);
const devices = enrollDemoDevices(ctx);
for (const g of [
  { name: 'Pesaje', zone: 'P', role: 'CONTROL' as const }, { name: 'Sala de jueces', zone: 'J', role: 'CONTROL' as const },
  { name: 'Palco VIP', zone: 'V', role: 'CONTROL' as const }, { name: 'Prensa', zone: 'M', role: 'CONTROL' as const },
  { name: 'Stands', zone: 'S', role: 'CONTROL' as const }
]) {
  const t = ctx.devices.createEnrollToken(g);
  devices.push(ctx.devices.enroll(t.token, DEMO_PIN)!);
}
const byName = (n: string) => devices.find((d) => d.name === n)!;

// ---------- escenarios para el scanner (fuera del tráfico simulado) ----------
const all = ctx.credentials.all();
const comps = all.filter((c) => c.roleCode === 'COMP' && c.status !== 'REVOKED');
const reserved = new Set<string>();
const take = (n: number) => { const out = comps.filter((c) => !reserved.has(c.id)).slice(0, n); out.forEach((c) => reserved.add(c.id)); return out; };
const validCreds = take(24);
const [passbackCred] = take(1);
const [revokedCred] = take(1);
const [tamperedCred] = take(1);
ctx.credentials.revoke(revokedCred.id, 'admin', 'Credencial reportada como perdida (demo)');
ctx.audit.append('admin', 'CREDENTIAL_REVOKED', { id: revokedCred.id, reason: 'Credencial reportada como perdida (demo)' });
const tamper = (token: string) => { const i = token.length - 6; return token.slice(0, i) + (token[i] === 'A' ? 'B' : 'A') + token.slice(i + 1); };
const scenarios = {
  runId: new Date().toISOString(),
  valid: validCreds.map((c) => c.token),
  passback: passbackCred.token,
  revoked: revokedCred.token,
  tampered: tamper(tamperedCred.token)
};

// ---------- tráfico de una mañana ----------
const seq = new Map<string, number>();
const ev = (deviceName: string, credentialId: string | null, at: number, decision: ScanEvent['decision'], reasonCode: ScanEvent['reasonCode'], direction: 'IN' | 'OUT' = 'IN'): ScanEvent => {
  const d = byName(deviceName);
  const n = (seq.get(d.id) ?? 0) + 1;
  seq.set(d.id, n);
  return { id: `${d.id}:${n}`, deviceId: d.id, seq: n, credentialId, zone: d.zone, direction, decision, reasonCode, at: new Date(at).toISOString(), tokenVersion: 1 };
};
const now = Date.now();
const span = 3 * 3600_000; // desde hace 3 h
const at = () => now - 90_000 - Math.floor(rand() * span); // repartido en la mañana (sin picos irreales)
/** Un instante entre `t0` y `until` (por defecto hace 1 min), para que los pases internos no se amontonen en el mismo minuto. */
const later = (t0: number, until = now - 60_000) => (t0 >= until ? until - Math.floor(rand() * 600_000) : t0 + Math.floor((until - t0) * (0.15 + rand() * 0.8)));
const events: ScanEvent[] = [];
const enterable = all.filter((c) => !reserved.has(c.id) && c.status !== 'REVOKED');
for (const c of enterable) {
  if (rand() > 0.68) continue;
  const t0 = at();
  events.push(ev(rand() < 0.55 ? 'Puerta G1' : 'Puerta G2', c.id, t0, 'ALLOW', 'OK'));
  if ((c.roleCode === 'COMP' || c.roleCode === 'COACH') && rand() < 0.6) events.push(ev('Calentamiento', c.id, later(t0), 'ALLOW', 'OK'));
  if (c.roleCode === 'COMP' && rand() < 0.25) events.push(ev('Pesaje', c.id, later(t0), 'ALLOW', 'OK'));
  if (c.roleCode === 'JUR') events.push(ev('Sala de jueces', c.id, later(t0), 'ALLOW', 'OK'));
  if (c.roleCode === 'VIP' && rand() < 0.7) events.push(ev('Palco VIP', c.id, later(t0), 'ALLOW', 'OK'));
  if (c.roleCode === 'PRESS') events.push(ev('Prensa', c.id, later(t0), 'ALLOW', 'OK'));
  if (c.roleCode === 'SPON' && rand() < 0.8) events.push(ev('Stands', c.id, later(t0, now - 15 * 60_000), 'ALLOW', 'OK'));
  if (c.roleCode === 'COMP' && rand() < 0.15) events.push(ev('Tatamis', c.id, later(t0), 'ALLOW', 'OK'));
  // rechazos humanos: zona no permitida y reingresos sin salida
  if (c.roleCode === 'GEN' && rand() < 0.04) events.push(ev('Calentamiento', c.id, later(t0), 'DENY', 'ZONE_NOT_ALLOWED'));
  if (c.roleCode === 'COMP' && rand() < 0.02) events.push(ev('Calentamiento', c.id, later(t0), 'DENY', 'ANTI_PASSBACK'));
}
// la persona del escenario anti-passback ya entró al calentamiento hace 25 min
events.push(ev('Puerta G1', passbackCred.id, now - 50 * 60_000, 'ALLOW', 'OK'));
events.push(ev('Calentamiento', passbackCred.id, now - 25 * 60_000, 'ALLOW', 'OK'));
// la revocada intentó entrar y un QR fotocopiado pasó por dos puertas (alerta)
events.push(ev('Puerta G2', revokedCred.id, now - 40 * 60_000, 'DENY', 'REVOKED'));
const copied = enterable[7];
events.push(ev('Puerta G1', copied.id, now - 18 * 60_000, 'ALLOW', 'OK'));
events.push(ev('Puerta G2', copied.id, now - 17 * 60_000, 'ALERT', 'DUPLICATE'));
events.sort((a, b) => a.at.localeCompare(b.at));
ctx.scans.appendBatch(events);
const names = Object.fromEntries(ctx.devices.all().map((d) => [d.id, d.name]));
ctx.alerts.fromScans(events, names);
// una alerta de ingreso manual con motivo, como en la operación real
const manualCred = enterable[11];
const manual = { ...ev('Puerta G1', manualCred.id, now - 9 * 60_000, 'ALLOW', 'OK_MANUAL'), manual: { reason: 'QR ilegible: credencial mojada', by: 'Laura (supervisora)' } };
ctx.scans.appendBatch([manual]);
ctx.alerts.fromScans([manual], names);

// estado de conexión: Stands lleva 12 min sin red con 7 pendientes; Prensa no reporta hace 2 min
const touchAll = () => {
  for (const d of devices) {
    if (d.name === 'Stands' || d.name === 'Prensa') continue;
    ctx.devices.touch(d.id, seq.get(d.id) ?? 0, 0);
  }
};
touchAll();
ctx.db.prepare('UPDATE devices SET last_seen_at = ?, pending_count = 7 WHERE id = ?').run(new Date(now - 12 * 60_000).toISOString(), byName('Stands').id);
ctx.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(new Date(now - 2 * 60_000).toISOString(), byName('Prensa').id);
ctx.alerts.refreshOffline(ctx.devices.all());
ctx.audit.append('demo', 'SEED_COMPLETED', { total: seeded.total, devices: devices.length, events: events.length + 1 });

// goteo en vivo para que "Puertas en vivo" se mueva mientras se graba
const pool = enterable.filter((c) => !events.some((e) => e.credentialId === c.id));
const live = setInterval(() => {
  const n = 1 + Math.floor(rand() * 3);
  const batch: ScanEvent[] = [];
  for (let i = 0; i < n && pool.length; i++) batch.push(ev(rand() < 0.5 ? 'Puerta G1' : 'Puerta G2', pool.shift()!.id, Date.now() - Math.floor(rand() * 3000), 'ALLOW', 'OK'));
  if (batch.length) ctx.scans.appendBatch(batch);
  touchAll();
}, 4000);

await app.listen({ port: HOST_PORT, host: '127.0.0.1' });

// ---------- servidor auxiliar para el scanner ----------
const helper = http.createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('content-type', 'application/json; charset=utf-8');
  if (req.url === '/demo/enroll') {
    const t = ctx.devices.createEnrollToken({ name: 'Calentamiento · Norte', zone: 'W', role: 'SUPERVISOR' });
    res.end(JSON.stringify({ hostUrl: HOST_URL, token: t.token, pin: DEMO_PIN }));
  } else if (req.url === '/demo/scenarios') {
    res.end(JSON.stringify(scenarios));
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

const sample = ctx.credentials.byId(validCreds[0].id)!;
console.log(`
Tatami Pass · modo demo (datos inventados, base en .demo/)
  Evento        ${config.name} · ${config.startDate} a ${config.endDate}
  Credenciales  ${seeded.total} · ${devices.length} puertas · ${events.length + 1} escaneos de la mañana

  Panel         ${HOST_URL}/admin            usuario admin / admin123
  Scanner       http://localhost:${SCANNER_PORT}           se enrola solo · PIN ${DEMO_PIN}
                teclas 1 válido · 2 anti-passback · 3 revocado · 4 alterado · h oculta la barra
  Credencial    ${HOST_URL}/admin#/credenciales  (p. ej. ${sample.id} · ${sample.displayName})

Ctrl+C para salir. Todo se borra y se vuelve a sembrar en el próximo npm run demo.
`);

const stop = async () => { clearInterval(live); scanner?.kill(); helper.close(); await app.close(); process.exit(0); };
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
