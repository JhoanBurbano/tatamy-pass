# Auditoría de producto — Tatami Pass

Fecha: 25 de diciembre de 2026. Alcance: scanner (L1), host y panel (L2), sitio de inscripción (L3) y el modo demo. Va encima del pulido de UX/UI del PR #1; no repite lo que ya se cerró allí. Complementos: [KPIS.md](KPIS.md), [USABILIDAD.md](USABILIDAD.md), [RFM.md](RFM.md).

## 1. Producto en una página

| | |
|---|---|
| **Propuesta de valor** | Acreditación y control de accesos para eventos deportivos que funciona en la puerta aunque no haya internet ni nube, y no deja pasar credenciales falsas. |
| **Usuario objetivo** | Organizadores de campeonatos de taekwondo (y deportes de combate similares) en Colombia: coordinación del evento, voluntarios de puerta que no son técnicos y clubes que inscriben a sus deportistas. |
| **Trabajo a resolver (JTBD)** | "Cuando abro las puertas de un campeonato con cientos de deportistas, muchos menores, quiero que cada persona entre rápido solo a donde le toca y saber quién está dentro, sin depender del Wi-Fi del coliseo." |
| **Alternativa actual** | Escarapelas impresas en papelería, listas de Excel por delegación y voluntarios que reconocen a la gente "de vista" ([10-PRD.md §2](10-PRD.md)): filas de 30–40 minutos, escarapelas fotocopiadas, sin registro de entradas. |
| **Por qué gana** | QR firmado (Ed25519) más foto, anti-passback y alerta de duplicado; decisión local en el celular; host de sede sin internet; auditoría encadenada; datos personales cifrados y purgados (Ley 1581). |

## 2. Recorrido de punta a punta

El "comprador" aquí es la organización del evento; el "usuario diario" es el voluntario de puerta. El recorrido se hizo con `npm run demo` (host `:8788`, scanner `:5180`) y el sitio de inscripción.

| Etapa | Qué hace la persona | Fricción encontrada | Severidad | Evidencia | Arreglo |
|---|---|---|---|---|---|
| Llegar | Un organizador abre el panel o un club abre el enlace de inscripción | El login del panel solo decía "Entra con tu usuario del evento": no explicaba qué es el producto | Media | `apps/host-admin/src/App.tsx` (Login) | **Cerrada:** una línea de valor bajo el título |
| Llegar | Alguien comparte el enlace de inscripción por WhatsApp | Sin imagen al compartir, sin icono y con una descripción genérica | Media | `apps/registration/app/layout.tsx` | **Cerrada:** `opengraph-image.tsx` 1200×630, `icon.svg`, descripción y Open Graph |
| Entender | Un padre quiere saber qué pasa con los datos de su hijo antes de inscribirlo | El aviso de privacidad solo se veía dentro del formulario, plegado; no había un enlace estable | Alta (Ley 1581, menores) | `apps/registration/app/page.tsx` | **Cerrada:** página `/privacidad` con el aviso que define la coordinación y lo que hace el sistema; enlazada en el pie |
| Probar | Un prospecto o un reclutador quiere ver el producto | Había que sembrar la base, levantar host y scanner y saber el usuario | Alta | PR #1 | **Cerrada en PR #1** (`npm run demo`); **en este PR** el login de la demo dice "datos inventados · admin / admin123" |
| Probar | Abre una ruta vieja del panel o una que su rol no ve | Lo mandaba a otra página sin explicar | Baja | `App.tsx` (Shell) | **Cerrada:** aviso "Esa página no está en tu rol" / "no existe" |
| Probar | Escribe mal una URL del sitio de inscripción | 404 por defecto de Next.js, en inglés | Media | `apps/registration/app` | **Cerrada:** `not-found.tsx` en español con salida a inscripción y estado |
| Convertir | La coordinación decide qué datos personales imprime | La privacidad era una sola regla para todos: no se podía imprimir el contacto de emergencia solo a los menores ni el documento completo solo al personal | Media | `packages/core/src/badge-template.ts` | **Cerrada:** excepciones por rol (`privacy.byRole`) en core, PDF y panel |
| Operar | La coordinación quiere saber si la puerta cumple "< 300 ms" | La latencia se medía pero no se guardaba: el PRD la pedía como telemetría (O1) y no había dato real | Alta | `apps/scanner/src/scan-engine.ts` | **Cerrada:** p50/p95 por turno en `shift_end` y en el cierre del día (`validationLatency`, CSV `latencia_turno`) |
| Operar | Un buscador indexa páginas con datos de una persona | Sin `robots.txt`: `/estado/<código>` y `/credencial/<token>` quedaban indexables si alguien las enlazaba | Media | `apps/registration/app` | **Cerrada:** `robots.ts` deja indexar solo la inscripción y la privacidad |
| Volver | La organización evalúa repetir con otro evento | No hay una página comercial ni un caso con cifras reales | Media | — | **Pendiente del dueño:** cifras del evento real (ver [KPIS.md](KPIS.md)) y decisión de si Tatami Pass se vende como producto |

## 3. Brechas RFM

| Brecha | Estado | Qué hace falta |
|---|---|---|
| Valor claro en la primera pantalla (login) | Cerrada en este PR | — |
| Demo sin credenciales reales | Cerrada (PR #1 + aviso en login) | — |
| Aviso de privacidad público | Cerrada en este PR | El texto del aviso lo redacta la coordinación en Panel › Evento (responsable, contacto, finalidad). No se inventa aquí. |
| 404 y robots del sitio público | Cerrada en este PR | — |
| Imagen al compartir e icono | Cerrada en este PR | Logo definitivo del evento cuando exista (hoy es el monograma TP) |
| Privacidad de la credencial por rol | Cerrada en este PR | — |
| KPI de latencia medible | Cerrada en este PR | Medir la línea base en el simulacro D−7 |
| Lighthouse móvil del sitio de inscripción | Pendiente del dueño | Correrlo sobre el despliegue de Vercel (necesita la base Neon real); este PR no despliega |
| Analítica del sitio público | Pendiente del dueño (decisión) | Ver [RFM.md](RFM.md): el producto no usa analítica de terceros por diseño; si se quiere Vercel Analytics en la inscripción, es una decisión de la organización |
| Prueba con 5 usuarios | Pendiente del dueño | Correr el guion de [USABILIDAD.md](USABILIDAD.md) antes del simulacro |
| Términos y condiciones | Pendiente del dueño | Los clubes crean cuenta en el portal: hacen falta términos de uso, redactados por la organización |

## 4. Refactor

Ninguno por gusto. Los cambios de estructura de este PR sostienen un hallazgo:

- `privacyFor(template, roleCode)` en core: una sola función decide qué se imprime para un rol. Antes la regla vivía duplicada en `filterPersonForBadge` y `resolveBadgeFields`; con las excepciones por rol, la duplicación habría divergido.
- `apps/scanner/src/lib/latency.ts`: el motor anota la latencia en un punto (`processInput`) en vez de en cada pantalla que escanea (cámara, manual, demo, e2e).
