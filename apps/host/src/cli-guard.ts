/**
 * Salvaguardas de los comandos que escriben datos reales del evento fuera del
 * servidor (`import-roster.ts`, `export-badges.ts`): exigen la base y la
 * passphrase explícitas (nunca la clave de desarrollo), solo corren contra un
 * principal y dicen con qué clave y base van a trabajar antes de tocar nada.
 */
import { userInfo } from 'node:os';
import type { AppContext } from './server.js';

/** Sale con código 1 si faltan `TP_KEY_PASSPHRASE` o `TP_DB_PATH` (evita cifrar y firmar con la clave de desarrollo). */
export function requireEventEnv(command: string): void {
  const missing = ['TP_KEY_PASSPHRASE', 'TP_DB_PATH'].filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`${command}: falta ${missing.join(' y ')}. Carga el .env del evento en un subshell: ( set -a; . data/<evento>/.env; set +a; npm run ${command} -- … )`);
    process.exit(1);
  }
}

/** Solo en el principal y avisando de la clave y la base. Corre estos comandos con el host detenido. */
export function announce(ctx: AppContext, command: string): void {
  if (ctx.mode !== 'primary') {
    console.error(`${command}: esta base es de un equipo de respaldo; corre el comando en el principal.`);
    process.exit(1);
  }
  console.log(`${command}: base ${process.env.TP_DB_PATH} · clave de firma ${ctx.key.kid} (${ctx.key.publicKeyHex.slice(0, 12)}…). Hazlo con el host detenido.`);
}

/** Actor de auditoría de un comando: `cli:<usuario del sistema>`. */
export function cliActor(): string {
  try { return `cli:${userInfo().username}`; } catch { return 'cli'; }
}
