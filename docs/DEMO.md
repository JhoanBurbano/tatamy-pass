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

En **Impresión › Diseño de la credencial** se ve la vista previa (anverso y reverso). Para un PDF real de una credencial de la demo: **Credenciales** → abre una → **Descargar PDF**. La demo usa una plantilla neutra ("Open Demo · Sin validez", sin logos): el documento sale enmascarado (`****1223`), sin EPS ni contacto de emergencia, y el reverso avisa que la credencial no sirve para entrar a ningún evento.

## Variables

| Variable | Por defecto | Para qué |
|---|---|---|
| `DEMO_HOST_PORT` | `8788` | Puerto del host de demo. |
| `DEMO_HELPER_PORT` | `8789` | Puerto del ayudante (si lo cambias, el scanner necesita `VITE_DEMO_HELPER`). |
| `DEMO_SCANNER_PORT` | `5180` | Puerto del scanner. |
| `DEMO_NO_SCANNER=1` | — | Solo host y panel. |

## Demo en línea (Vercel)

La misma demo, abierta en internet para el portfolio, en dos proyectos de Vercel separados de cualquier despliegue del evento:

| Qué | Proyecto | Para qué |
|---|---|---|
| Panel del host | [`tatami-pass-demo`](https://tatami-pass-demo.vercel.app) | Entra con **admin** / **admin123** (el login lo dice). Arriba de cada página: "Demo con datos de ejemplo". |
| Scanner | [`tatami-pass-demo-scanner`](https://tatami-pass-demo-scanner.vercel.app) | Se enrola solo contra el host de demo. Sin cámara: teclas **1–4** o los botones Válido, Anti-passback, Revocado y Alterado (en el celular se tocan). |

Se arma con `npm run demo:vercel` (`scripts/demo/build-vercel.mts`) en `.demo-vercel/` y se publica con `vercel deploy --prod` desde cada carpeta:

```bash
npm run demo:vercel -- host
cd .demo-vercel/host && vercel deploy --prod --scope jhoanburbanos-projects
DEMO_HOST_URL=https://<url-del-host> npm run demo:vercel -- scanner
cd .demo-vercel/scanner && vercel deploy --prod --scope jhoanburbanos-projects
```

Qué cambia respecto a `npm run demo` (`scripts/demo/vercel-entry.mts`):

- **El host es una función de Node** (Fastify empaquetado con esbuild; `better-sqlite3` lo instala Vercel para Linux). La base vive en `/tmp` de la instancia y **se vuelve a sembrar sola** al arrancar y cada 30 minutos: nada de lo que hagan los visitantes dura.
- **Clave de firma de demo derivada de una frase pública** (kid `demo`, evento `demo2026`): no es secreta y no vale en ninguna puerta real; sirve para que todas las instancias firmen igual. Si Vercel atiende con otra instancia, el scanner sigue validando con su copia local (offline-first) y, cuando la demo se reinicia, se vuelve a enrolar solo.
- **Credencial con marca neutra** ("Open Demo · Sin validez", sin logos ni el nombre del evento real; también en `npm run demo`).
- **Acciones desactivadas** (403 con "En la demo pública esta acción está desactivada…"): restaurar, promover, purgar, nube (el host no llama a URLs de terceros), subir imágenes a la plantilla o volver a la plantilla del evento, y crear o tocar usuarios.
- `/demo/enroll` y `/demo/scenarios` los sirve la propia función (en local los sirve el ayudante de `:8789`).
- `noindex` en todo (`X-Robots-Tag` y `robots.txt`) y **sin analítica**: la puerta no lleva telemetría por diseño. Tatami Radio no funciona (las funciones no mantienen WebSockets).

## Cómo está hecho

- `scripts/demo/world.mts`: arma la config del evento inventado y la plantilla neutra, siembra con `seedCredentials` y `enrollDemoDevices` (los mismos del seed de desarrollo), simula el tráfico con eventos `deviceId:seq` (append-only, igual que los scanners) y genera las alertas con `ctx.alerts.fromScans`, como hace `POST /sync/events`. Lo usan `scripts/demo/run.mts` (local) y `scripts/demo/vercel-entry.mts` (en línea).
- `apps/scanner/src/demo.ts`: todo lo propio de la demo en el scanner. Solo se activa con `VITE_DEMO=1` (`apps/scanner/.env.demo`); en el build del evento queda inactivo (cada uso está tras la bandera y nunca llama al ayudante).
- La demo no añade rutas al host del evento (las de `/demo/*` solo existen en la función de Vercel) ni cambia ningún invariante: firma Ed25519, offline-first, append-only y RBAC son los de producción.
