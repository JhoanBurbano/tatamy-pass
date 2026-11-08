/**
 * Carga la nómina del evento desde archivos al host (sin pasar por la nube):
 *
 *   npm run import:roster -w apps/host -- --llaves <Llaves.xlsx> --fotos <carpeta> [--dry-run]
 *
 * - `--llaves`: Excel con una hoja de competidores (encabezados Apellidos, Nombres,
 *   Academia, Documento, Fecha de nacimiento y, si hay, Cat. …); se toma la que más filas tenga.
 * - `--fotos`: carpeta con `Competidores/<academia>/<Apellidos Nombres> - <doc>.jpg`,
 *   `Coach y jueces/<academia>/<Coach|Juez> - <Nombre> - <doc>.jpg` y `SIN_FOTO.txt`.
 *
 * Idempotente: la persona se busca por documento (HMAC) y se actualiza; solo se
 * emite la credencial de un rol que la persona aún no tenga. Las fotos se
 * normalizan (rotación EXIF, recorte 5:7, 600 × 840) con `sharp` si está
 * instalado. El reporte con lo que no cuadró queda junto a la base
 * (`import-report.txt`, contiene datos personales: no lo compartas).
 * Usa la misma base y passphrase que el host (`TP_DB_PATH`, `TP_KEY_PASSPHRASE`).
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import type { Person } from '@tatami/core';
import { createContext } from './server.js';
import { announce, cliActor, requireEventEnv } from './cli-guard.js';
import { mergeRoster, parseCompetitorSheet, parseMissingPhotoList, parsePhotoFileName, unionZones, type RosterIssue, type StaffEntry } from './roster.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

type Sharp = (input: Buffer) => { rotate(): Sharp1; };
interface Sharp1 { resize(w: number, h: number, o: { fit: 'cover'; position: string }): { jpeg(o: { quality: number; mozjpeg?: boolean }): { toBuffer(): Promise<Buffer> } } }

async function loadSharp(): Promise<Sharp | null> {
  try { const m = await import('sharp'); return (m.default ?? m) as unknown as Sharp; } catch { return null; }
}

async function main() {
  const llaves = arg('llaves'), fotos = arg('fotos');
  const dryRun = process.argv.includes('--dry-run');
  if (!llaves || !fotos) {
    console.error('Uso: npm run import:roster -w apps/host -- --llaves <Llaves.xlsx> --fotos <carpeta de fotos> [--dry-run]');
    process.exit(1);
  }
  requireEventEnv('import:roster');

  // 1. Excel → filas de la hoja Competidores.
  // Lector por streaming: solo celdas (el lector completo falla con algunos dibujos de Excel).
  const { default: ExcelJS } = await import('exceljs');
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(llaves, { worksheets: 'emit', sharedStrings: 'cache', styles: 'ignore', hyperlinks: 'ignore', entries: 'ignore' });
  // El lector por streaming no siempre conoce el nombre de la hoja: se elige la que tiene
  // encabezados de competidores (Apellidos, Documento…) y más personas.
  let parsed: ReturnType<typeof parseCompetitorSheet> | undefined;
  for await (const ws of reader) {
    const current: unknown[][] = [];
    for await (const row of ws) current.push((row.values as unknown[]).slice(1));
    const candidate = parseCompetitorSheet(current);
    if (candidate.people.length > (parsed?.people.length ?? 0)) parsed = candidate;
  }
  if (!parsed) { console.error('No encontré una hoja con competidores (encabezados Apellidos, Nombres, Documento).'); process.exit(1); }
  const issues: RosterIssue[] = [...parsed.issues];

  // 2. Fotos de competidores (por documento) y coaches/jueces (por nombre de archivo).
  const competitorPhotos = new Map<string, string>();
  for (const f of files(join(fotos, 'Competidores'))) {
    const p = parsePhotoFileName(f.split('/').pop()!);
    if (!p) { issues.push({ where: relative(fotos, f), message: 'Nombre de archivo sin documento; se ignora.' }); continue; }
    if (!competitorPhotos.has(p.document)) competitorPhotos.set(p.document, relative(fotos, f));
  }
  const staff: StaffEntry[] = [];
  for (const f of files(join(fotos, 'Coach y jueces'))) {
    const p = parsePhotoFileName(f.split('/').pop()!);
    if (!p?.role) { issues.push({ where: relative(fotos, f), message: 'No dice si es Coach o Juez; se ignora.' }); continue; }
    staff.push({ role: p.role, club: f.split('/').slice(-2, -1)[0] ?? '', name: p.name, document: p.document, photo: relative(fotos, f) });
  }
  const missingTxt = join(fotos, 'SIN_FOTO.txt');
  if (existsSync(missingTxt)) staff.push(...parseMissingPhotoList(readFileSync(missingTxt, 'utf8')));

  const merged = mergeRoster(parsed.people, staff, competitorPhotos);
  issues.push(...merged.issues);
  const people = merged.people;
  const byRole = (r: string) => people.filter((p) => p.roles.includes(r as never)).length;
  console.log(`Leídas ${people.length} personas: ${byRole('COMP')} competidores, ${byRole('COACH')} coaches, ${byRole('JUR')} jueces · ${people.filter((p) => p.roles.length > 1).length} con más de un rol · ${people.filter((p) => !p.photo).length} sin foto.`);

  const ctx = createContext();
  announce(ctx, 'import:roster');
  const reportPath = join(dirname(ctx.photos.dir), 'import-report.txt');

  // 3. Fotos normalizadas (asíncrono, antes de la transacción).
  const sharp = await loadSharp();
  if (!sharp) console.warn('Aviso: sharp no está instalado; las fotos se guardan sin recortar ni corregir la rotación.');
  const photoBytes = new Map<string, Uint8Array>();
  for (const p of people) {
    if (!p.photo) continue;
    try {
      const raw = readFileSync(join(fotos, p.photo));
      const out = sharp ? await sharp(raw).rotate().resize(600, 840, { fit: 'cover', position: 'attention' }).jpeg({ quality: 86, mozjpeg: true }).toBuffer() : raw;
      photoBytes.set(p.document, new Uint8Array(out));
    } catch {
      issues.push({ where: p.photo, message: `${p.firstName} ${p.lastName}: la foto no se pudo leer.` });
    }
  }

  if (dryRun) {
    writeFileSync(reportPath, report(issues, []), { mode: 0o600 });
    console.log(`Simulación: nada cambió. ${issues.length} observaciones en ${reportPath}`);
    return;
  }

  // 4. Personas y credenciales.
  const issued: string[] = [];
  let updated = 0;
  const stale: RosterIssue[] = [];
  ctx.db.transaction(() => {
    for (const p of people) {
      const existing = ctx.persons.byDocument(p.document)[0];
      const bytes = photoBytes.get(p.document);
      const photoUrl = bytes ? ctx.photos.save(bytes, existing?.photoUrl) : existing?.photoUrl;
      const person: Person = {
        ...(existing ?? {}),
        id: existing?.id ?? randomUUID(), firstName: p.firstName, lastName: p.lastName,
        // Coach o juez que no compite: la fuente no trae fecha; marcador como en acompañantes (docs/80 §9).
        birthDate: p.birthDate ?? existing?.birthDate ?? '1900-01-01',
        documentNumber: p.document, club: p.club, photoUrl, source: existing?.source === 'online' ? 'online' : 'import'
      };
      const row = existing ? (updated++, ctx.persons.updateById(person)) : ctx.persons.upsert(person);
      const zones = unionZones(p.roles, ctx.config);
      const creds = ctx.credentials.byPerson(row.id).filter((c) => c.status !== 'REVOKED');
      for (const role of p.roles) {
        const have = creds.find((c) => c.roleCode === role);
        if (!have) { issued.push(ctx.credentials.issue({ person: row, roleCode: role, zones }).id); continue; }
        if (have.zones.join() !== zones.join()) stale.push({ where: have.id, message: `${have.displayName}: sus zonas cambiaron (${have.zones.join(',')} → ${zones.join(',')}); re-emítela antes de imprimir.` });
      }
    }
    ctx.audit.append(cliActor(), 'ROSTER_IMPORTED', { people: people.length, issued, updated, source: 'archivo' });
  })();
  issues.push(...stale);
  writeFileSync(reportPath, report(issues, issued), { mode: 0o600 });
  console.log(`Credenciales emitidas: ${issued.length} · personas actualizadas: ${updated} · observaciones: ${issues.length}`);
  console.log(`Reporte: ${reportPath} (tiene datos personales: no lo compartas)`);
}

function report(issues: RosterIssue[], issued: string[]): string {
  return [
    `Carga de nómina · ${new Date().toISOString()}`,
    `Credenciales emitidas en esta corrida: ${issued.length}`,
    '',
    `Observaciones (${issues.length}):`,
    ...issues.map((i) => `- [${i.where}] ${i.message}`),
    ''
  ].join('\n');
}

await main();
