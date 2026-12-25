/**
 * Mundo de la demo: siembra un host recién creado con el evento inventado
 * (usuarios, 2.000 credenciales ficticias, 9 puertas, el tráfico de una mañana,
 * alertas y estados de conexión) y prepara los cuatro escenarios del scanner.
 * Lo usan `npm run demo` (scripts/demo/run.mts) y la demo pública en Vercel
 * (scripts/demo/vercel-entry.mts). Nunca toca `data/`, `backups/`, `USB/` ni la
 * clave real: quien lo llama crea el host con una base y una clave de demo.
 */
import { defaultBadgeTemplate, type BadgeTemplate, type EventConfig, type ScanEvent } from '@tatami/core';
import type { AppContext } from '../../apps/host/src/server.js';
import { USER_ROLES } from '../../apps/host/src/auth.js';
import { enrollDemoDevices, rng, seedCredentials, SEED_USERS } from '../../apps/host/src/seed-data.js';

export const DEMO_PIN = '123456';
export const DEMO_EVENT_NAME = 'Open Demo de Taekwondo ITF';
const OFFSET = -300; // Colombia

/** Config del evento inventado, vigente hoy (de hoy a pasado mañana, hora de Colombia). */
export function demoConfig(base: EventConfig): EventConfig {
  const localDay = (deltaDays: number) => new Date(Date.now() + OFFSET * 60_000 + deltaDays * 86_400_000).toISOString().slice(0, 10);
  return {
    ...base,
    eventId: 'demo2026', name: DEMO_EVENT_NAME, idPrefix: 'TP-2026',
    startDate: localDay(0), endDate: localDay(2), utcOffsetMinutes: OFFSET,
    signingKeys: [], updatedAt: new Date().toISOString()
  };
}

/**
 * Plantilla de credencial de la demo: el diseño del piloto con marca neutra, sin el nombre,
 * la ciudad ni los logos del evento real, y un aviso de que la credencial no sirve en ninguna puerta.
 */
export function demoBadgeTemplate(): BadgeTemplate {
  const t = defaultBadgeTemplate();
  t.id = 'open-demo';
  t.name = 'Open Demo';
  t.header = { ...t.header, badgeNumber: '', title: 'OPEN DEMO', subtitle: 'TAEKWON-DO ITF · DATOS DE EJEMPLO', city: 'SIN VALIDEZ', showSkyline: false };
  t.front.footer.logos = [];
  t.back.footer.logos = [];
  t.back.sponsors.logos = [];
  t.back.infoBox.items = [{ icon: 'warning', text: 'Credencial de demostración: no sirve para entrar a ningún evento.' }, ...t.back.infoBox.items.slice(1)];
  for (const k of ['logo-itf', 'logo-federacion', 'logo-alcaldia', 'logo-secretaria', 'sponsor-1', 'sponsor-2', 'sponsor-3', 'sponsor-4']) delete t.assets[k];
  return t;
}

export interface DemoScenarios { runId: string; valid: string[]; passback: string; revoked: string; tampered: string }

export interface DemoWorld {
  scenarios: DemoScenarios;
  total: number;
  devices: number;
  events: number;
  sample: { id: string; displayName: string };
  /** Token de enrolamiento nuevo para un scanner de demo (zona Calentamiento, rol supervisor). */
  enrollScanner(): { token: string; pin: string };
  /** Detiene el goteo en vivo. */
  stop(): void;
}

export function seedDemoWorld(ctx: AppContext, opts: { credentials?: number } = {}): DemoWorld {
  const rand = rng(1114);
  // ---------- usuarios, credenciales y puertas ----------
  for (const role of USER_ROLES) ctx.users.create(SEED_USERS[role].username, SEED_USERS[role].password, role);
  const templateErrors = ctx.badgeTemplate.save(demoBadgeTemplate());
  if (templateErrors.length) throw new Error(`Plantilla de demo inválida: ${templateErrors[0].path} ${templateErrors[0].message}`);
  const seeded = seedCredentials(ctx, opts.credentials ?? 2000);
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

  live.unref?.();
  const sample = ctx.credentials.byId(validCreds[0].id)!;
  return {
    scenarios, total: seeded.total, devices: devices.length, events: events.length + 1,
    sample: { id: sample.id, displayName: sample.displayName },
    enrollScanner: () => ({ token: ctx.devices.createEnrollToken({ name: 'Calentamiento · Norte', zone: 'W', role: 'SUPERVISOR' }).token, pin: DEMO_PIN }),
    stop: () => clearInterval(live)
  };
}
