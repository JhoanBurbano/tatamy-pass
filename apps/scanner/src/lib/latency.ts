/**
 * Latencia de validación en la puerta (KPI "tiempo de validación", docs/KPIS.md): el motor anota
 * cuánto tardó cada decisión y el cierre de turno manda p50/p95 dentro de `shift_end.totals.latency`.
 * Solo en memoria (si la app se recarga a mitad de turno se pierden las muestras previas y
 * `samples` lo deja ver); no añade campos al escaneo ni toca el protocolo de sync.
 */
import type { LatencyStats } from '@tatami/core';

const MAX_SAMPLES = 5000;
let samples: Array<{ at: number; ms: number }> = [];

export function recordLatency(ms: number, at = Date.now()): void {
  if (!Number.isFinite(ms) || ms < 0) return;
  samples.push({ at, ms });
  if (samples.length > MAX_SAMPLES) samples = samples.slice(-MAX_SAMPLES);
}

/** Percentil por rango más cercano sobre una lista ya ordenada. */
function pct(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

export function latencyStats(values: number[]): LatencyStats | undefined {
  if (!values.length) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const r = (n: number) => Math.round(n * 10) / 10;
  return { samples: s.length, p50Ms: r(pct(s, 50)), p95Ms: r(pct(s, 95)), maxMs: r(s[s.length - 1]) };
}

/** Estadística de las decisiones tomadas desde `sinceMs` (inicio del turno). */
export function latencySince(sinceMs: number): LatencyStats | undefined {
  return latencyStats(samples.filter((x) => x.at >= sinceMs).map((x) => x.ms));
}

export function resetLatency(): void { samples = []; }
