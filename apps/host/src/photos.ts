/**
 * Fotos de credencial guardadas en el host (carga desde archivo, sin nube):
 * `<carpeta de la base>/photos/<32 hex>.jpg`, servidas en `GET /photos/<nombre>`
 * para que el scanner las cachee. El nombre es aleatorio (128 bits) y no se
 * puede adivinar: mismo modelo que las URLs públicas de Vercel Blob que usa la
 * nube. `photoUrl` guarda la ruta relativa `/photos/<nombre>`; el scanner la
 * resuelve contra la dirección del host y la impresión lee el archivo.
 *
 * Las fotos no viajan en las copias `VACUUM INTO` ni en la réplica del respaldo:
 * copia la carpeta `photos/` a mano (docs/80 §2.4). La purga las borra.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const PHOTO_PREFIX = '/photos/';
const NAME_RE = /^[a-f0-9]{32}\.(jpg|png)$/;

/** Carpeta de fotos junto a la base (base en memoria, p. ej. en tests: carpeta temporal propia). */
export function photosDir(dbPath: string): string {
  return dbPath === ':memory:' ? join(tmpdir(), `tatami-photos-${process.pid}-${randomBytes(4).toString('hex')}`) : join(dirname(dbPath), 'photos');
}

/** Nombre de archivo de una `photoUrl` local, o `undefined` si no es una foto del host. */
export function localPhotoName(url: string | undefined): string | undefined {
  if (!url?.startsWith(PHOTO_PREFIX)) return undefined;
  const name = url.slice(PHOTO_PREFIX.length);
  return NAME_RE.test(name) ? name : undefined;
}

export class PhotoStore {
  constructor(readonly dir: string) {}

  /** Guarda los bytes (JPEG o PNG). Si `replace` es una foto local existente, la sobrescribe y conserva la URL. */
  save(bytes: Uint8Array, replace?: string): string {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const ext = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : 'jpg';
    const current = localPhotoName(replace);
    const name = current && current.endsWith(`.${ext}`) ? current : `${randomBytes(16).toString('hex')}.${ext}`;
    writeFileSync(join(this.dir, name), bytes, { mode: 0o600 });
    if (current && current !== name) rmSync(join(this.dir, current), { force: true });
    return PHOTO_PREFIX + name;
  }

  /** Bytes de una foto local; `undefined` si la URL no es local o el archivo no está. */
  read(url: string | undefined): Uint8Array | undefined {
    const name = localPhotoName(url);
    if (!name) return undefined;
    const path = join(this.dir, name);
    return existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined;
  }

  /** Borra todas las fotos (purga de datos personales). Devuelve cuántas borró. */
  purgeAll(): number {
    if (!existsSync(this.dir)) return 0;
    let n = 0;
    for (const f of readdirSync(this.dir)) {
      if (NAME_RE.test(f)) { rmSync(join(this.dir, f), { force: true }); n++; }
    }
    return n;
  }

  /** Nombre válido y existente para servir; `undefined` en cualquier otro caso. */
  servable(name: string): { path: string; type: string } | undefined {
    if (!NAME_RE.test(name)) return undefined;
    const path = join(this.dir, name);
    return existsSync(path) ? { path, type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' } : undefined;
  }
}
