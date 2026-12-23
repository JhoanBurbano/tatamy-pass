/** Carga de nómina desde archivos (roster.ts), fotos locales (photos.ts, GET /photos/:name) e impresión con foto y sangrado. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { createDefaultConfig, defaultBadgeTemplate, generateKeyPair, verifyToken } from '@tatami/core';
import { buildApp } from '../src/server.js';
import { localPhotoName } from '../src/photos.js';
import { printableCredentials, credentialsPdf } from '../src/printing.js';
import { cleanDocument, documentLookupFromPhotos, photoPixels, excelDate, mergeRoster, parseCompetitorSheet, parseMissingPhotoList, parsePhotoFileName, splitStaffName, unionZones } from '../src/roster.js';
import { purgePii } from '../src/purge.js';
import { requireEventEnv } from '../src/cli-guard.js';

// PNG 1×1 válido
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('roster: lectura de la nómina', () => {
  const header = ['#', 'Apellidos', 'Nombres', 'Academia', 'Tipo doc.', 'Documento', 'Género', 'Fecha de nacimiento', 'Cat. Figura individual', 'Cat. Combate'];

  it('lee la hoja de competidores con la fila de encabezados donde esté, limpia documentos y fechas', () => {
    const rows: unknown[][] = [
      ['Llaves'], [],
      header,
      [1, 'Pérez Gómez', 'Ana', 'Academia A', 'TI', '1.061.234.567', 'F', new Date('2014-05-08T00:00:00Z'), 'FI-14', 'CI-22'],
      [2, 'Ruiz', 'Leo', 'Academia B', 'CC', ' 900 1 ', 'M', '21/05/2015', 'FI-08', null],
      [3, 'Sin', 'Documento', 'Academia B', 'CC', '', 'M', '2015-01-01', null, null],
      [4, 'Sin', 'Fecha', 'Academia B', 'CC', '777', 'M', null, null, null]
    ];
    const { people, issues } = parseCompetitorSheet(rows);
    expect(people.map((p) => [p.document, p.birthDate, p.categories])).toEqual([
      ['1061234567', '2014-05-08', ['FI-14', 'CI-22']],
      ['9001', '2015-05-21', ['FI-08']],
      ['777', undefined, []]
    ]);
    expect(issues.map((i) => i.message)).toEqual(['Documento Sin: sin documento, no se carga.', 'Fecha Sin: sin fecha de nacimiento válida.']);
    expect(parseCompetitorSheet([['otra cosa']]).issues[0].message).toMatch(/encabezados/);
  });

  it('lee el Excel sin columna Documento tomando el documento de la foto, y las categorías de SportData', () => {
    const lookup = documentLookupFromPhotos([
      { name: 'Pérez Gómez Ana María', document: '1061000001', club: 'Academia Uno' },
      { name: 'Ruiz Juan', document: '1061000002', club: 'Academia Uno' },
      { name: 'Ruiz Juan', document: '1061000003', club: 'Academia Dos' }
    ]);
    const rows = [
      ['Foto', 'Apellidos', 'Nombres', 'Academia', 'Género', 'Fecha de nacimiento', 'Categorías oficiales SportData'],
      [null, 'Perez Gomez', 'Ana Maria', 'Academia Uno', 'F', 41881, '1116 Formas 12-14 F 6-5 Gup\n2247 Combate 12-14 F'],
      [null, 'Ruiz', 'Juan', 'Academia Dos', 'M', 41767, ''],
      [null, 'Sin Foto', 'Nadie', 'Academia Uno', 'M', 41767, '']
    ];
    const { people, issues } = parseCompetitorSheet(rows, lookup);
    expect(people.map((p) => [p.document, p.categories])).toEqual([['1061000001', ['1116', '2247']], ['1061000003', []]]);
    expect(issues.map((i) => i.message)).toEqual(['Nadie Sin Foto: no encontré su foto con documento (o hay dos con el mismo nombre); no se carga.']);
    // sin lookup, una hoja sin "Documento" no se reconoce como nómina
    expect(parseCompetitorSheet(rows).people).toEqual([]);
  });

  it('recorta la foto a la proporción del recuadro de la plantilla (el del arte si existe)', () => {
    const t = defaultBadgeTemplate();
    expect(photoPixels(t)).toEqual({ width: 729, height: 1020 });
    const art = { ...t, artwork: { photo: { x: 4.3, y: 43.9, w: 34.886, h: 43.184, radiusMm: 1.7 } } } as unknown as typeof t;
    expect(photoPixels(art)).toEqual({ width: 824, height: 1020 });
  });

  it('entiende los nombres de archivo de fotos y la lista SIN_FOTO.txt', () => {
    expect(parsePhotoFileName('Castillo Valentina - 1006015628.jpg')).toEqual({ name: 'Castillo Valentina', document: '1006015628' });
    expect(parsePhotoFileName('Coach - Jhoan Burbano - 1061818144.JPG')).toEqual({ role: 'COACH', name: 'Jhoan Burbano', document: '1061818144' });
    expect(parsePhotoFileName('Juez - Ana Ruiz - 123.png')?.role).toBe('JUR');
    expect(parsePhotoFileName('foto.jpg')).toBeUndefined();
    expect(parseMissingPhotoList('Título\n\nCoach\tAcademia X\tFelipe Diaz\t94453827\tSin foto\nJuez\tAcademia X\tAna\t1.2\t\nOtra cosa\tx\ty\t1'))
      .toEqual([{ role: 'COACH', club: 'Academia X', name: 'Felipe Diaz', document: '94453827' }, { role: 'JUR', club: 'Academia X', name: 'Ana', document: '12' }]);
    expect(cleanDocument('1.061 234-567')).toBe('1061234567');
    expect(excelDate(45000)).toBe('2023-03-15');
    expect(splitStaffName('Jhoan Burbano')).toEqual({ firstName: 'Jhoan', lastName: 'Burbano' });
    expect(splitStaffName('Amara Bravo Villaquiran')).toEqual({ firstName: 'Amara Bravo', lastName: 'Villaquiran' });
    expect(splitStaffName('José Antonio Martínez Pérez')).toEqual({ firstName: 'José Antonio', lastName: 'Martínez Pérez' });
  });

  it('une por documento: el coach o juez que compite es una sola persona con varios roles', () => {
    const comp = parseCompetitorSheet([header,
      [1, 'Lozano', 'Mariana', 'Internacional', 'CC', '100', 'F', '2007-01-01', 'FI-40', null],
      [2, 'Villate', 'Ivanna', 'Internacional', 'TI', '200', 'F', '2010-01-01', null, null]
    ]).people;
    const { people, issues } = mergeRoster(comp, [
      { role: 'JUR', club: 'Internacional', name: 'Mariana Lozano', document: '100', photo: 'j.jpg' },
      { role: 'COACH', club: 'Internacional', name: 'Mariana Sofia Lozano', document: '100', photo: 'c.jpg' },
      { role: 'JUR', club: 'Internacional', name: 'Ivanna Villate', document: '201', photo: 'iv.jpg' },
      { role: 'COACH', club: 'Raiz', name: 'Felipe Diaz', document: '300' }
    ], new Map([['100', 'comp.jpg']]));
    const mariana = people.find((p) => p.document === '100')!;
    expect(mariana.roles).toEqual(['COMP', 'COACH', 'JUR']);
    expect(mariana.photo).toBe('comp.jpg');
    expect(people.find((p) => p.document === '300')).toMatchObject({ firstName: 'Felipe', lastName: 'Diaz', roles: ['COACH'] });
    expect(people.find((p) => p.document === '300')?.birthDate).toBeUndefined();
    // Mismo nombre, otro documento: no se une, se avisa.
    expect(people.filter((p) => p.lastName.includes('Villate') || p.firstName.includes('Ivanna'))).toHaveLength(2);
    expect(issues.some((i) => /Ivanna Villate.*201.*200.*misma persona/.test(i.message))).toBe(true);
    expect(issues.some((i) => /Felipe Diaz \(COACH\): sin foto/.test(i.message))).toBe(true);
  });

  it('las zonas de una persona con varios roles son la unión de las de sus roles', () => {
    const config = createDefaultConfig();
    const comp = config.roles.find((r) => r.code === 'COMP')!.zones;
    const jur = config.roles.find((r) => r.code === 'JUR')!.zones;
    const u = unionZones(['COMP', 'JUR'], config);
    for (const z of [...comp, ...jur]) expect(u).toContain(z);
    expect(new Set(u).size).toBe(u.length);
    expect(unionZones(['COMP'], config)).toEqual(config.zones.map((z) => z.code).filter((z) => comp.includes(z)));
  });
});

describe('fotos locales e impresión', () => {
  const key = generateKeyPair('ktest');
  const tmp = mkdtempSync(join(tmpdir(), 'tatami-photos-test-'));
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp({ dbPath: ':memory:', config: createDefaultConfig(), signingKey: key, backupsDir: join(tmp, 'backups'), configPath: null, templatePath: null, photosDir: join(tmp, 'photos') });
  });
  afterAll(async () => { await app.close(); rmSync(tmp, { recursive: true, force: true }); });

  it('guarda con nombre aleatorio, reemplaza conservando la URL y sirve sin sesión', async () => {
    const url = app.ctx.photos.save(PNG);
    expect(url).toMatch(/^\/photos\/[a-f0-9]{32}\.png$/);
    expect(app.ctx.photos.save(PNG, url)).toBe(url);
    expect(localPhotoName('https://blob.vercel-storage.com/x.jpg')).toBeUndefined();
    const r = await app.inject({ method: 'GET', url });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(r.rawPayload).equals(PNG)).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/photos/..%2F..%2Fdata%2Ftatami.db' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/photos/${'0'.repeat(32)}.jpg` })).statusCode).toBe(404);
  });

  it('re-emitir con zonas nuevas firma la versión nueva con esas zonas y anula la anterior; dedupeOwner encuentra al homónimo', () => {
    const person = app.ctx.persons.upsert({ id: 'p-zonas', firstName: 'Juez', lastName: 'Zonas', birthDate: '1990-01-01', club: 'Academia', source: 'import' });
    const cred = app.ctx.credentials.issue({ person, roleCode: 'JUR', zones: ['G'] });
    const next = app.ctx.credentials.reissue(cred.id, 'cli:test', 'Zonas nuevas', ['G', 'W']);
    expect(next.version).toBe(cred.version + 1);
    expect(app.ctx.credentials.byId(cred.id)!.zones).toEqual(['G', 'W']);
    const v = verifyToken(next.token, app.ctx.config.signingKeys);
    expect(v.ok && v.payload.z).toEqual(['G', 'W']);
    expect(app.ctx.persons.dedupeOwner({ firstName: 'juez', lastName: 'ZONAS', birthDate: '1990-01-01', club: 'Academia' })).toBe('p-zonas');
    expect(app.ctx.persons.dedupeOwner({ firstName: 'Otro', lastName: 'Nombre', birthDate: '1990-01-01', club: 'Academia' })).toBeUndefined();
  });

  it('la credencial impresa lleva la foto; con sangrado la página crece y marca la caja de corte', async () => {
    const photoUrl = app.ctx.photos.save(PNG);
    const person = app.ctx.persons.upsert({ id: 'p-foto', firstName: 'Ana', lastName: 'Foto', birthDate: '2010-01-01', club: 'Academia', photoUrl, source: 'sportdata' });
    const cred = app.ctx.credentials.issue({ person, roleCode: 'COMP' });
    const [printable] = printableCredentials(app.ctx, [cred]);
    expect(printable.photo && Buffer.from(printable.photo).equals(PNG)).toBe(true);

    const exact = await PDFDocument.load(await credentialsPdf(app.ctx, [cred]));
    const bleed = await PDFDocument.load(await credentialsPdf(app.ctx, [cred], { bleedMm: 3 }));
    const mm = (pt: number) => Math.round((pt * 25.4) / 72);
    expect(exact.getPages().map((p) => [mm(p.getWidth()), mm(p.getHeight())])).toEqual([[100, 150], [100, 150]]);
    const page = bleed.getPage(0);
    expect([mm(page.getWidth()), mm(page.getHeight())]).toEqual([106, 156]);
    const trim = page.getTrimBox();
    expect([mm(trim.x), mm(trim.y), mm(trim.width), mm(trim.height)]).toEqual([3, 3, 100, 150]);
  });

  it('en modo arte imprime sobre el fondo del diseñador: foto, campos, banda de otros roles, QR y código de barras', async () => {
    const r = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
    const base = app.ctx.badgeTemplate.get();
    const art = {
      ...base,
      assets: { ...base.assets, 'arte-a': { name: 'Anverso', mime: 'image/png' as const, dataBase64: PNG.toString('base64') }, 'arte-r': { name: 'Reverso', mime: 'image/png' as const, dataBase64: PNG.toString('base64') } },
      artwork: {
        bleedMm: 3.4, front: { COMP: 'arte-a', '*': 'arte-a' }, back: 'arte-r',
        photo: { ...r(4, 44, 35, 43), radiusMm: 1.7 }, fields: { name: r(45, 48, 48, 8), club: r(45, 78, 48, 8) }, valueColor: '#14213D',
        roleBand: { text: r(28, 93, 59, 7.5), icon: r(9.7, 92.5, 8.8, 8.8), divider: r(23.5, 93.5, 0.34, 6.8), labels: { COACH: 'ENTRENADOR', '*': '' } },
        accreditation: r(10, 124, 46, 4), qr: r(70, 107, 21, 21), barcode: r(13.5, 96.4, 74, 12.7)
      }
    };
    expect(app.ctx.badgeTemplate.save(art)).toEqual([]);
    try {
      const photoUrl = app.ctx.photos.save(PNG);
      const comp = app.ctx.credentials.issue({ person: app.ctx.persons.upsert({ id: 'p-arte', firstName: 'Nombre Muy Largo Para Partir', lastName: 'En Dos Líneas De Texto', birthDate: '2010-01-01', club: 'Academia', photoUrl, source: 'import' }), roleCode: 'COMP' });
      const coach = app.ctx.credentials.issue({ person: app.ctx.persons.upsert({ id: 'p-arte-2', firstName: 'Sin', lastName: 'Foto', birthDate: '1980-01-01', club: 'Academia', source: 'import' }), roleCode: 'COACH' });
      const pdf = await PDFDocument.load(await credentialsPdf(app.ctx, [comp, coach], { bleedMm: 3 }));
      const mm = (pt: number) => Math.round((pt * 25.4) / 72);
      expect(pdf.getPages().map((p) => [mm(p.getWidth()), mm(p.getHeight())])).toEqual(Array(4).fill([106, 156]));
    } finally {
      app.ctx.badgeTemplate.reset();
    }
  });

  it('una persona puede tener varias credenciales (una por rol) y byPerson las devuelve todas', () => {
    const person = app.ctx.persons.upsert({ id: 'p-multi', firstName: 'Mari', lastName: 'Rol', birthDate: '2000-01-01', club: 'X', source: 'sportdata' });
    const zones = unionZones(['COMP', 'JUR'], app.ctx.config);
    app.ctx.credentials.issue({ person, roleCode: 'COMP', zones });
    app.ctx.credentials.issue({ person, roleCode: 'JUR', zones });
    const all = app.ctx.credentials.byPerson(person.id);
    expect(all.map((c) => c.roleCode)).toEqual(['COMP', 'JUR']);
    expect(all.every((c) => c.zones.join() === zones.join())).toBe(true);
  });

  it('la purga borra también las fotos del disco, aunque una purga anterior se haya cortado antes del disco', () => {
    const url = app.ctx.photos.save(PNG);
    purgePii(app.ctx, { force: true });
    expect(app.ctx.photos.read(url)).toBeUndefined();
    // Ya no quedan personas por purgar, pero aparece una foto huérfana: se borra igual.
    const orphan = app.ctx.photos.save(PNG);
    expect(purgePii(app.ctx, { force: true }).message).toBe('No queda nada por purgar.');
    expect(app.ctx.photos.read(orphan)).toBeUndefined();
  });
});

describe('comandos de datos reales', () => {
  it('import y export se niegan a correr sin la base y la passphrase del evento', () => {
    const saved = { p: process.env.TP_KEY_PASSPHRASE, d: process.env.TP_DB_PATH };
    delete process.env.TP_KEY_PASSPHRASE; delete process.env.TP_DB_PATH;
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error(`exit ${code}`); }) as never);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => requireEventEnv('import:roster')).toThrow('exit 1');
    expect(err.mock.calls[0][0]).toMatch(/TP_KEY_PASSPHRASE y TP_DB_PATH/);
    process.env.TP_KEY_PASSPHRASE = 'x'; process.env.TP_DB_PATH = '/tmp/x.db';
    expect(() => requireEventEnv('import:roster')).not.toThrow();
    exit.mockRestore(); err.mockRestore();
    if (saved.p === undefined) delete process.env.TP_KEY_PASSPHRASE; else process.env.TP_KEY_PASSPHRASE = saved.p;
    if (saved.d === undefined) delete process.env.TP_DB_PATH; else process.env.TP_DB_PATH = saved.d;
  });

  it('el índice CSV para el taller no deja fórmulas de Excel', async () => {
    const { csvCell } = await import('../src/badge-files.js');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-1+1')).toBe("'-1+1");
    expect(csvCell('Ana; Pérez')).toBe('"Ana; Pérez"');
    expect(csvCell('Ana Pérez')).toBe('Ana Pérez');
    const { safeFileName } = await import('../src/badge-files.js');
    expect(safeFileName('CNITF2026-00012-K - Ana / Pérez: "Jr"?')).toBe('CNITF2026-00012-K - Ana Pérez Jr');
  });
});
