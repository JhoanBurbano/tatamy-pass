/**
 * Exporta las credenciales para imprenta (acrílico, PVC): un PDF por credencial
 * con anverso y reverso, sangrado y caja de corte (TrimBox), en carpetas por
 * rol y academia, más `indice.csv` para que el taller cuente y ordene.
 *
 *   npm run export:badges -w apps/host -- --out <carpeta> [--bleed 3] [--rol COMP] [--academia "…"]
 *
 * Usa la plantilla vigente del host (`data/badge-template.json`), las fotos
 * cargadas y la misma base y passphrase que el host. Excluye las anuladas.
 * Los PDF llevan datos personales (nombre, foto, documento si la plantilla lo
 * imprime): entrégalos solo al taller.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { displayCredentialId } from '@tatami/core';
import { credentialsPdf } from './printing.js';
import { createContext } from './server.js';
import { announce, cliActor, requireEventEnv } from './cli-guard.js';
import { csvCell, safeFileName } from './badge-files.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const out = arg('out');
  if (!out) {
    console.error('Uso: npm run export:badges -w apps/host -- --out <carpeta> [--bleed 3] [--rol COMP] [--academia "Nombre"]');
    process.exit(1);
  }
  requireEventEnv('export:badges');
  const bleedMm = Number(arg('bleed') ?? 3);
  const role = arg('rol'), club = arg('academia');
  const ctx = createContext();
  announce(ctx, 'export:badges');
  const template = ctx.badgeTemplate.get();
  const creds = ctx.credentials.all()
    .filter((c) => c.status !== 'REVOKED' && (!role || c.roleCode === role) && (!club || c.club === club))
    .sort((a, b) => a.roleCode.localeCompare(b.roleCode) || (a.club ?? '').localeCompare(b.club ?? '', 'es') || a.displayName.localeCompare(b.displayName, 'es'));
  if (!creds.length) { console.error('No hay credenciales que coincidan.'); process.exit(1); }

  const index = ['numero;nombre;rol;academia;foto;archivo'];
  const t0 = performance.now();
  for (const c of creds) {
    const roleName = ctx.config.roles.find((r) => r.code === c.roleCode)?.name ?? c.roleCode;
    const shown = displayCredentialId(c.id, template.credentialDisplay.prefix);
    const dir = join(out, safeFileName(roleName), safeFileName(c.club || 'Sin academia'));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = `${safeFileName(`${shown} - ${c.displayName}`)}.pdf`;
    writeFileSync(join(dir, file), await credentialsPdf(ctx, [c], { bleedMm }), { mode: 0o600 });
    const hasPhoto = !!ctx.photos.read(c.photoUrl);
    index.push([shown, c.displayName, roleName, c.club ?? '', hasPhoto ? 'sí' : 'no', join(safeFileName(roleName), safeFileName(c.club || 'Sin academia'), file)].map(csvCell).join(';'));
  }
  writeFileSync(join(out, 'indice.csv'), '\uFEFF' + index.join('\n') + '\n', { mode: 0o600 });
  ctx.audit.append(cliActor(), 'BADGES_EXPORTED', { count: creds.length, bleedMm, role: role ?? null, club: club ?? null });
  const { widthMm: w, heightMm: h } = template.size;
  console.log(`${creds.length} PDF en ${out} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  console.log(`Tamaño final ${w} × ${h} mm · página ${w + 2 * bleedMm} × ${h + 2 * bleedMm} mm (sangrado ${bleedMm} mm por lado) · 2 páginas: anverso y reverso.`);
}

await main();
