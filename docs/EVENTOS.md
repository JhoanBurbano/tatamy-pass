# Eventos clave del producto — Tatami Pass

Qué hechos del producto importan para entender si funciona, dónde quedan registrados hoy y cómo se leen. Las definiciones de los KPIs están en [KPIS.md](KPIS.md). Sirve para el caso de portfolio, para el informe del evento y para cualquier tablero futuro.

## Decisión: no se añade telemetría de terceros

Tatami Pass **ya registra cada hecho importante** como evento inmutable, por diseño (ADR-0004, invariante 3 de `CLAUDE.md`):

- **`scan_events`**: cada lectura del scanner y cada evento de dispositivo, identificado por `deviceId:seq`, append-only, sincronizado al host y replicado al respaldo.
- **`audit`**: cada acción del panel y del host, encadenada por hash (`ctx.audit.append`, verificable en Panel › Auditoría).

Añadir un SDK de analítica (Clarity, PostHog, GA) **no se hace**: rompería el funcionamiento sin red en la puerta (invariante 2), sacaría datos de personas fuera de la sede (Ley 1581, invariante 5) y no aporta nada que los dos registros anteriores no tengan ya. Los indicadores de abajo se calculan desde esos registros, en el host, sin red.

## Embudo del producto

```
Inscripción (nube) → Credencial emitida → Impresa → Entregada → Primer ingreso → Ingresos por zona → Cierre del día
```

## Catálogo

### 1. Acreditación (host y nube)

| Evento | Dónde queda | Propiedades útiles | Pregunta que responde |
|---|---|---|---|
| Inscripción recibida | Nube (`apps/registration`), estado de la inscripción | rol, club, categoría, ¿menor? | ¿Cuántos se inscribieron y por qué canal? |
| Credencial emitida | `audit` `CREDENTIAL_ISSUED_MANUAL` (en sitio) o importación (`import:roster`, `cloud pull`) | rol, zonas, versión | ¿Cuántos acreditados hay por rol? |
| Lote de impresión creado / PDF / impreso | `audit` `PRINT_BATCH_CREATED`, `PRINT_BATCH_PDF`, `PRINT_BATCH_PRINTED` | filtro, número de credenciales | ¿Cuánto falta por imprimir? |
| Credencial entregada | `audit` `CREDENTIAL_DELIVERED`, `PRINT_BATCH_DELIVERED` | lote | ¿Cuánta gente ya tiene su credencial en la mano? |
| Credencial re-emitida | `audit` `CREDENTIAL_REISSUED` | motivo, versión nueva | ¿Cuántas se perdieron o cambiaron de rol? |
| Credencial revocada | `audit` `CREDENTIAL_REVOKED` + revocación LWW | motivo | ¿Cuántas se anularon y por qué? |
| Plantilla de credencial cambiada | `audit` `BADGE_TEMPLATE_UPDATED` (incluye `privacy`) | qué datos personales se imprimen | ¿Quién decidió imprimir documento, EPS o emergencia? |

### 2. Puerta (scanner, sin red)

Todas son filas de `scan_events` con `decision` y `reasonCode` (`packages/core/src/types.ts`).

| Evento | `decision` / `reasonCode` | Pregunta que responde |
|---|---|---|
| Ingreso válido | `ALLOW` / `OK`, `OK_PHOTO_CHECK` | ¿Cuántas **personas únicas** entraron? (no escaneos: ver Panel › Puertas en vivo) |
| Salida | `ALLOW` / `OK_EXIT` | ¿Cuánta gente hay dentro de cada zona? |
| Ingreso manual con motivo | `ALLOW` / `OK_MANUAL` + `manual_entry` | ¿Cuántos QR fallaron y por qué? (abre alerta) |
| Excepción autorizada | evento `exception` (`authorizedBy`, `overrides`) | ¿Cuántas veces un supervisor pasó por encima de la app? |
| Rechazo | `DENY` / `REVOKED`, `ZONE_NOT_ALLOWED`, `ANTI_PASSBACK`, `BAD_SIGNATURE`, `EXPIRED`, `DAY_NOT_ALLOWED`… | ¿Qué está frenando la entrada? ¿Hay intentos de fraude? |
| QR usado en dos puertas | `ALERT` / `DUPLICATE` | ¿Hay credenciales fotocopiadas? (abre alerta) |
| Latencia de validación | `elapsedMs` de cada decisión; el cierre de turno manda `shift_end.totals.latency` (`samples`, `p50Ms`, `p95Ms`, `maxMs`) | ¿La puerta decide en menos de 300 ms sin red? (KPI 1 de [KPIS.md](KPIS.md); `npm run simulate` da p50/p95 de laboratorio) |
| Inicio y fin de turno | `EVENT` / `shift_start`, `shift_end` (con totales) | ¿Quién estuvo en cada puerta y cuánto validó? |
| Cambio de zona o modo | `EVENT` / `zone_change`, `mode_change` (con quién autorizó) | ¿Se movió una puerta durante el día? |

### 3. Operación (host)

| Evento | Dónde queda | Pregunta que responde |
|---|---|---|
| Scanner enrolado / desactivado / cambió de zona | `audit` `DEVICE_ENROLLED`, `DEVICE_ZONE_CHANGED`, `DEVICE_RENAMED` | ¿Cuántas puertas había y quién las montó? |
| Scanner sin conexión > 5 min | alerta `OFFLINE` (se cierra sola al volver) | ¿Cuánto tiempo estuvo cada puerta sin red? |
| Sincronización recibida | `receivedAt` de cada escaneo frente a su `at` | ¿Con cuánto retraso llegan los datos al host? |
| Alerta resuelta | `audit` `ALERT_RESOLVED` | ¿Cuánto tardó el equipo en atender una alerta? |
| Copia de seguridad verificada | `audit` `BACKUP_VERIFIED` | ¿La sede estuvo cubierta todo el día? |
| Respaldo promovido | `audit` (promoción) | ¿Hubo caída del host principal? |
| Radio: palabra, orden y acuse | `scan_events` del dispositivo `radio` (`radio_ptt`, `radio_order`, `radio_ack`) | ¿Cuánto tardan las puertas en confirmar una orden? |
| Inicio de sesión en el panel | `audit` `LOGIN` | ¿Quién operó el panel? |

## Indicadores derivados (los que se muestran)

| Indicador | Cálculo | Dónde se ve |
|---|---|---|
| Personas que entraron hoy | credenciales distintas con un `ALLOW` de entrada hoy | Panel › Puertas en vivo (KPI principal) |
| Escaneos de entrada | `ALLOW` de entrada hoy (incluye reingresos y puertas internas) | Mismo KPI, dato secundario |
| Ritmo y pico por minuto | entradas del último minuto / máximo por minuto | Puertas en vivo |
| Dentro ahora por zona | entradas − salidas en zonas que controlan salida | Puertas en vivo |
| Pendientes por enviar | `pending_count` que reporta cada scanner | Puertas en vivo, Dispositivos |
| Tasa de rechazo por motivo | `DENY` agrupado por `reasonCode` | Informe del día (`/reports`), Alertas |
| Tiempo de atención de alertas | `resolved_at − at` | Alertas, Auditoría |
| Latencia de validación por turno | `shift_end.totals.latency` | Cierre del día (`/reports/day-close` → `validationLatency`, CSV `latencia_turno`) |

## Cómo consultarlo

- **En vivo:** Panel › Puertas en vivo, Alertas y Auditoría; o el MCP del host (`scripts/mcp/host-server.ts`: `gate_summary`, `health`).
- **Al cierre:** informe del día y exportación de auditoría (Panel › Auditoría › Exportar).
- **Offline y sin depender de nada externo:** todo sale del SQLite del host (`scan_events`, `audit`, `alerts`). Para un análisis aparte, exporta y trabaja la copia; nunca la base del evento en caliente.
