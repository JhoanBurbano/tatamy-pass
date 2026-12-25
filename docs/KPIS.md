# KPIs y métricas — Tatami Pass

Qué mide si Tatami Pass cumple, cómo se calcula cada número y de dónde sale. Todo se calcula **en la sede, sin red y sin analítica de terceros** (ver [EVENTOS.md](EVENTOS.md)). Las metas no son nuevas: son las del PRD ([10-PRD.md §3](10-PRD.md), objetivos O1–O10), que fijó el dueño del producto. **Ninguna línea base está medida todavía en un evento real**: se mide en el simulacro D−7 y en el primer día del evento.

## North Star

**Personas acreditadas que entran por la puerta correcta en menos de 10 segundos, sin que se acepte ninguna credencial falsa.**

Se lee con dos números que se miran juntos, porque uno sin el otro engaña (una puerta que deja pasar a todos es rapidísima):

| Métrica | Definición exacta | Fórmula | Fuente | Frecuencia | Meta (PRD) | Línea base |
|---|---|---|---|---|---|---|
| **Personas que entraron hoy** | Credenciales distintas con al menos un ingreso permitido en el día local del evento | `count(distinct credentialId)` de `scan_events` con `decision = ALLOW`, `direction = IN`, `at` dentro del día (`dayRange`, `utcOffsetMinutes`) | `/live` → `kpis.uniquePersonsToday` (Panel › Puertas en vivo) | En vivo (cada 5 s) y al cierre | — (depende del evento) | Por medir: simulacro D−7 |
| **Fraude aceptado** | Ingresos permitidos de credenciales revocadas, alteradas, de versión vieja o fuera de zona | `0` esperado; se audita con los intentos inyectados del simulacro (`20-RF-TEST.md`) | Guion de simulacro + `scan_events` | Simulacro y cierre de cada día | **0** sobre ≥ 50 intentos (O4) | Por medir: simulacro D−7 |

## KPIs de entrada (operación en puerta)

| KPI | Definición | Fórmula | Fuente | Frecuencia | Meta (PRD) | Línea base |
|---|---|---|---|---|---|---|
| **1. Tiempo de validación** | Lo que tarda el scanner desde leer el QR hasta mostrar verde/rojo/ámbar | p50 y p95 de `elapsedMs` por turno | `shift_end.totals.latency` (`samples`, `p50Ms`, `p95Ms`, `maxMs`), instrumentado en este PR; informe `/reports/day-close` → `validationLatency` y CSV `latencia_turno`. Carga sintética: `npm run simulate` | Por turno; al cierre | p95 **< 300 ms** (O1, RF-040) | Por medir en dispositivos reales: simulacro D−7. (`simulate` en CI ya da p50/p95 de laboratorio.) |
| **2. Tasa de rechazo por motivo** | Qué porcentaje de lecturas termina en rojo, y por qué | `DENY` agrupados por `reasonCode` ÷ lecturas (sin eventos de dispositivo) | `/reports/day-close` → `byReason` y `totals.denied`; Panel › Alertas | Por hora en vivo; al cierre | Sin meta: se vigila el reparto. Un pico de `ZONE_NOT_ALLOWED` es un problema de configuración; uno de `BAD_SIGNATURE` o `REVOKED`, un intento de fraude | Por medir: día 1 |
| **3. Ingresos manuales** | Personas que entraron sin leer su QR (con motivo) | `OK_MANUAL` ÷ ingresos permitidos | `/reports/day-close` → `manualEntries`, `totals.manual` | Al cierre | Sin meta en el PRD; si sube, el QR o la impresión fallan | Por medir: día 1 |
| **4. Dispositivos activos** | Puertas que reportan al host en los últimos 5 minutos | `devicesOnline` ÷ (`devicesOnline` + `devicesOffline`) | `/live` → `kpis.devicesOnline`, `devicesOffline`; alerta `OFFLINE` | En vivo | 100 % de las puertas montadas en la apertura | Por medir: simulacro D−7 |
| **5. Ritmo en el pico** | Personas por minuto en el minuto más alto del día | máximo de entradas por minuto | `/live` → `kpis.peakRatePerMin`, `peakAt` | En vivo | ≥ 1.500 personas en 60 min con 6 puertas (O5) | Por medir: apertura del día 1 |

### KPIs de soporte (acreditación y backoffice)

| KPI | Fórmula | Fuente | Meta (PRD) |
|---|---|---|---|
| Credenciales entregadas antes del día 1 | entregadas ÷ emitidas | `audit` `CREDENTIAL_DELIVERED` / `PRINT_BATCH_DELIVERED` | — |
| Tiempo de impresión de un lote de 500 | segundos del PDF | cronómetro en `apps/print` | < 60 s (O8) |
| Escaneos sin enviar | suma de `pending` por scanner | `/live` → `kpis.pendingTotal` | 0 al cierre (O3) |
| Tiempo de atención de alertas | `resolved_at − at` | `alerts`, Panel › Alertas | — |
| Integridad de la auditoría | cadena verificada | `/health` → `audit` | 100 % (O9) |

## Guardarraíles

| Guardarraíl | Umbral | Cómo se comprueba |
|---|---|---|
| Accesibilidad | WCAG 2.2 AA sin violaciones serias en scanner y formulario | `e2e/specs/tc-049-accesibilidad.spec.ts` (axe) en cada PR |
| Botones táctiles en la puerta | ≥ 48 px (por encima de los 24 px de WCAG 2.2) | tc-049 |
| Errores de consola | 0 en scanner y panel durante el flujo de puerta | e2e (Playwright falla con errores no capturados) y revisión en navegador |
| Core Web Vitals del sitio de inscripción | LCP < 2,5 s, INP < 200 ms, CLS < 0,1 | Por medir: Lighthouse móvil sobre el despliegue de Vercel. El panel y el scanner viven en la LAN: no aplica Web Vitals de campo; ahí manda el KPI 1 |
| Sin red | 100 % de las decisiones en el scanner, sin consultar al host (O2) | Invariante 2; `npm run simulate` corta la red y reconcilia |
| Datos personales | Purga al 100 % a los 90 días (O10) | Panel › Sistema › Purga |

## Usabilidad

| Métrica | Meta (PRD) | Cómo |
|---|---|---|
| Tiempo de capacitación del controlador de entradas | ≤ 15 min (O7) | Guion de [USABILIDAD.md](USABILIDAD.md) |
| Tareas completadas sin ayuda | ≥ 90 % (O7) | Mismo guion, 5 voluntarios |
| SUS (System Usability Scale) | Sin meta en el PRD; se registra para comparar | Cuestionario al final del guion |

## Cómo leerlos

- **En vivo:** Panel › Puertas en vivo (personas, ritmo, dispositivos, pendientes) y Alertas.
- **Al cierre:** `GET /reports/day-close` (JSON) o `?format=csv`: totales, motivos, ingresos manuales y latencia por turno.
- **Sin el panel:** el MCP del host (`gate_summary`, `health`) o una copia exportada del SQLite. Nunca consultes la base del evento en caliente.
