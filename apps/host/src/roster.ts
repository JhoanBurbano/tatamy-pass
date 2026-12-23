/**
 * Carga de la nómina del evento desde archivos (sin nube): lógica pura que
 * convierte la hoja "Competidores" del Excel de llaves, los nombres de archivo
 * de las fotos (`<Apellidos Nombres> - <documento>.jpg`, `<Rol> - <Nombre> -
 * <documento>.jpg`) y la lista `SIN_FOTO.txt` en personas con sus roles.
 *
 * Una persona se identifica por su número de documento: el coach o juez que
 * además compite queda como una sola persona con varios roles (una credencial
 * por rol, todas con la unión de zonas). La IO está en `import-roster.ts`.
 */
import { normalizeBirthDate, normalizeName, resolveZones, type BadgeTemplate, type EventConfig } from '@tatami/core';

export type RosterRole = 'COMP' | 'COACH' | 'JUR';

export interface RosterPerson {
  document: string;
  firstName: string;
  lastName: string;
  club: string;
  /** `YYYY-MM-DD`; `undefined` si la fuente no la trae (coach o juez que no compite). */
  birthDate?: string;
  roles: RosterRole[];
  /** Códigos de categoría (FI-08, CI-13…) solo informativos. */
  categories: string[];
  /** Ruta relativa a la carpeta de fotos; `undefined` si no hay foto. */
  photo?: string;
}

export interface RosterIssue {
  where: string;
  message: string;
}

/** Solo dígitos y letras: quita puntos, espacios y guiones del documento. */
/**
 * Píxeles a los que se recorta la foto al cargarla: la proporción del recuadro de
 * la foto en la plantilla vigente (el del arte si existe) y 1020 px de alto
 * (≈ 600 ppp en el recuadro del arte). Así una foto ya recortada a esa proporción
 * no pierde nada ni al cargarla ni al imprimirla.
 */
export function photoPixels(template: BadgeTemplate): { width: number; height: number } {
  const box = template.artwork?.photo ?? { w: template.front.photo.widthMm, h: template.front.photo.heightMm };
  const height = 1020;
  return { width: Math.round((height * box.w) / box.h), height };
}

export function cleanDocument(v: unknown): string {
  return String(v ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && v && 'text' in v) return String((v as { text: unknown }).text ?? '').trim();
  if (typeof v === 'object' && v && 'result' in v) return cell((v as { result: unknown }).result);
  return String(v).trim();
}

/** Fecha de Excel (Date, número de serie o texto) → `YYYY-MM-DD`. */
export function excelDate(v: unknown): string | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 0) return new Date(Math.round((v - 25569) * 86_400_000)).toISOString().slice(0, 10);
  const s = cell(v);
  return s ? normalizeBirthDate(s) ?? undefined : undefined;
}

/** Clave de nombre que no depende del orden ni de tildes: "Pérez Ana" y "Ana Perez" coinciden. */
export function nameKey(s: string): string {
  return normalizeName(s).split(' ').filter(Boolean).sort().join(' ');
}

/** Busca el documento de una persona por nombre (y academia, si hay homónimos). */
export type DocumentLookup = (firstName: string, lastName: string, club: string) => string | undefined;

/**
 * Índice nombre → documento a partir de las fotos de competidores
 * (`<Academia>/<Apellidos Nombres> - <documento>.jpg`). Para hojas sin columna
 * "Documento" (p. ej. el Excel de la academia). Si dos personas comparten nombre,
 * desempata por academia; si aun así hay duda, no devuelve nada.
 */
export function documentLookupFromPhotos(photos: Array<{ name: string; document: string; club: string }>): DocumentLookup {
  const byName = new Map<string, Array<{ document: string; club: string }>>();
  for (const p of photos) { const k = nameKey(p.name); byName.set(k, [...(byName.get(k) ?? []), p]); }
  return (firstName, lastName, club) => {
    const hits = [...new Map((byName.get(nameKey(`${firstName} ${lastName}`)) ?? []).map((h) => [h.document, h])).values()];
    if (hits.length === 1) return hits[0].document;
    const same = hits.filter((h) => normalizeName(h.club) === normalizeName(club));
    return same.length === 1 ? same[0].document : undefined;
  };
}

/**
 * Hoja de competidores: busca la fila de encabezados (la que tiene "Apellidos" y
 * "Documento" o "Nombres") y lee cada fila. Si la hoja no trae columna
 * "Documento", lo toma de `documentFor` (las fotos). Categorías: columnas que
 * empiezan por "Cat." o la columna "Categorías oficiales SportData" (una por línea).
 */
export function parseCompetitorSheet(rows: unknown[][], documentFor?: DocumentLookup): { people: RosterPerson[]; issues: RosterIssue[] } {
  const issues: RosterIssue[] = [];
  const has = (r: unknown[], name: string) => r.some((c) => cell(c) === name);
  const headerIdx = rows.findIndex((r) => has(r, 'Apellidos') && (has(r, 'Documento') || (!!documentFor && has(r, 'Nombres'))));
  if (headerIdx < 0) return { people: [], issues: [{ where: 'Competidores', message: 'No encontré la fila de encabezados (Apellidos, Nombres, Documento…).' }] };
  const header = rows[headerIdx].map(cell);
  const col = (name: string) => header.indexOf(name);
  const [cLast, cFirst, cClub, cDoc, cBirth] = [col('Apellidos'), col('Nombres'), col('Academia'), col('Documento'), col('Fecha de nacimiento')];
  const catCols = header.map((h, i) => (h.startsWith('Cat.') ? i : -1)).filter((i) => i >= 0);
  const cSportData = header.findIndex((h) => h.startsWith('Categorías oficiales'));
  const people: RosterPerson[] = [];
  rows.slice(headerIdx + 1).forEach((r, i) => {
    const line = `Competidores fila ${headerIdx + i + 2}`;
    const firstName = cell(r[cFirst]), lastName = cell(r[cLast]), club = cell(r[cClub]);
    const document = cDoc >= 0 ? cleanDocument(r[cDoc]) : cleanDocument(firstName || lastName ? documentFor?.(firstName, lastName, club) : '');
    if (!document && !firstName && !lastName) return;
    if (!document) { issues.push({ where: line, message: cDoc >= 0 ? `${firstName} ${lastName}: sin documento, no se carga.` : `${firstName} ${lastName}: no encontré su foto con documento (o hay dos con el mismo nombre); no se carga.` }); return; }
    const birthDate = excelDate(r[cBirth]);
    if (!birthDate) issues.push({ where: line, message: `${firstName} ${lastName}: sin fecha de nacimiento válida.` });
    people.push({
      document, firstName, lastName, club, birthDate, roles: ['COMP'],
      categories: [
        ...catCols.map((c) => cell(r[c])),
        ...(cSportData >= 0 ? cell(r[cSportData]).split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0] ?? '') : [])
      ].filter(Boolean)
    });
  });
  return { people, issues };
}

/** `"Apellidos Nombres - 1061234567.jpg"` o `"Coach - Nombre - 1061234567.jpg"`. */
export function parsePhotoFileName(file: string): { role?: 'COACH' | 'JUR'; name: string; document: string } | undefined {
  const m = /^(.*) - ([0-9A-Za-z.\s]+)\.(jpe?g|png)$/i.exec(file);
  if (!m) return undefined;
  const document = cleanDocument(m[2]);
  if (!document) return undefined;
  const rm = /^(Coach|Juez) - (.+)$/i.exec(m[1]);
  if (rm) return { role: rm[1].toLowerCase() === 'coach' ? 'COACH' : 'JUR', name: rm[2].trim(), document };
  return { name: m[1].trim(), document };
}

/** Líneas `Rol<TAB>Academia<TAB>Nombre<TAB>Documento<TAB>…` de SIN_FOTO.txt (Coach y Juez). */
export function parseMissingPhotoList(text: string): Array<{ role: 'COACH' | 'JUR'; club: string; name: string; document: string }> {
  const out: Array<{ role: 'COACH' | 'JUR'; club: string; name: string; document: string }> = [];
  for (const line of text.split(/\r?\n/)) {
    const [role, club, name, doc] = line.split('\t').map((s) => s?.trim() ?? '');
    if (!/^(Coach|Juez)$/i.test(role) || !name || !cleanDocument(doc)) continue;
    out.push({ role: role.toLowerCase() === 'coach' ? 'COACH' : 'JUR', club, name, document: cleanDocument(doc) });
  }
  return out;
}

/** Separa "Nombre Apellido Apellido" en nombre(s) y apellido(s): 1–2 palabras → última es apellido; 3+ → las dos últimas. */
export function splitStaffName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length <= 1) return { firstName: parts[0] ?? '', lastName: '' };
  const lastCount = parts.length >= 4 ? 2 : 1;
  return { firstName: parts.slice(0, parts.length - lastCount).join(' '), lastName: parts.slice(parts.length - lastCount).join(' ') };
}

export interface StaffEntry { role: 'COACH' | 'JUR'; club: string; name: string; document: string; photo?: string }

/**
 * Une competidores, coaches y jueces por documento. Foto: la del competidor si
 * existe; si no, la primera de coach/juez. Devuelve personas ordenadas por
 * academia y apellidos (así los números de credencial quedan agrupados).
 */
export function mergeRoster(competitors: RosterPerson[], staff: StaffEntry[], competitorPhotos: Map<string, string>): { people: RosterPerson[]; issues: RosterIssue[] } {
  const issues: RosterIssue[] = [];
  const byDoc = new Map<string, RosterPerson>();
  for (const c of competitors) {
    const prev = byDoc.get(c.document);
    if (prev) { issues.push({ where: 'Competidores', message: `Documento ${c.document} repetido (${prev.firstName} ${prev.lastName} y ${c.firstName} ${c.lastName}); se deja el primero.` }); continue; }
    byDoc.set(c.document, { ...c, photo: competitorPhotos.get(c.document) });
  }
  const competitorsByName = new Map(competitors.map((c) => [nameKey(`${c.firstName} ${c.lastName}`), c]));
  for (const s of staff) {
    const p = byDoc.get(s.document);
    if (p) {
      if (!p.roles.includes(s.role)) p.roles.push(s.role);
      if (!p.photo && s.photo) p.photo = s.photo;
      continue;
    }
    // Mismo nombre que un competidor pero otro documento: casi siempre un error de digitación. No se une solo.
    const twin = competitorsByName.get(nameKey(s.name));
    if (twin) issues.push({ where: s.club, message: `${s.name} (${s.role}) tiene el documento ${s.document} y el competidor ${twin.firstName} ${twin.lastName} el ${twin.document}: ¿es la misma persona? Corrige el documento en la fuente y vuelve a cargar.` });
    const { firstName, lastName } = splitStaffName(s.name);
    byDoc.set(s.document, { document: s.document, firstName, lastName, club: s.club, roles: [s.role], categories: [], photo: s.photo });
  }
  const order: Record<RosterRole, number> = { COMP: 0, COACH: 1, JUR: 2 };
  const people = [...byDoc.values()].map((p) => ({ ...p, roles: [...p.roles].sort((a, b) => order[a] - order[b]) }));
  people.sort((a, b) => a.club.localeCompare(b.club, 'es') || a.lastName.localeCompare(b.lastName, 'es') || a.firstName.localeCompare(b.firstName, 'es'));
  for (const p of people) if (!p.photo) issues.push({ where: p.club, message: `${p.firstName} ${p.lastName} (${p.roles.join(' + ')}): sin foto.` });
  return { people, issues };
}

/** Zonas de todas las credenciales de una persona: la unión de las zonas de sus roles (orden de la config). */
export function unionZones(roles: string[], config: EventConfig): string[] {
  const set = new Set(roles.flatMap((code) => resolveZones(config.roles.find((r) => r.code === code)?.zones ?? [], config)));
  return config.zones.map((z) => z.code).filter((z) => set.has(z));
}
