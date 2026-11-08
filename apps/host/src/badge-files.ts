/**
 * Nombres de archivo e índice CSV de la exportación para imprenta
 * (`export-badges.ts`): seguros en Mac, Windows y USB FAT32, y sin fórmulas
 * cuando el taller abre el índice en Excel.
 */

/** Nombre de archivo seguro en Mac, Windows y USB FAT32. */
export function safeFileName(s: string): string {
  return s.normalize('NFC').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** Celda CSV segura: comillas cuando hace falta y sin fórmulas al abrir en Excel (= + - @ al inicio). */
export function csvCell(raw: string): string {
  const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",;\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}
