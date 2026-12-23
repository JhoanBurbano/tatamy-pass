/**
 * Carga la nómina del evento desde archivos al host (sin pasar por la nube):
 *
 *   npm run import:roster -w apps/host -- --llaves <Excel.xlsx> --fotos <carpeta> [--dry-run] [--anular-sobrantes] [--reemitir-zonas]
 *
 * El Excel puede ser el de llaves (con columna Documento) o el de la academia
 * (sin ella: el documento sale del nombre de la foto o, si no hay foto, de la
 * persona ya cargada con el mismo nombre y academia). Quien estaba cargado desde
 * archivo y ya no está en el Excel sale en el reporte; con `--anular-sobrantes`
 * se anulan sus credenciales (se pueden re-emitir desde el panel). Si a alguien
 * le cambian las zonas (p. ej. un juez que ahora también compite), el reporte lo
 * dice; con `--reemitir-zonas` se re-emite con las zonas nuevas. Ojo: re-emitir
 * anula la versión anterior, así que no lo uses con credenciales ya impresas.
 *
 * - `--llaves`: Excel con una hoja de competidores (encabezados Apellidos, Nombres,
 *   Academia, Documento, Fecha de nacimiento y, si hay, Cat. …); se toma la que más filas tenga.
 * - `--fotos`: carpeta con `Competidores/<academia>/<Apellidos Nombres> - <doc>.jpg`,
 *   `Coach y jueces/<academia>/<Coach|Juez> - <Nombre> - <doc>.jpg` y `SIN_FOTO.txt`.
 *
 * Idempotente: la persona se busca por documento (HMAC) y se actualiza; solo se
 * emite la credencial de un rol que la persona aún no tenga. Las fotos se
 * normalizan (rotación EXIF, recorte a la proporción del recuadro de la foto de la plantilla, 1020 px de alto) con `sharp` si está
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
import { cleanDocument, documentLookupFromPhotos, photoPixels, mergeRoster, parseCompetitorSheet, parseMissingPhotoList, parsePhotoFileName, unionZones, type DocumentLookup, type RosterIssue, type StaffEntry } from './roster.js';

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
  const revokeLeftovers = process.argv.includes('--anular-sobrantes');
  const reissueZones = process.argv.includes('--reemitir-zonas');
  if (!llaves || !fotos) {
    console.error('Uso: npm run import:roster -w apps/host -- --llaves <Excel de inscritos o llaves .xlsx> --fotos <carpeta de fotos> [--dry-run] [--anular-sobrantes] [--reemitir-zonas]');
    process.exit(1);
  }
  requireEventEnv('import:roster');
  const ctx = createContext();
  announce(ctx, 'import:roster');

  // 1. Excel → filas de la hoja Competidores.
  // Lector por streaming: solo celdas (el lector completo falla con algunos dibujos de Excel).
  const { default: ExcelJS } = await import('exceljs');
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(llaves, { worksheets: 'emit', sharedStrings: 'cache', styles: 'ignore', hyperlinks: 'ignore', entries: 'ignore' });
  // El lector por streaming no siempre conoce el nombre de la hoja: se elige la que tiene
  // encabezados de competidores (Apellidos, Documento…) y más personas.
  // Si la hoja no trae "Documento" (Excel de la academia), se toma del nombre de la foto.
  // Sin foto: la persona ya cargada con el mismo nombre y academia.
  const fromPhotos = documentLookupFromPhotos(files(join(fotos, 'Competidores')).flatMap((f) => {
    const p = parsePhotoFileName(f.split('/').pop()!);
    return p && !p.role ? [{ name: p.name, document: p.document, club: f.split('/').slice(-2, -1)[0] ?? '' }] : [];
  }));
  const loaded = ctx.persons.all().filter((p) => p.source === 'import' && p.documentNumber);
  const fromBase = documentLookupFromPhotos(loaded.map((p) => ({ name: `${p.firstName} ${p.lastName}`, document: p.documentNumber!, club: p.club ?? '' })));
  const documentFor: DocumentLookup = (f, l, c) => fromPhotos(f, l, c) ?? fromBase(f, l, c);
  let parsed: ReturnType<typeof parseCompetitorSheet> | undefined;
  for await (const ws of reader) {
    const current: unknown[][] = [];
    for await (const row of ws) current.push((row.values as unknown[]).slice(1));
    const candidate = parseCompetitorSheet(current, documentFor);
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

  const reportPath = join(dirname(ctx.photos.dir), 'import-report.txt');

  // 3. Fotos normalizadas (asíncrono, antes de la transacción).
  const sharp = await loadSharp();
  if (!sharp) console.warn('Aviso: sharp no está instalado; las fotos se guardan sin recortar ni corregir la rotación.');
  const photoBytes = new Map<string, Uint8Array>();
  const px = photoPixels(ctx.badgeTemplate.get());
  for (const p of people) {
    if (!p.photo) continue;
    try {
      const raw = readFileSync(join(fotos, p.photo));
      const out = sharp ? await sharp(raw).rotate().resize(px.width, px.height, { fit: 'cover', position: 'attention' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer() : raw;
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
  const issued: string[] = [], revoked: string[] = [];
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
      // Otra fila ya tiene este nombre + nacimiento + academia (p. ej. un registro viejo con el
      // documento mal digitado): se conserva la fecha anterior para no chocar y se avisa.
      const owner = existing && ctx.persons.dedupeOwner(person);
      if (existing && owner && owner !== existing.id) {
        person.birthDate = existing.birthDate;
        issues.push({ where: p.club, message: `${p.firstName} ${p.lastName}: hay otro registro con el mismo nombre y fecha de nacimiento (documento distinto). Revisa el reporte de sobrantes.` });
      }
      const row = existing ? (updated++, ctx.persons.updateById(person)) : ctx.persons.upsert(person);
      const zones = unionZones(p.roles, ctx.config);
      const creds = ctx.credentials.byPerson(row.id).filter((c) => c.status !== 'REVOKED');
      for (const role of p.roles) {
        const have = creds.find((c) => c.roleCode === role);
        if (!have) { issued.push(ctx.credentials.issue({ person: row, roleCode: role, zones }).id); continue; }
        if (have.zones.join() !== zones.join() && reissueZones) {
          const next = ctx.credentials.reissue(have.id, cliActor(), 'Zonas nuevas por cambio de roles', zones);
          ctx.audit.append(cliActor(), 'CREDENTIAL_REISSUED', { credentialId: have.id, fromVersion: have.version, toVersion: next.version, reason: 'Zonas nuevas por cambio de roles' });
          stale.push({ where: have.id, message: `${have.displayName}: re-emitida con zonas ${zones.join(',')} (v${next.version}).` });
        } else if (have.zones.join() !== zones.join()) stale.push({ where: have.id, message: `${have.displayName}: sus zonas cambiaron (${have.zones.join(',')} → ${zones.join(',')}); re-emítela antes de imprimir.` });
      }
    }
    // Sobrantes: cargados desde archivo antes, con credencial activa, y ya no están en el Excel.
    const inRoster = new Set(people.map((p) => p.document));
    for (const old of ctx.persons.all()) {
      if (old.source !== 'import' || inRoster.has(cleanDocument(old.documentNumber))) continue;
      for (const c of ctx.credentials.byPerson(old.id).filter((x) => x.status !== 'REVOKED')) {
        if (!revokeLeftovers) { issues.push({ where: c.id, message: `${c.displayName} (${c.roleCode}, ${old.club ?? ''}) ya no está en el Excel; su credencial sigue activa. Corre con --anular-sobrantes para anularla.` }); continue; }
        const reason = 'Ya no está en la nómina del Excel (o su documento se corrigió).';
        ctx.credentials.revoke(c.id, cliActor(), reason);
        ctx.audit.append(cliActor(), 'CREDENTIAL_REVOKED', { credentialId: c.id, reason });
        revoked.push(c.id);
        issues.push({ where: c.id, message: `${c.displayName} (${c.roleCode}): anulada, ya no está en el Excel.` });
      }
    }
    ctx.audit.append(cliActor(), 'ROSTER_IMPORTED', { people: people.length, issued, revoked, updated, source: 'archivo' });
  })();
  issues.push(...stale);
  writeFileSync(reportPath, report(issues, issued), { mode: 0o600 });
  console.log(`Credenciales emitidas: ${issued.length} · anuladas: ${revoked.length} · personas actualizadas: ${updated} · observaciones: ${issues.length}`);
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
