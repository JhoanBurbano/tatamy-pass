# Modo demo — Tatami Pass

Un comando levanta el producto completo con **datos inventados**, en una base aparte, para grabar la portada del portfolio, hacer una demo comercial o probar a mano sin miedo a romper nada.

```bash
npm install      # la primera vez
npm run demo
```

En unos 15 segundos imprime las direcciones. `Ctrl+C` lo apaga todo. Cada arranque **borra y vuelve a sembrar** `.demo/`.

## Qué levanta

| Pieza | Dirección | Notas |
|---|---|---|
| Host (L2) | `http://localhost:8788` | `buildApp()` real sobre `.demo/tatami.db`. Puerto distinto al del host del evento (8787). |
| Panel del host | `http://localhost:8788/admin` | Usuario `admin` / `admin123` (los demás roles en `apps/host/src/seed-data.ts`). El login de la demo lo recuerda: `buildApp({ demo: true })` hace que `/health` devuelva `demo: true`. |
| Scanner (L1) | `http://localhost:5180` | Vite en modo `demo` (`VITE_DEMO=1`): se enrola solo, no abre la cámara ni la radio (sin avisos de permisos en el video). PIN `123456`. |
| Ayudante de la demo | `http://localhost:8789` | Solo para el scanner: entrega el enrolamiento y los QR de los cuatro estados. No es parte del host. |

Datos sembrados (todos ficticios, generados con un PRNG determinista):

- Evento **"Open Demo de Taekwondo ITF"**, vigente desde hoy y por 3 días.
- **2.000 credenciales** (competidores, acompañantes, coaches, jueces, staff, VIP, prensa, patrocinio, médicos) con nombres y clubes inventados; la delegación sale del club.
- **9 puertas** enroladas: Puerta G1, Puerta G2, Calentamiento, Tatamis, Pesaje, Sala de jueces, Palco VIP, Prensa y Stands. **Prensa** no reporta hace 2 minutos y **Stands** lleva 12 minutos sin conexión con 7 escaneos por enviar, para que se vea el semáforo.
- **Tráfico de una mañana** (~2.000 escaneos en 3 horas) más un goteo en vivo cada 4 segundos, para que "Puertas en vivo" se mueva mientras se graba.
- **Alertas reales del flujo**: un QR que pasó por dos puertas en un minuto, un ingreso manual con motivo y una puerta sin conexión.
- Una credencial **revocada** que ya intentó entrar.
- Clave de firma de demo generada en memoria. **Nunca** toca `data/`, `backups/`, `USB/`, `keys/` ni la clave del evento.

## Pantallas para grabar

### Scanner (390 × 844, celular)

Abre `http://localhost:5180`, pulsa **Empezar turno** y queda en la pantalla de escaneo de la puerta "Calentamiento · Norte" (zona W, que controla salida y anti-passback).

| Tecla | Estado | Qué se ve |
|---|---|---|
| `1` | **Válido** (verde) | "Adelante, …", foto grande con la persona, rol y club. Se cierra solo a los 3 s. Cada `1` es una persona distinta. |
| `2` | **Anti-passback** (rojo) | "No puede entrar · ya entró a Área de calentamiento a las … y no registró salida". |
| `3` | **Revocado** (rojo) | "No puede entrar · la credencial de … fue anulada por la organización". |
| `4` | **Alterado** (rojo) | "No puede entrar · la firma del QR no es válida". |
| `h` | — | Oculta o muestra la barra de botones de la demo (ocúltala para grabar). |

Las cuatro decisiones salen del motor real (`processInput` → `evaluateScan` de `@tatami/core`), sin red, con la latencia medida arriba a la derecha.

Si reinicias `npm run demo`, el scanner lo nota al recargar, olvida el enrolamiento anterior y se enrola de nuevo solo.

### Panel del host (1440 × 900, escritorio)

| Pantalla | URL |
|---|---|
| Acceso | `http://localhost:8788/admin` (sin sesión) |
| Puertas en vivo | `http://localhost:8788/admin#/puertas` |
| Credenciales (lista y detalle con QR) | `http://localhost:8788/admin#/credenciales` |
| Impresión › Lotes y Diseño de la credencial | `http://localhost:8788/admin#/impresion` (pestaña **Diseño de la credencial** para la vista previa del anverso y reverso) |
| Dispositivos | `http://localhost:8788/admin#/dispositivos` |
| Alertas | `http://localhost:8788/admin#/alertas` |
| Auditoría encadenada | `http://localhost:8788/admin#/auditoria` |
| Sistema (copias, respaldo) | `http://localhost:8788/admin#/sistema` |

### Credencial impresa

En **Impresión › Diseño de la credencial** se ve la vista previa (anverso y reverso). Para un PDF real de una credencial de la demo: **Credenciales** → abre una → **Descargar PDF**. Con la plantilla por defecto el documento sale enmascarado (`****1223`), sin EPS ni contacto de emergencia, y los logos de ejemplo no se imprimen (el diseñador avisa "Faltan 8 logos").

## Variables

| Variable | Por defecto | Para qué |
|---|---|---|
| `DEMO_HOST_PORT` | `8788` | Puerto del host de demo. |
| `DEMO_HELPER_PORT` | `8789` | Puerto del ayudante (si lo cambias, el scanner necesita `VITE_DEMO_HELPER`). |
| `DEMO_SCANNER_PORT` | `5180` | Puerto del scanner. |
| `DEMO_NO_SCANNER=1` | — | Solo host y panel. |

## Cómo está hecho

- `scripts/demo/run.mts`: arma la config del evento inventado, siembra con `seedCredentials` y `enrollDemoDevices` (los mismos del seed de desarrollo), simula el tráfico con eventos `deviceId:seq` (append-only, igual que los scanners) y genera las alertas con `ctx.alerts.fromScans`, como hace `POST /sync/events`.
- `apps/scanner/src/demo.ts`: todo lo propio de la demo en el scanner. Solo se activa con `VITE_DEMO=1` (`apps/scanner/.env.demo`); en el build del evento queda inactivo (cada uso está tras la bandera y nunca llama al ayudante).
- La demo no añade rutas al host ni cambia ningún invariante: firma Ed25519, offline-first, append-only y RBAC son los de producción.
