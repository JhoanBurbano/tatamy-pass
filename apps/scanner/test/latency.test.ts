import { beforeEach, describe, expect, it } from 'vitest';
import { latencySince, latencyStats, recordLatency, resetLatency } from '../src/lib/latency.js';

describe('latencia de validación (KPI)', () => {
  beforeEach(() => resetLatency());

  it('percentiles por rango más cercano', () => {
    expect(latencyStats([])).toBeUndefined();
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(latencyStats(v)).toEqual({ samples: 100, p50Ms: 50, p95Ms: 95, maxMs: 100 });
    expect(latencyStats([12.345])).toEqual({ samples: 1, p50Ms: 12.3, p95Ms: 12.3, maxMs: 12.3 });
  });

  it('solo cuenta las decisiones del turno e ignora valores inválidos', () => {
    recordLatency(400, 1_000);
    recordLatency(10, 5_000);
    recordLatency(30, 6_000);
    recordLatency(Number.NaN, 7_000);
    recordLatency(-1, 7_000);
    expect(latencySince(5_000)).toEqual({ samples: 2, p50Ms: 10, p95Ms: 30, maxMs: 30 });
    expect(latencySince(9_000)).toBeUndefined();
  });

  it('guarda como máximo 5.000 muestras', () => {
    for (let i = 0; i < 5_100; i++) recordLatency(1, i);
    expect(latencySince(0)!.samples).toBe(5_000);
  });
});
