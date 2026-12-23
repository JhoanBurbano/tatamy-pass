/**
 * Modo demo (solo con `VITE_DEMO=1`, ver docs/DEMO.md): el scanner se enrola solo
 * contra el host de demostración, no abre la cámara y deja disparar los cuatro
 * estados de validación (válido, anti-passback, revocado, alterado) con las teclas
 * 1–4 o con una barra discreta. En el build del evento (`VITE_DEMO` sin definir)
 * todo esto queda inactivo: cada uso está tras `DEMO` y `get()` se niega a llamar
 * al ayudante, así que el scanner real nunca hace estas peticiones.
 */

export const DEMO = import.meta.env.VITE_DEMO === '1';

/** Servidor auxiliar de `npm run demo` (enrolamiento y QR de ejemplo). */
const HELPER = (import.meta.env.VITE_DEMO_HELPER as string | undefined) ?? 'http://localhost:8789';

export interface DemoEnrollment { hostUrl: string; token: string; pin: string }
export interface DemoScenarios { runId: string; valid: string[]; passback: string; revoked: string; tampered: string }
export type DemoKind = 'valid' | 'passback' | 'revoked' | 'tampered';

export const DEMO_LABELS: Record<DemoKind, string> = { valid: 'Válido', passback: 'Anti-passback', revoked: 'Revocado', tampered: 'Alterado' };
export const DEMO_KEYS: Record<string, DemoKind> = { '1': 'valid', '2': 'passback', '3': 'revoked', '4': 'tampered' };

async function get<T>(path: string): Promise<T> {
  if (!DEMO) throw new Error('El modo demo no está activo en este build.');
  const r = await fetch(`${HELPER}${path}`);
  if (!r.ok) throw new Error(`El servidor de la demo respondió ${r.status}. ¿Está corriendo npm run demo?`);
  return r.json() as Promise<T>;
}

export const fetchDemoEnrollment = () => get<DemoEnrollment>('/demo/enroll');

let scenarios: Promise<DemoScenarios> | undefined;
export const fetchDemoScenarios = () => (scenarios ??= get<DemoScenarios>('/demo/scenarios'));

/** ¿La demo que corre ahora es otra que la del enrolamiento guardado? (sin servidor de demo: no se toca nada). */
export async function demoRunChanged(): Promise<boolean> {
  try {
    const { runId } = await fetchDemoScenarios();
    const prev = localStorage.getItem('tp.demo.run');
    localStorage.setItem('tp.demo.run', runId);
    if (prev !== runId) localStorage.setItem('tp.demo.valid', '0');
    return prev !== runId;
  } catch { scenarios = undefined; return false; }
}

/** Token para el estado pedido. Los válidos rotan para que cada "1" sea una persona nueva (el mismo dos veces sería anti-passback). */
export async function demoToken(kind: DemoKind): Promise<string> {
  const s = await fetchDemoScenarios();
  if (kind !== 'valid') return s[kind];
  const i = Number(localStorage.getItem('tp.demo.valid') ?? '0');
  localStorage.setItem('tp.demo.valid', String(i + 1));
  return s.valid[i % s.valid.length];
}
