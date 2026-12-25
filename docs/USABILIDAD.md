# Usabilidad — Tatami Pass

Evaluación heurística del producto real (scanner, panel del host y sitio de inscripción), estado de accesibilidad y guion listo para la prueba con 5 voluntarios. Los hallazgos salen de recorrer el producto con `npm run demo` y de las pruebas e2e; **no hay resultados de usuarios todavía**: el guion se corre antes del simulacro D−7.

## 1. Heurísticas de Nielsen

| # | Heurística | Hallazgo en el producto | Estado |
|---|---|---|---|
| 1 | Visibilidad del estado del sistema | El scanner dice siempre en qué puerta y zona está, si hay red y cuántos escaneos faltan por enviar. El panel muestra el semáforo de cada puerta y la última copia de seguridad. El resultado muestra la latencia en ms. | Bien |
| 2 | Relación con el mundo real | Los textos hablan como la puerta: "Adelante, Diego", "No puede entrar · ya entró a Calentamiento a las 9:12". Nada de códigos de error ([70-UX-WRITING.md](70-UX-WRITING.md)). | Bien |
| 3 | Control y libertad | El verde se cierra solo a los 3 s; el rojo y el ámbar esperan a que el voluntario toque "Siguiente" (no se pierden de vista) y ofrecen "Autorizar (supervisor)". En el panel, revocar y re-emitir piden confirmación y quedan auditados. Una ruta del panel que el rol no ve lleva a la primera página permitida y ahora dice por qué. | Bien (corregido en este PR): aviso "Esa página no está en tu rol" al redirigir. |
| 4 | Consistencia y estándares | Un solo sistema de color por decisión (verde/rojo/ámbar) en scanner, panel y credencial; iconos SVG coherentes en el panel (antes, emojis). | Bien |
| 5 | Prevención de errores | Doble lectura del mismo QR bloqueada 2 s; modo Entrada+Salida pregunta la dirección; la plantilla de la credencial se valida campo a campo antes de guardar; el formulario de inscripción no pierde lo escrito al fallar. | Bien |
| 6 | Reconocer antes que recordar | El scanner muestra la foto y el rol: el voluntario compara cara con cara. El panel pone la zona por nombre, no por código. | Bien |
| 7 | Flexibilidad y eficiencia | Ingreso manual por ID corto con dígito verificador; atajos de la demo (1–4). No hay atajos de teclado en el panel. | Mejorable (baja) |
| 8 | Diseño estético y minimalista | Resultado con una sola idea por pantalla; tablas del panel sin columnas que no se usan; la privacidad por rol cabe en una tabla corta. | Bien |
| 9 | Reconocer y recuperarse de errores | Errores en español con qué hacer: "No encuentro el computador central. Revisa la dirección y la Wi-Fi de staff." La vista previa de la credencial dice qué campo falla. | Bien |
| 10 | Ayuda y documentación | Manuales por rol ([60-MANUALES-POR-ROL.md](60-MANUALES-POR-ROL.md)), runbook del día D y, en el login de la demo, con qué usuario entrar. No hay ayuda contextual dentro del panel. | Mejorable (media): un enlace "¿Cómo se usa esta página?" por página al manual. |

## 2. Accesibilidad (WCAG 2.2 AA)

| Criterio | Estado | Evidencia |
|---|---|---|
| Contraste (1.4.3) | Cumple en verde, rojo y ámbar del scanner tras oscurecer los degradados del PR #1 | axe en `tc-049` (resultado verde y rojo) |
| Foco visible (2.4.7, 2.4.11) | Cumple: `:focus-visible` en scanner y panel | Recorrido con teclado |
| Teclado (2.1.1) | Panel y formulario operables con teclado; el menú por fila es un `<details>` nativo | Recorrido con teclado |
| Etiquetas (1.3.1, 4.1.2) | Selects de privacidad por rol con `aria-label` por rol; pastilla del dispositivo con texto para lector de pantalla | Código y axe |
| Movimiento reducido (2.3.3) | Las transiciones se apagan con `prefers-reduced-motion` | `styles.css` de scanner y panel |
| Tamaño de objetivos (2.5.8) | Scanner ≥ 48 px; panel ≥ 24 px | `tc-049` mide los botones del resultado |
| No depender solo del color (1.4.1) | Cada decisión lleva icono, título, sonido y vibración además del color | `Result.tsx`, `lib/tones.ts` |
| Pendiente | Lector de pantalla real (VoiceOver/TalkBack) sobre el scanner | Por hacer en la prueba con usuarios |

## 3. Guion de prueba con 5 voluntarios

**Perfil:** voluntarios de clubes que nunca usaron Tatami Pass (como los del día D). **Lugar:** mesa con un celular Android de gama media y un portátil con el host de demo (`npm run demo`). **Moderador:** lee el guion sin ayudar; anota tiempo, errores y frases textuales.

Capacitación previa: hasta 15 minutos con el manual del Control de entradas (meta O7). Luego, sin ayuda:

| # | Tarea (lo que se le dice) | Criterio de éxito | Tiempo esperado |
|---|---|---|---|
| 1 | "Empieza tu turno en la puerta de Calentamiento." | Ingresa el PIN y llega a la pantalla de escaneo con la zona correcta | ≤ 60 s |
| 2 | "Deja entrar a esta persona." (QR válido) | Compara la foto, deja pasar y vuelve a escanear | ≤ 10 s por persona (O1) |
| 3 | "Esta persona dice que ya entró y salió." (anti-passback) | Explica el motivo que muestra la pantalla y no la deja pasar | ≤ 30 s |
| 4 | "Su QR no se lee." (ingreso manual) | Busca por ID corto o nombre, elige un motivo y la deja pasar | ≤ 90 s |
| 5 | "Termina tu turno." | Cierra el turno y ve el resumen | ≤ 60 s |

**Al terminar:** cuestionario SUS (10 preguntas, escala 1–5, en español) y dos preguntas abiertas: "¿Qué te frenó?" y "¿Qué le dirías a otro voluntario antes de empezar?".

**Registro por participante:** tarea, éxito (sí / con ayuda / no), tiempo, errores, cita textual. **Resultado esperado del informe:** % de tareas sin ayuda (meta ≥ 90 %), tiempo de capacitación (meta ≤ 15 min) y SUS promedio. Resultados: **por medir** (antes del simulacro D−7).
