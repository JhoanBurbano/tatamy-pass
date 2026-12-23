/**
 * Fotos de credencial cargadas desde archivo (`src/photos.ts`). Sin sesión a
 * propósito: el scanner las descarga con `fetch` simple para su caché offline
 * (`apps/scanner/src/lib/photo-cache.ts`) y el nombre es aleatorio de 128 bits,
 * igual que las URLs públicas de Vercel Blob de la nube. Nada lista la carpeta.
 */
import { readFileSync } from 'node:fs';
import type { RouteModule } from './shared.js';

export const registerPhotoRoutes: RouteModule = (app, ctx) => {
  /** Foto de una credencial por su nombre aleatorio (sin sesión; 404 si no existe o el nombre no es válido). */
  app.get<{ Params: { name: string } }>('/photos/:name', async (req, reply) => {
    const file = ctx.photos.servable(req.params.name);
    if (!file) return reply.code(404).send({ error: 'No encontramos esa foto.' });
    return reply.type(file.type).header('cache-control', 'private, max-age=86400').header('x-robots-tag', 'noindex').header('x-content-type-options', 'nosniff').send(readFileSync(file.path));
  });
};
