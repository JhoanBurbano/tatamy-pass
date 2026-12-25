/**
 * Arma lo que `apps/print` necesita para dibujar credenciales del host: la
 * credencial con token, los datos de la persona filtrados por la privacidad de
 * la plantilla (`filterPersonForBadge`) y la foto local si existe. Lo usan las
 * rutas de impresión y la exportación para imprenta (`export-badges.ts`).
 */
import { filterPersonForBadge, type BadgeTemplate } from '@tatami/core';
import type { CredentialRow } from './repos.js';
import type { AppContext } from './server.js';

export function printableCredentials(ctx: AppContext, creds: CredentialRow[], template: BadgeTemplate = ctx.badgeTemplate.get()) {
  return creds.map((c) => ({ ...c, person: filterPersonForBadge(template, ctx.persons.byId(c.personId), c.roleCode), photo: ctx.photos.read(c.photoUrl) }));
}

/** PDF de credenciales con la plantilla vigente del host. */
export async function credentialsPdf(ctx: AppContext, creds: CredentialRow[], opts: { layout?: 'two-pages' | 'duplex'; bleedMm?: number } = {}): Promise<Uint8Array> {
  const { buildCredentialsPdf } = await import('@tatami/print/dist/pdf.js');
  const template = ctx.badgeTemplate.get();
  return buildCredentialsPdf(printableCredentials(ctx, creds, template), ctx.config, { template, layout: opts.layout, bleedMm: opts.bleedMm });
}
