**Proyecto:** mikogym: seguimiento de entrenamiento en gimnasio para la familia, bifurcación web no comercial de openGym (parte de la familia de aplicaciones "Miko")

**Cliente y responsable del producto:** Martin Perez

**Responsable del documento:** Martin Perez, redactado con Claude (Sonnet 5.5)

**Versión y fecha:** 0.4 / 2026-11-27

**Fecha de corte y versión del sistema:** 2026-11-26 / andamiaje de la fase P0 (sin requisitos funcionales implementados); upstream openGym `e4a68a94c42a3c17cbd560d66ce2e46a7048ab99`

**Estado documental:** Versión 0.4 aprobada por el responsable (2026-11-27; la 0.2 se aprobó el 2026-11-26 junto con el plan de implementación, secciones 1 a 17); línea base 1.0 tras la entrega de CU-001

> Nota de idioma: este SRS está en español profesional neutro (es de cara a las personas interesadas). ADR, CONTEXT.md y `docs/research/*` están en inglés. Los identificadores (OBJ, NEC, PROC, CU, RF, CA, RNF, INT, PD) siguen la plantilla. El contrato verificado de upstream, con referencias archivo:línea, está en `docs/research/opengym-api-contract.md`.

## Control de versiones

| **Versión y fecha** | **Cambio** | **Autor y aprobación** |
|----|----|----|
| 0.1 / 2026-11-26 | Alcance, objetivos, necesidades, glosario, CU-001, RF-001..RF-010, RNF-001..RNF-011, INT-001..INT-006, decisiones pendientes PD-01..PD-05 | Claude (borrador) / decisiones de producto y arquitectura aprobadas por el responsable el 2026-11-26; este documento pendiente de aprobación |
| 0.1 / 2026-11-26 | Aprobación del documento y de los ADR 0001-0009; PD-03 resuelto: bucket privado, `/exercise-media/*` valida la sesión y redirige a una URL firmada de corta duración | Martin Perez (aprobado en sesión, 2026-11-26) |
| 0.2 / 2026-11-26 | Reconciliación con el plan de implementación (decisiones D1 a D15 y rondas de revisión 1 a 3): CA-008 sin `nonce` (Supabase es dueño del intercambio con Google); CA-052 con "Iniciar sesión con Google"; CA-054 sin nombres de caché del service worker; RNF-002 y RNF-008 con tope de 4,000,000 bytes (PD-01 resuelto); PD-03 enmendado a proxy del mismo origen con comprobación de sesión; reautenticación con `prompt=select_account`; modelo de datos 6.2 actualizado (`state` como texto, `rev` y `wid` en columnas, `name_key`, `auth_user_id`, `admitted_email`, `oidc_flows`, `keepalive`); nuevos CA-070 a CA-091 y RNF-012 (continuidad) | Claude (Sonnet 5.5) / aprobado por el responsable (Martin Perez) el 2026-11-26 |
| 0.3 / 2026-11-27 | CA-090 enmendado tras la revisión de implementación de P1 (JA-003/JB-003): un rechazo `group` revoca todas las sesiones de la identidad de Google, no solo las del correo rechazado | Claude (Opus 5.5) / aprobado por el responsable (Martin Perez) el 2026-11-27 |
| 0.4 / 2026-11-27 | CA-076 enmendado tras la revisión de implementación de P2 (F3): solo un 404 con código `user_not_found` cuenta como usuario ya inexistente; cualquier otro 404 o un tiempo de espera agotado responde 503 sin modificar nada | Claude (Opus 5.5) / aprobado por el responsable (Martin Perez) el 2026-11-27 |

# 1 Introducción

## 1 1 Alcance

**Propósito del sistema:** Dar a cuatro personas de una misma familia un registro de entrenamiento en español, con la experiencia de openGym sin cambios, alojado en la pila habitual a coste cero, de modo que sus datos estén a salvo y sincronizados entre los dispositivos de cada persona.

**Incluido en esta etapa:**
- Aplicación web/PWA (iPhone Safari como objetivo principal) que sirve el frontend de openGym fijado en el commit `e4a68a94`, compilado como SPA solo cliente.
- Inicio de sesión únicamente con Google, restringido a una lista de hasta 4 correos permitidos.
- Sincronización del estado del perfil entre dispositivos con el contrato de openGym (revisión, conflicto 409).
- Eliminación de la cuenta con reautenticación.
- Medios de ejercicios (13.108 archivos, 215 MB) servidos en `/exercise-media/*`.
- Marca mikogym, idioma por defecto español (`default_lang: es`; los demás idiomas incluidos en openGym se conservan), dominio `https://mikogym.indoorsolutions.cloud`.
- Licencia AGPL-3.0, repositorio público, enlace al código fuente dentro de la app y avisos de Gym visual.

**Fuera del alcance:**
- Panel de administración.
- Reloj y wearables (Garmin, Zepp, apps de reloj) y apps nativas (Capacitor iOS/Android).
- Notificaciones push.
- Feed de calendario.
- Entrenador con IA (coach).
- Integraciones y webhooks.
- Entrenadores y gimnasios (trainers).
- Comunidad y compartir.
- Tokens de API y MCP.
- Passkeys, contraseña, modo invitado, códigos de invitación y vinculación de dispositivos.
- Subida de medios propios y fotos de progreso (módulo desactivado).
- Uso comercial de cualquier tipo.

**Próxima entrega o MVP:** Esqueleto funcional (CU-001): iniciar sesión con Google y sincronizar el estado del perfil, con RF-001 a RF-005, RF-008 y RF-010. Luego RF-006, RF-007 y RF-009.

## 1 2 Objetivos

| **ID** | **Objetivo y medida de éxito** | **Responsable** |
|----|----|----|
| OBJ-001 | Registro de entrenamiento familiar en español. Medida: con `default_lang: es` la pantalla de inicio de sesión y la app se muestran en español en un dispositivo sin preferencia de idioma. | Martin Perez |
| OBJ-002 | Autoalojado en la pila habitual a coste cero. Medida: Vercel Hobby y Supabase gratuito, 0 USD al mes, sin dependencias de pago (RNF-001). | Martin Perez |
| OBJ-003 | Datos a salvo y sincronizados entre los dispositivos de cada persona. Medida: un entrenamiento registrado en un dispositivo aparece en otro del mismo perfil tras la siguiente consulta de revisión (30 s); ninguna escritura obsoleta pisa datos más nuevos (RF-005). | Martin Perez |
| OBJ-004 | Mantener la experiencia de openGym sin cambios. Medida: las pruebas del frontend de upstream (898 archivos) pasan en CI; los parches están numerados y documentados (ADR 0002). | Martin Perez |
| OBJ-005 | Cumplimiento legal. Medida: AGPL-3.0 con avisos de upstream, enlace al código fuente en la app, aviso de Gym visual conservado, uso no comercial (RNF-010). | Martin Perez |

## 1 3 Referencias y acuerdos existentes

| **Referencia** | **Ubicación y fecha** | **Qué respalda** |
|----|----|----|
| REF-001 | Aprobación del responsable del producto, 2026-11-26 (sesión de trabajo con Claude Code) | Alcance, nombre, dominio, decisiones de arquitectura ADR 0001..0009 |
| REF-002 | openGym, commit `e4a68a94c42a3c17cbd560d66ce2e46a7048ab99` (AGPL-3.0) | Código y pruebas de upstream |
| REF-003 | Proyecto hermano mikotareas (`/Users/bl00d/indoor-solutions/mikotareas`, ADR 0004, 0008, 0009, 0011) | Pila, sesiones propias, pirámide de pruebas |
| REF-004 | `docs/research/opengym-api-contract.md` | Contrato de API verificado con archivo:línea |
| REF-005 | `NOTICE.md` de upstream, línea 61 | Licencia de los medios de Gym visual para una bifurcación no comercial |
| REF-006 | `brand/` (icono, marca y mascota aprobados; paleta de openGym conservada) | Marca (RF-008) |

## 1 4 Restricciones y supuestos

**Restricciones confirmadas:**
- Aplicación web/PWA; sin Capacitor, Garmin, Zepp ni apps de reloj.
- Pila: pnpm workspaces, Next 16 (App Router, React 19), Supabase Postgres (acceso solo desde servidor), Vercel Hobby, Vitest y Playwright WebKit iPhone. TDD estricto: los nombres de prueba llevan el id CA.
- Máximo 4 personas; uso no comercial.
- El frontend de upstream no se reescribe: solo parches numerados.
- Toda mutación falla en cerrado: si falla una precondición no se modifica nada, y la comprobación atómica dentro de la transacción es la autoridad.

**Supuestos por validar:**
- El límite de tamaño del cuerpo de petición de Vercel permite el documento de estado de openGym (PD-01).
- Los límites gratuitos de Supabase Storage admiten 215 MB y 13.108 archivos (PD-04).
- Todas las llamadas del SPA a funciones desactivadas quedan sin ejecutarse con la configuración mínima (se comprobará con una traza de red en pruebas, RF-003).

# 2 Dominio del problema

## 2 1 Introducción al dominio del problema

**Proceso actual:** openGym es un seguimiento de entrenamiento de código abierto pensado para autoalojarse con un servidor Node de un solo proceso y archivos en disco (`api/server.js`), que no encaja en funciones serverless.

**Dificultades actuales:** el servidor de upstream no sirve en Vercel; su inicio de sesión (passkeys, contraseña, invitado) es más amplio de lo que necesita una familia; la interfaz está en inglés por defecto.

**Mejora esperada:** la misma app, con un backend propio sobre Supabase y Vercel que cumple el contrato que el SPA ya usa, acceso solo con Google para cuatro personas y español por defecto.

## 2 2 Glosario de términos

| **Término** | **Definición acordada** |
|----|----|
| Perfil | Cuenta de una persona de la familia: id de 16 caracteres, nombre, sujeto de Google. Tiene exactamente un estado. |
| Estado del perfil | Documento JSON único con todos los datos de entrenamiento del perfil (entrenamientos, rutinas, ajustes), guardado como una fila. |
| Revisión (rev) | Contador de escrituras del estado, propiedad del servidor. El cliente lo devuelve como `baseRev` y una escritura obsoleta se rechaza. |
| Sesión | Token opaco propio de la app (32 bytes aleatorios; solo se guarda su hash SHA-256) en la cookie `gymsid` y revalidado en cada petición. |
| Lista de correos permitidos | Hasta 4 correos de la familia (variable `ALLOWED_EMAILS`) que pueden iniciar sesión. |
| SPA de openGym | Frontend de upstream incluido en el repositorio y compilado solo para cliente. |
| Upstream | Proyecto openGym en el commit fijado `e4a68a94`. Se actualiza solo por reincorporación manual. |
| Sujeto de Google | Identificador estable de la cuenta de Google (`sub`); identifica al perfil, el correo solo concede admisión. |
| Reautenticación | Nuevo inicio de sesión con Google (`prompt=select_account`, el mismo sujeto) en los últimos 5 minutos, exigido antes de eliminar la cuenta. Demuestra que el navegador aún completa un inicio de sesión de Google como ese sujeto; no exige reescribir la contraseña. |
| Medios de ejercicios | Imágenes (`still/*.webp`) y clips (`clip/*.mp4`) de Gym visual, máximo 180 px, sin modificar. |
| Parche | Desviación numerada y documentada del código de upstream (`vendor/PATCHES.md`). |

# 3 Necesidades de negocio

## 3 1 Objetivos y necesidades de clientes y usuarios

**NEC-001:** Usar un registro de entrenamiento completo en español desde el iPhone / persona de la familia / OBJ-001, OBJ-004 / REF-001 / alta.

**NEC-002:** Entrar sin crear ni recordar contraseñas, solo con la cuenta de Google / persona de la familia / OBJ-003 / REF-001 / alta.

**NEC-003:** Que solo la familia pueda entrar y que los datos de cada persona sean suyos / familia / OBJ-003 / REF-001 / alta.

**NEC-004:** Ver el mismo historial en todos los dispositivos sin perder datos cuando dos dispositivos escriben / persona de la familia / OBJ-003 / REF-001 / alta.

**NEC-005:** Mantenerlo gratis y fácil de operar / responsable del producto / OBJ-002 / REF-001 / media.

**NEC-006:** Cumplir la licencia AGPL y las condiciones de los medios de Gym visual / responsable del producto / OBJ-005 / REF-005 / alta.

**NEC-007:** Poder borrar la propia cuenta y todos sus datos / persona de la familia / OBJ-003, OBJ-005 / REF-001 / media.

## 3 2 Actores del negocio y del sistema

| **Actor o rol** | **Necesidad y acciones permitidas** | **Límites de acceso** |
|----|----|----|
| Persona de la familia | Iniciar sesión con Google, registrar y sincronizar entrenamientos, cerrar sesión, eliminar su cuenta | Solo su perfil y su estado; correo en la lista permitida |
| Persona no autorizada | Ninguna | Rechazada tras el paso por Google; sin sesión ni datos |
| Operador | Desplegar, configurar `ALLOWED_EMAILS` y secretos, subir los medios | Variables de entorno de Vercel; no hay panel de administración |

## 3 3 Procesos de negocio

**PROC-001 y nombre:** Entrar y mantener los datos al día.

**Inicio y participantes:** La persona abre `https://mikogym.indoorsolutions.cloud` / persona de la familia, sistema.

**Flujo actual y flujo esperado:** Hoy no existe. Esperado: iniciar sesión con Google, el SPA carga el estado, cada cambio se sube con retardo de 1,5 s y cada 30 s se consulta la revisión para traer cambios de otros dispositivos.

**Reglas y resultado:** Solo correos permitidos; una escritura basada en una revisión obsoleta se rechaza sin modificar nada y el cliente fusiona y reintenta.

# 4 Casos de uso del sistema

## 4 1 Ficha de caso de uso

**ID y nombre:** CU-001 / Iniciar sesión con Google y sincronizar el estado del perfil (esqueleto funcional)

**Objetivo y actor principal:** Entrar de forma segura y tener el estado del perfil guardado y sincronizado / persona de la familia

**Precondiciones:** Su correo de Google verificado está en la lista de correos permitidos.

**Disparador:** Abre la URL de la aplicación.

**Flujo principal:** 1. El SPA consulta `GET /api/config`; con `signed_in:false` omite `/api/me` y muestra solo "Iniciar sesión con Google" (RF-003, RF-008).\
2. La persona pulsa el botón; el SPA va a `GET /api/oidc/start`, que redirige a Google con PKCE (RF-001).\
3. Google devuelve a `GET /api/oidc/callback`; el sistema valida el estado, intercambia el código, comprueba la lista permitida, crea el perfil si es el primer inicio (RF-004) y emite la cookie de sesión (RF-002).\
4. El sistema redirige a `/?oidc=signed-in#/`; el SPA llama a `GET /api/me` (RF-004).\
5. El SPA llama a `GET /api/data` (nuevo perfil: `{state:null, rev:0}`) y sube cambios con `PUT /api/data` y `baseRev`; consulta `GET /api/data/rev` cada 30 s (RF-005).

**Alternativas y errores:** Correo no permitido o no verificado: redirige a `/?oidc-error=group#/`, sin sesión, y se elimina el usuario de Supabase Auth (RF-001). Cancelación en Google: `oidc-error=cancelled`. Estado desconocido o cookie de flujo ausente: `oidc-error=state`. Sesión caducada o revocada: 401 y vuelta al inicio de sesión. Escritura con revisión obsoleta: 409 con el estado actual, sin cambios (RF-005).

**Postcondiciones:** Existe un perfil ligado al sujeto de Google, una sesión activa (solo su hash en base de datos) y, tras la primera escritura, un estado con revisión >= 1.

**Reglas y requisitos vinculados:** NEC-002, NEC-003, NEC-004 / RF-001, RF-002, RF-003, RF-004, RF-005, RF-008, RF-010 / RNF-005, RNF-006, RNF-007.

**Situación actual:** No existe (proyecto nuevo). Upstream implementa este flujo con su propio servidor (REF-004); su comportamiento es evidencia del contrato, no aprobación.

## 4 2 Diagramas y prototipos

Marca aprobada: `brand/mikogym-icon.svg`, `brand/mikogym-mark.svg`, `brand/mikogym-mascot.svg` (v. 2026-11-26, aprobada). Sin diagramas adicionales en 0.1; flujo OIDC en `docs/research/opengym-api-contract.md` sección 4.

## 4 3 Decisiones pendientes

| **Pregunta** | **Responsable y fecha** | **Impacto si no se resuelve** |
|----|----|----|
| PD-01: RESUELTO (2026-11-26): las funciones de Vercel limitan el cuerpo de petición y de respuesta a 4,5 MB; el tope de `PUT /api/data` pasa a 4,000,000 bytes (RNF-002, RNF-008) y el SPA ya avisa ante un 413 (`useStore.js:923`). | Martin Perez, aprobado 2026-11-26 | — |
| PD-02: Lista de los 4 correos permitidos. Es configuración (`ALLOWED_EMAILS`), se facilita en el despliegue y no se guarda en el repositorio. | Martin Perez, al desplegar | No se puede iniciar sesión en producción (RF-001) |
| PD-03: RESUELTO (2026-11-26; enmendado en 0.2): bucket privado; `/exercise-media/*` es un proxy del mismo origen que valida la sesión de la app y transmite el archivo desde Storage (con `Range`), sin URL pública ni enlazable y sin CDN (respeta `NOTICE.md` líneas 59-60); así la caché del service worker del SPA sigue sirviendo los medios sin conexión. | Martin Perez, aprobado 2026-11-26 | — |
| PD-04: Límites de almacenamiento y de transferencia de Supabase gratuito frente a 215 MB y 13.108 archivos. No verificado. | Martin Perez, antes de RF-009 | RF-009 o RNF-001 podrían no cumplirse |
| PD-05: URL del repositorio público que enlazará el parche P4 (código fuente). | Martin Perez, antes de RF-008 | RF-008 CA-056 no verificable; riesgo AGPL |

# 5 Requisitos funcionales

## 5 1 Ficha de requisito funcional

**ID y módulo:** RF-001 / Autenticación

**Descripción:** El sistema deberá permitir iniciar sesión únicamente con Google a las personas cuyo correo verificado esté en la lista de correos permitidos, y rechazar a cualquier otra sin dejar sesión.

**Origen y propósito:** NEC-002 / NEC-003 / OBJ-003 / CU-001

**Entradas y validaciones:** `GET /api/oidc/start?mode=web|reauth` (otro valor: 400 `unknown mode`). Flujo de código con PKCE S256 que atiende Supabase Auth (dueño del intercambio con Google), `state` propio de la aplicación y cookie de flujo `__Host-gymoidc` (`gymoidc` en http), HttpOnly, SameSite=Lax, Max-Age 600. El correo debe estar verificado y coincidir sin distinguir mayúsculas con la lista. La identidad es el sujeto de Google.

**Reglas y permisos:** Sin contraseñas, passkeys ni otro proveedor. Supabase Auth solo participa en el intercambio PKCE; la identidad se lee de la identidad `google` (`identity_data`), no de `user_metadata`.

**Salidas y errores:** Éxito: 302 a `/?oidc=signed-in#/`. Fallo: 302 a `/?oidc-error=<código>#/` con `group` (no permitido o no verificado), `cancelled`, `state`, `token`, `throttled` o `provider`. Respuestas con `Cache-Control: no-store`.

**Criterios de aceptación:**
- CA-001: Dado un correo verificado de la lista, cuando completa el inicio de sesión de Google, entonces recibe 302 a `/?oidc=signed-in#/` y la cookie de sesión.
- CA-002: Dado un correo que no está en la lista, cuando completa el inicio de sesión de Google, entonces recibe 302 a `/?oidc-error=group#/`, no se emite cookie de sesión, no se crea fila en `app_sessions` ni perfil, y el usuario de Supabase Auth queda eliminado.
- CA-003: Dado el correo de la lista con otra capitalización, cuando inicia sesión, entonces es admitido.
- CA-004: Dado un correo de la lista que Google no marca como verificado, cuando inicia sesión, entonces es denegado como en CA-002.
- CA-005: Dado un perfil existente cuyo sujeto de Google vuelve con un correo distinto pero aún permitido, cuando inicia sesión, entonces entra en el mismo perfil (no se crea otro).
- CA-006: Dada una devolución con `state` desconocido, usado o caducado, o sin la cookie de flujo correcta, cuando llega a `/api/oidc/callback`, entonces recibe 302 a `/?oidc-error=state#/` sin sesión.
- CA-007: Dada una devolución de Google con `error=access_denied`, cuando llega al callback, entonces recibe `oidc-error=cancelled`.
- CA-008: Dada una petición a `/api/oidc/start`, cuando se atiende, entonces responde 302 a la URL de autorización de Supabase con `code_challenge_method=S256` (sin distinguir mayúsculas), el `state` propio de la aplicación y la cookie de flujo con los atributos indicados.
- CA-009: Dado `mode` distinto de `web` y `reauth`, cuando se llama a `/api/oidc/start`, entonces responde 400 `{error:'unknown mode'}`.
- CA-073: Dadas más de 30 peticiones a `/api/oidc/start` en 60 s desde una misma dirección de cliente (los flujos ya consumidos también cuentan), cuando llega la siguiente, entonces responde 302 a `/?oidc-error=throttled#/` y otra dirección no queda limitada; en Vercel la dirección es solo el primer salto de `x-vercel-forwarded-for` y solo se guarda su hash.
- CA-078: Dada una devolución con `error=access_denied` y un `state` ausente o desconocido, cuando llega a `/api/oidc/callback`, entonces recibe `oidc-error=state` porque el flujo se reclama antes de leer `error`.
- CA-079: Dado un fallo del proveedor al iniciar el flujo, cuando se llama a `/api/oidc/start`, entonces responde 302 a `/?oidc-error=provider#/`.
- CA-080: Dado un fallo en el intercambio del código con el proveedor, cuando llega a `/api/oidc/callback`, entonces recibe `oidc-error=token` sin sesión.
- CA-088: Dadas direcciones de cliente IPv4 mapeadas en IPv6 o direcciones IPv6, cuando se aplica el límite, entonces la IPv4 mapeada cuenta como su IPv4, las IPv6 del mismo /64 comparten cubo y un valor malformado cuenta como `unknown` sin lanzar error.
- CA-089: Dada una avalancha de flujos desde muchas direcciones, cuando una dirección nueva inicia sesión, entonces nunca se le rechaza por tabla llena: se podan los flujos caducados y los usados hace más de 60 s y, por encima de 5,000 filas sin caducar, se expulsan solo filas no usadas de las direcciones con más filas.

**Prioridad y entrega:** Alta / CU-001 / MVP

**Estado de implementación:** Implementado en P1 (local, sin desplegar; commits a5cd45f..b6e2b7f)

**Estado de verificación y aceptación:** Probado en local (integración y e2e, `dod-evidence.sh` en verde) / aceptación pendiente del smoke T5.3

**Evidencia y tarea:** Ninguna todavía. Contrato: `opengym-api-contract.md` sección 4.

---

**ID y módulo:** RF-002 / Ciclo de vida de la sesión

**Descripción:** El sistema deberá mantener una sesión propia opaca y revalidada en cada petición, y permitir cerrarla en un dispositivo o en todos.

**Origen y propósito:** NEC-003 / OBJ-003 / CU-001

**Entradas y validaciones:** Cookie `__Host-gymsid` (https) o `gymsid` (http de desarrollo): `Path=/; Max-Age=7776000 (90 días); HttpOnly; Secure; SameSite=Lax`. Token de 32 bytes aleatorios; solo se guarda su hash SHA-256 en `app_sessions`. Dos valores distintos bajo el mismo nombre de cookie se tratan como no autenticado.

**Reglas y permisos:** Cada petición comprueba que la sesión existe, no ha caducado ni está revocada y que el perfil existe. `POST /api/logout` y `POST /api/logout/all` siguen la regla de CSRF (RF-010).

**Salidas y errores:** `POST /api/logout`: 200 `{ok:true}` con cookies de borrado (también sin sesión). `POST /api/logout/all`: 401 `{error:'not signed in'}` sin sesión; si no, revoca todas las sesiones del perfil y responde 200 `{ok:true}` con borrado de cookie.

**Criterios de aceptación:**
- CA-010: Dada una sesión recién creada, cuando se inspecciona la cookie, entonces cumple los atributos indicados y `app_sessions` contiene solo el hash, nunca el token.
- CA-011: Dada una sesión revocada o caducada, cuando se hace cualquier petición autenticada, entonces responde 401 `{error:'not signed in'}`.
- CA-012: Dado un perfil eliminado, cuando llega una petición con su cookie, entonces responde 401.
- CA-013: Dada una sesión válida, cuando llama a `POST /api/logout`, entonces responde 200 `{ok:true}`, borra las cookies y la sesión deja de valer.
- CA-014: Dado un perfil con varias sesiones, cuando una llama a `POST /api/logout/all`, entonces todas quedan revocadas y responde 200 `{ok:true}`.
- CA-015: Dadas dos cookies con el mismo nombre y valores distintos, cuando llega la petición, entonces se trata como no autenticada.
- CA-016: Dada una instalación en http de desarrollo, cuando se emite la sesión, entonces la cookie se llama `gymsid` sin atributo Secure.
- CA-071: Dada una sesión cuyo correo admitido ya no está en la lista de correos permitidos, cuando se llama a `/api/me`, `/api/data` o `/api/data/rev`, entonces responde 401 `{error:'not signed in'}` y `/api/config` responde `signed_in:false`; la lista se comprueba en cada petición y quitar un correo exige redesplegar tras cambiar `ALLOWED_EMAILS`.
- CA-090: Dado un correo rechazado como `group`, o una sesión descartada porque su correo salió de la lista, cuando se vuelve a añadir ese correo, entonces las sesiones de ese correo siguen revocadas (`revoked_at`) y no reviven; dado un rechazo `group` en el inicio de sesión de una identidad de Google (el mismo `sub`), cuando esa identidad tiene sesiones vivas admitidas con otro correo aún permitido, entonces esas sesiones también se revocan, porque la identidad es la unidad de revocación; dada una sesión descartada por la verificación por petición, cuando se ejecuta el barrido, entonces solo se revocan las sesiones de correos no listados (CA-005).

**Prioridad y entrega:** Alta / CU-001 / MVP

**Estado de implementación:** Implementado en P1 (local, sin desplegar; commits a5cd45f..b6e2b7f)

**Estado de verificación y aceptación:** Probado en local (integración y e2e, `dod-evidence.sh` en verde) / aceptación pendiente del smoke T5.3

**Evidencia y tarea:** Ninguna todavía. Contrato: `opengym-api-contract.md` sección 2.

---

**ID y módulo:** RF-003 / Configuración pública

**Descripción:** El sistema deberá exponer `GET /api/config` con la configuración mínima que activa solo el inicio de sesión con Google.

**Origen y propósito:** NEC-001 / NEC-002 / OBJ-001 / CU-001

**Entradas y validaciones:** Sin autenticación. El SPA lo lee una vez por carga (`useStore`, frontend/src/store/useStore.js:1774).

**Reglas y permisos:** Una clave ausente significa función desactivada: nunca se envían `media`, `coach`, `shared`, `integrations`, `trainers`, `api_tokens` ni `mcp`.

**Salidas y errores:** 200 `{allow_guest:false, signed_in:<bool>, oidc:{label:'Google', only:true}, default_lang:'es'}`. `signed_in` es verdadero solo si `/api/me` aceptaría la cookie.

**Criterios de aceptación:**
- CA-017: Dada una petición sin sesión, cuando se llama a `/api/config`, entonces devuelve exactamente las cuatro claves indicadas con `signed_in:false`.
- CA-018: Dada una sesión válida, cuando se llama a `/api/config`, entonces `signed_in` es `true` y no aparece ninguna clave de función desactivada.
- CA-019: Dada la configuración mínima, cuando el SPA arranca y la persona usa la app con sesión, entonces la traza de red no contiene llamadas a `/api/coach`, `/api/integrations`, `/api/sharing`, `/api/trainer`, `/api/tokens`, `/api/calendar` ni `/api/media`.
- CA-020: Dado `POST /api/activity`, cuando el servidor responde 404, entonces el SPA no muestra error (llamada con `.catch` silencioso).
- CA-081: Dada una petición a `GET /api/health`, cuando se atiende, entonces responde 200 `{ok:true}` sin requerir sesión.
- CA-083: Dada una ruta de `/api` que no existe, cuando se llama con cualquier método, entonces responde 404 `{error:'not found'}` con `Cache-Control: no-store`.

**Prioridad y entrega:** Alta / CU-001 / MVP

**Estado de implementación:** Implementado en P1 (local, sin desplegar; commits a5cd45f..b6e2b7f)

**Estado de verificación y aceptación:** Probado en local (integración y e2e, `dod-evidence.sh` en verde) / aceptación pendiente del smoke T5.3

**Evidencia y tarea:** Ninguna todavía. Contrato: `opengym-api-contract.md` sección 3. Por confirmar: que ninguna llamada a funciones desactivadas se ejecute (CA-019).

---

**ID y módulo:** RF-004 / Identidad y creación del perfil

**Descripción:** El sistema deberá informar de la persona autenticada y crear su perfil en el primer inicio de sesión.

**Origen y propósito:** NEC-002 / OBJ-003 / CU-001

**Entradas y validaciones:** `GET /api/me`. Nombre inicial: primero no vacío de `name`, `preferred_username`, `nickname`, parte local del correo; si no hay, `Lifter`; sin caracteres de control; máximo 36 caracteres; en colisión (comparación sin mayúsculas ni acentos) se añade ` 2`, ` 3`, etc.

**Reglas y permisos:** Id del perfil: 16 caracteres base64url aleatorios (12 bytes). `admin` siempre `false`.

**Salidas y errores:** Sin sesión: 401 `{error:'not signed in'}`. Con sesión: 200 `{user:{id, name, admin:false, oidc:true}}`.

**Criterios de aceptación:**
- CA-021: Dada una petición sin sesión, cuando se llama a `/api/me`, entonces responde 401 `{error:'not signed in'}`.
- CA-022: Dada una sesión válida, cuando se llama a `/api/me`, entonces responde 200 con `user.id`, `user.name`, `admin:false` y `oidc:true`.
- CA-023: Dado un primer inicio de sesión, cuando se crea el perfil, entonces su id tiene 16 caracteres base64url y su nombre sale de la cadena `name`, `preferred_username`, `nickname`, parte local del correo, `Lifter`.
- CA-024: Dado un nombre ya usado por otro perfil, cuando se crea el perfil, entonces recibe el sufijo ` 2` (luego ` 3`).
- CA-025: Dado un nombre con caracteres de control o de más de 36 caracteres, cuando se crea el perfil, entonces los controles se eliminan y el nombre se recorta a 36.
- CA-026: Dado un inicio de sesión repetido del mismo sujeto, cuando se completa, entonces no se crea un perfil nuevo.

**Prioridad y entrega:** Alta / CU-001 / MVP

**Estado de implementación:** Implementado en P1 (local, sin desplegar; commits a5cd45f..b6e2b7f)

**Estado de verificación y aceptación:** Probado en local (integración y e2e, `dod-evidence.sh` en verde) / aceptación pendiente del smoke T5.3

**Evidencia y tarea:** Ninguna todavía. Contrato: sección 4 (primer inicio y nombre).

---

**ID y módulo:** RF-005 / Sincronización del estado del perfil

**Descripción:** El sistema deberá guardar y servir un único estado por perfil con el contrato de openGym, y rechazar sin modificar nada toda escritura basada en una revisión obsoleta.

**Origen y propósito:** NEC-004 / OBJ-003 / CU-001

**Entradas y validaciones:** `GET /api/data`, `GET /api/data/rev`, `PUT /api/data` con cuerpo `{state, baseRev?, baseWid?, stamped?}`. Cuerpo JSON con `Content-Type: application/json`. `state` debe ser objeto; si solo trae `_rev`/`_ts`: 400 `state required`. `workouts` y `routines` deben ser arreglo o `null`, si no: 400 `invalid state`. Las entradas que no sean objetos se descartan. Límite de cuerpo 4,000,000 bytes: 413 `body too large` (RNF-008, PD-01 resuelto).

**Reglas y permisos:** Solo el propio perfil. Comparación y escritura en una sola transacción con bloqueo de fila; la precomprobación es solo orientativa. El servidor es dueño de `_rev` (= actual + 1; actual + 2 si `stampPut` repuso contenido a un escritor sin sellos), `_wid` (8 bytes aleatorios en hex), `_wids` (antecesores, máximo 50), elimina `state.active` y mantiene `resetAt` monótono con `resetIds`. Se reutiliza sin cambios `stampPut` de `api/sync-stamps.js`.

**Salidas y errores:** `GET /api/data`: 401, 503 `state unreadable`, o 200 `{state|null, rev}` (nuevo perfil `{state:null, rev:0}`; sin `_unstamped` ni `_prior`). `GET /api/data/rev`: 401 o 200 `{rev, wid?}`. `PUT`: 401; 400; 409 `{error:'conflict', rev, state}` con cero mutación si `baseRev` != actual o `baseWid` != `_wid` almacenado; 200 `{ok:true, ts, rev, wid}`.

**Criterios de aceptación:**
- CA-027: Dado un perfil nuevo, cuando se llama a `GET /api/data`, entonces responde `{state:null, rev:0}`.
- CA-028: Dado un perfil sin sesión, cuando se llama a cualquiera de las tres rutas de datos, entonces responde 401.
- CA-029: Dado un estado válido sin `baseRev`, cuando se hace `PUT`, entonces responde 200 `{ok:true, ts, rev:1, wid}` y `GET` devuelve ese estado con `rev:1`.
- CA-030: Dado un `PUT` con `baseRev` igual al actual, cuando se completa, entonces `rev` aumenta en 1 y `_wid` cambia.
- CA-031: Dado un `PUT` con `baseRev` distinto del actual, cuando se llama, entonces responde 409 `{error:'conflict', rev, state}` con el estado actual y la fila queda idéntica (revisión, estado y `_wid` sin cambios).
- CA-032: Dado un `PUT` con `baseRev` correcto pero `baseWid` distinto del almacenado, cuando se llama, entonces responde 409 y no se modifica nada.
- CA-033: Dados dos `PUT` simultáneos con el mismo `baseRev`, cuando se ejecutan, entonces exactamente uno devuelve 200 y el otro 409, sin pérdida de la primera escritura.
- CA-034: Dado un cuerpo `{}` o `{_rev:5}` como `state`, cuando se hace `PUT`, entonces responde 400 `state required` y no cambia nada.
- CA-035: Dado `workouts` o `routines` que no son arreglo ni `null`, cuando se hace `PUT`, entonces responde 400 `invalid state`.
- CA-036: Dados elementos no objeto dentro de `workouts` o `routines`, cuando se hace `PUT`, entonces se descartan y el resto se guarda.
- CA-037: Dado un estado con `active`, cuando se guarda, entonces `active` no se almacena.
- CA-038: Dado un `resetAt` almacenado mayor que el enviado, cuando se guarda, entonces se conservan `resetAt` y `resetIds` almacenados.
- CA-039: Dados más de 50 escrituras, cuando se guarda, entonces `_wids` conserva solo los últimos 50 antecesores.
- CA-040: Dado un estado con `_unstamped` y `_prior` almacenados, cuando se sirve por `GET` o en un 409, entonces esas claves no aparecen.
- CA-041: Dado `stampPut` con contenido repuesto a un escritor sin sellos, cuando se guarda, entonces `_rev` almacenado es actual + 2 y la respuesta indica `rev` actual + 1.
- CA-072: Dado un `PUT` válido cuyo estado almacenado resultante (tras reposición y fusión) haría que la respuesta `{state, rev}` supere 4,000,000 bytes, cuando se llama, entonces responde 413 `body too large` y la fila queda idéntica.
- CA-074: Dados dos `PUT` simultáneos con `baseRev` 0 sobre un perfil sin estado, cuando se ejecutan, entonces exactamente uno responde 200 y el otro 409, sin pérdida de la primera escritura.
- CA-082: Dada una base de datos inaccesible, cuando se llama a una ruta de datos o de sesión, entonces responde 503 sin escrituras parciales.
- CA-086: Dada una consulta `GET /api/data/rev`, cuando se atiende, entonces solo lee `rev` y `wid` (nunca el texto del estado) y `wid` es siempre igual al `_wid` almacenado (nulo si el documento no tiene `_wid`).

**Prioridad y entrega:** Alta / CU-001 / MVP

**Estado de implementación:** Implementado en P1 (local, sin desplegar; commits a5cd45f..b6e2b7f)

**Estado de verificación y aceptación:** Probado en local (integración y e2e, `dod-evidence.sh` en verde) / aceptación pendiente del smoke T5.3

**Evidencia y tarea:** Ninguna todavía. Contrato: sección 3 (GET/PUT /api/data). Riesgo: PD-01.

---

**ID y módulo:** RF-006 / Eliminación de la cuenta

**Descripción:** El sistema deberá permitir a una persona eliminar su cuenta y todos sus datos, tras escribir su nombre y reautenticarse con Google.

**Origen y propósito:** NEC-007 / OBJ-003, OBJ-005 / CU-001

**Entradas y validaciones:** `POST /api/account/delete` con `{name, provider:true}`. El nombre debe ser igual al del perfil tras recortar espacios.

**Reglas y permisos:** Orden de comprobaciones: sesión, nombre, reautenticación. Reautenticación válida si hubo inicio de sesión con el proveedor en los últimos 5 minutos (`/api/oidc/start?mode=reauth`, `prompt=select_account` con PKCE nuevo, mismo sujeto, vuelve a `#/settings/account`). Google no ofrece una exigencia de contraseña nueva equivalente; esta comprobación es más débil que la de upstream (`max_age` y `auth_time`): demuestra que el navegador aún completa un inicio de sesión de Google como el mismo sujeto, no una nueva escritura de la contraseña.

**Salidas y errores:** 401 `not signed in`; 400 `{code:'confirm-name'}`; 403 `{code:'reauth-required'}` (el SPA inicia `mode=reauth`); 200 `{ok:true}` con borrado de cookie. Tras éxito se borran perfil, estado, sesiones y el usuario de Supabase Auth.

**Criterios de aceptación:**
- CA-042: Dado un nombre distinto del del perfil, cuando se llama, entonces responde 400 `{code:'confirm-name'}` y no se borra nada.
- CA-043: Dado un nombre correcto sin inicio de sesión del proveedor en los últimos 5 minutos, cuando se llama, entonces responde 403 `{code:'reauth-required'}` y no se borra nada.
- CA-044: Dado un nombre correcto y reautenticación vigente, cuando se llama, entonces responde 200 `{ok:true}`, borra cookie, perfil, estado, sesiones y usuario de Supabase Auth.
- CA-045: Dado `mode=reauth` con una cuenta de Google de otro sujeto, cuando vuelve al callback, entonces recibe `oidc-error=wrong-account#/settings/account` y no se actualiza la marca de reautenticación.
- CA-046: Dado `mode=reauth` sin sesión, cuando se llama a `/api/oidc/start`, entonces redirige con `oidc-error=link-expired`.
- CA-047: Dado `mode=reauth` correcto, cuando se completa, entonces redirige a `/?oidc=confirmed#/settings/account` con una cookie de sesión que lleva la marca de reautenticación nueva.
- CA-076: Dado un perfil cuyo usuario de Supabase Auth ya no existe (el administrador responde 404 con el código `user_not_found`), cuando se elimina la cuenta, entonces responde 200 y se borran las filas; cualquier otro error del administrador, incluido un 404 sin ese código o un tiempo de espera agotado, responde 503 sin modificar nada.
- CA-077: Dado `mode=reauth`, cuando vuelve al callback, entonces exige que la sesión siga vigente para el perfil del flujo y que el correo siga en la lista; tras cerrar todas las sesiones o quitar el correo se rechaza sin emitir sesión.
- CA-087: Dada una reautenticación, cuando vuelve al callback, entonces se admite la identidad reciente de Google (correo verificado en la lista) o no se emite sesión (`oidc-error=group#/settings/account`); la sesión nueva guarda como correo admitido el correo verificado reciente.

**Prioridad y entrega:** Media / CU-001 (extensión) / tras el MVP

**Estado de implementación:** Implementado en P2 (local, sin desplegar; commits eadd1ed..f7b64af)

**Estado de verificación y aceptación:** Probado en local (integración y e2e, `dod-evidence.sh` en verde) / aceptación pendiente del smoke T5.3 (incluye la reautenticación real con Google)

**Evidencia y tarea:** Ninguna todavía. Contrato: sección 3 (account/delete) y sección 4.

---

**ID y módulo:** RF-007 / Stub de passkeys y filas ocultas

**Descripción:** El sistema deberá responder al SPA lo mínimo que espera sobre passkeys, y el SPA deberá ocultar las filas cuyas rutas no existen.

**Origen y propósito:** OBJ-004 / CU-001

**Entradas y validaciones:** `GET /api/account/passkeys` con sesión.

**Reglas y permisos:** Sin passkeys, contraseña, vinculación de dispositivos ni emparejamiento de apps. Las demás rutas de `/api/account/*`, `/api/login/*`, `/api/register/*`, `/api/pair/*`, `/api/device-link/*`, `/api/watch/*`, `/api/oidc/link` y `/api/oidc/unlink` no existen (404).

**Salidas y errores:** 401 sin sesión; 200 `{passkeys:[], password:false, lastWayIn:true}` con sesión. La hoja de eliminar cuenta (`DeleteAccount.jsx:48`) depende de esta respuesta.

**Criterios de aceptación:**
- CA-048: Dada una sesión válida, cuando se llama a `GET /api/account/passkeys`, entonces responde 200 `{passkeys:[], password:false, lastWayIn:true}`.
- CA-049: Dada una petición sin sesión, cuando se llama a la misma ruta, entonces responde 401.
- CA-050: Dada la pantalla de ajustes de cuenta con sesión, cuando se muestra, entonces no aparecen las filas de passkeys, iniciar sesión con proveedor (vincular), código de dispositivo ni emparejar app.
- CA-051: Dada la ruta `/api/login/options`, cuando se llama, entonces responde 404.

**Prioridad y entrega:** Media / CU-001 / MVP (la parte del stub); parche P2 (ADR 0002)

**Estado de implementación:** Implementado en P2 en el servidor (CA-048, CA-049, CA-051; local, sin desplegar; commit 2c26b52) y en P3 en el SPA (CA-050: parches P2, P5 y P6 de `vendor/PATCHES.md`; commits b3e559d y 4f9c1d4)

**Estado de verificación y aceptación:** Probado en local (integración, unitarias y e2e sobre el servidor real) para CA-048, CA-049 y CA-051; CA-050 probado con `src/mikogym/settings-rows.test.jsx` (SPA) y `tests/e2e/branding.spec.ts` / aceptación pendiente del smoke T5.3

**Evidencia y tarea:** Ninguna todavía. Contrato: sección 3 y sección 5.

---

**ID y módulo:** RF-008 / SPA de openGym, marca y cumplimiento visible

**Descripción:** El sistema deberá servir el SPA de openGym con la marca mikogym, solo con inicio de sesión de Google, y mostrar el enlace al código fuente y los avisos de licencia.

**Origen y propósito:** NEC-001 / NEC-006 / OBJ-001, OBJ-004, OBJ-005 / CU-001

**Entradas y validaciones:** Next sirve el SPA con una ruta comodín (HashRouter, `base: './'`); toda ruta que no sea un archivo redirige a `/` (el SPA deduce su base de `location.pathname`, `frontend/src/lib/app-base.js`).

**Reglas y permisos:** Parches numerados (ADR 0002). Idioma por defecto español; los demás idiomas incluidos se conservan. Paleta de openGym conservada.

**Salidas y errores:** Pantalla de inicio con el botón "Iniciar sesión con Google" (texto de openGym en español, sin sustituir cadenas), sin botón de passkey ni de invitado.

**Criterios de aceptación:**
- CA-052: Dada la URL raíz, cuando se carga sin sesión, entonces se ve solo el botón "Iniciar sesión con Google" (sin passkey, contraseña, invitado ni "Admin? Use your passkey") y el texto en español.
- CA-053: Dada una ruta que no es un archivo (por ejemplo `/foo/bar`), cuando se pide, entonces responde 302 a `/`.
- CA-054: Dado el SPA cargado, cuando se inspecciona, entonces `<title>`, `apple-mobile-web-app-title` y `manifest.json` (name, short_name, iconos) dicen mikogym, con icono y `theme-color` `#0c0e12`.
- CA-055: Dado un dispositivo sin preferencia de idioma, cuando se carga la app, entonces el idioma es español (`default_lang: es`) y los demás idiomas siguen disponibles.
- CA-056: Dado Ajustes, cuando se muestra el pie, entonces incluye el enlace al repositorio mikogym (código fuente, PD-05), la atribución a Gym visual y el enlace a `NOTICE.md`.
- CA-057: Dado el conjunto de pruebas del frontend de upstream (898 archivos), cuando se ejecuta en CI, entonces pasa.
- CA-058: Dado el repositorio, cuando se revisa, entonces `LICENSE` (AGPL-3.0), `NOTICE.md` y los avisos de copyright de upstream están presentes.

**Prioridad y entrega:** Alta / CU-001 / MVP

**Estado de implementación:** Implementado en P3 (local, sin desplegar; commits b339a7b..3f67326): parches P0..P9 en `vendor/PATCHES.md` (ids únicos), todos tras `VITE_MIKOGYM=1`. El SPA no llama a rutas ausentes: sin página Zepp ni sondeo de `/api/watch/links` (P7a, P7b), y sin `/api/push/*` (sincronización al arrancar y temporizador de descanso) ni `/api/activity` (P8a, P8b, P8c) ni `/api/watch/*` al arrancar (relé de reloj, P9). La compilación falla si `VITE_SOURCE_URL` está vacío (oferta del código fuente AGPL, RNF-010). La notificación push queda fuera de v1: el interruptor y la página Recordatorios están ocultos (P5). La URL del código fuente (PD-05) usa por defecto `https://github.com/indoor-solutions/mikogym` (`scripts/build-spa.mjs`), pendiente de confirmación del responsable

**Estado de verificación y aceptación:** Probado en local: CA-052, CA-054, CA-055 y CA-056 con pruebas del SPA (`vendor/opengym/frontend/src/mikogym/*.test.*`), `tests/scripts/spa-brand.test.ts` sobre una compilación real y `tests/e2e/branding.spec.ts` en WebKit iPhone; CA-053 y CA-058 con sus pruebas previas; CA-057 con `pnpm test:spa` (907 archivos: 898 de upstream sin cambios más 9 de mikogym) / aceptación pendiente del smoke T5.3 y de PD-05

**Evidencia y tarea:** Ninguna todavía. Contrato: sección 5. Riesgo: PD-05.

---

**ID y módulo:** RF-009 / Medios de ejercicios

**Descripción:** El sistema deberá servir los medios de ejercicios sin modificar bajo `/exercise-media/still/*` y `/exercise-media/clip/*` desde un bucket de Supabase Storage.

**Origen y propósito:** NEC-001 / NEC-006 / OBJ-004, OBJ-005

**Entradas y validaciones:** Nombres `^\d{4,5}\.(webp|mp4)$`; 6.554 imágenes `.webp` en `still/` y 6.554 clips `.mp4` en `clip/` (13.108 archivos, 215 MB), máximo 180 px.

**Reglas y permisos:** Se suben sin modificar; no se usan fuera de la app ni con IA; el aviso de Gym visual permanece (RNF-010). Bucket privado servido por la app como proxy del mismo origen con comprobación de sesión y soporte de `Range` (PD-03 enmendado).

**Salidas y errores:** 200 con el tipo correcto (`image/webp`, `video/mp4`); 206 ante `Range`; 401 sin sesión; 404 si el archivo no existe o el nombre no coincide.

**Criterios de aceptación:**
- CA-059: Dado un nombre de imagen existente, cuando se pide `/exercise-media/still/<nombre>.webp`, entonces responde 200 `image/webp` con los mismos bytes que el original.
- CA-060: Dado un nombre de clip existente, cuando se pide `/exercise-media/clip/<nombre>.mp4`, entonces responde 200 `video/mp4` con los mismos bytes que el original.
- CA-061: Dado un nombre inexistente o fuera del patrón, cuando se pide, entonces responde 404.
- CA-062: Dado el bucket tras la carga, cuando se cuenta, entonces contiene 6.554 imágenes y 6.554 clips y la suma de verificación de cada archivo coincide con la del original.
- CA-070: Dada una petición a `/exercise-media/*` sin sesión válida, cuando se atiende, entonces responde 401 `{error:'not signed in'}` y no se entrega ningún byte del medio.
- CA-075: Dada una petición con cabecera `Range` a un clip, cuando se atiende, entonces responde 206 con `Content-Range` y los bytes exactos del tramo (416 si el rango no es satisfacible).

**Prioridad y entrega:** Media / tras el MVP

**Estado de implementación:** Implementado en P4 (local, sin desplegar; commits 561c385 y 7984c1b): `scripts/upload-media.mjs` crea el bucket privado `exercise-media` (solo `image/webp` y `video/mp4`), sube sin modificar (`upsert:false`, concurrencia 8, `cacheControl` 2592000, reanudable por tamaño y sha256) y termina con una verificación (conteos por prefijo y sha256 de cada archivo por descarga); rechaza un destino que no sea loopback salvo `--hosted`. `/exercise-media/{still,clip}/<nombre>` (`apps/web/modules/media`) es un proxy del mismo origen: 404 por nombre o tipo inválido, 401 sin sesión, 200 con `Cache-Control: private, max-age=2592000, immutable`, `Cross-Origin-Resource-Policy: same-origin` y `Accept-Ranges: bytes`, 206 y 416 para un solo `Range` (varios rangos: 200 completo), 503 ante caída de Storage (CA-082)

**Estado de verificación y aceptación:** Probado en local contra Supabase Storage local: CA-059, CA-060, CA-061, CA-070 y CA-075 (`tests/integration/media-route.int.test.ts`, `apps/web/modules/media/**/*.test.ts`, `tests/e2e/media.spec.ts` en WebKit iPhone con el service worker bloqueado: la imagen se muestra y el clip reproduce); CA-062 con un conjunto reducido (`tests/integration/media-bucket.int.test.ts`, `tests/scripts/upload-media.test.ts`) / pendiente: CA-062 con el conjunto real (13.108 archivos) contra el bucket alojado en P5 y PD-04 (límites del plan gratuito)

**Evidencia y tarea:** Commits 561c385 y 7984c1b; `dod-evidence.sh` en verde. Contrato: sección 6. Riesgos: PD-04.

---

**ID y módulo:** RF-010 / Protección CSRF de rutas que modifican

**Descripción:** El sistema deberá rechazar con 403 las peticiones que modifican datos (todo método salvo GET, HEAD y OPTIONS) cuando no provienen del propio origen.

**Origen y propósito:** NEC-003 / OBJ-003 / CU-001

**Entradas y validaciones:** Si existe `Sec-Fetch-Site`: se acepta solo `same-origin` o `none`. Si no existe y tampoco hay `Origin`: se acepta (curl, scripts; igual que upstream). Si hay `Origin`: debe ser igual a `ORIGIN` ignorando barras finales. Cuerpos no vacíos exigen `Content-Type: application/json` (415) y JSON objeto válido (400 `invalid json`).

**Reglas y permisos:** Se aplica a `PUT /api/data`, `POST /api/logout`, `POST /api/logout/all`, `POST /api/account/delete`, `POST /api/activity` y a cualquier otra ruta que modifique.

**Salidas y errores:** 403 `{error:'cross-origin request refused', code:'origin-mismatch', expected:<ORIGIN>}`, sin ejecutar el manejador.

**Criterios de aceptación:**
- CA-063: Dado `Sec-Fetch-Site: cross-site`, cuando se hace `PUT /api/data`, entonces responde 403 con el código `origin-mismatch` y no cambia nada.
- CA-064: Dado `Sec-Fetch-Site: same-site`, cuando se hace `POST /api/logout`, entonces responde 403 y la sesión sigue vigente.
- CA-065: Dado `Sec-Fetch-Site: same-origin` o `none`, cuando se hace una petición que modifica, entonces se atiende.
- CA-066: Dado que no hay `Sec-Fetch-Site` y el `Origin` es distinto de `ORIGIN`, cuando se hace una petición que modifica, entonces responde 403.
- CA-067: Dado que no hay `Sec-Fetch-Site` ni `Origin`, cuando se hace una petición que modifica, entonces se atiende.
- CA-068: Dado un cuerpo con `Content-Type: text/plain`, cuando se hace `PUT /api/data`, entonces responde 415.
- CA-069: Dado un cuerpo mayor del límite, cuando se hace `PUT /api/data`, entonces responde 413 y no cambia nada.

**Prioridad y entrega:** Alta / CU-001 / MVP

**Estado de implementación:** Implementado en P1 (local, sin desplegar; commits a5cd45f..b6e2b7f)

**Estado de verificación y aceptación:** Probado en local (integración y e2e, `dod-evidence.sh` en verde) / aceptación pendiente del smoke T5.3

**Evidencia y tarea:** Ninguna todavía. Contrato: sección 1.

# 6 Requisitos no funcionales e interfaces

## 6 1 Requisitos no funcionales

| **ID y categoría** | **Condición y meta** | **Verificación** |
|----|----|----|
| RNF-001 Coste | Opera en Vercel Hobby y Supabase gratuito, mismo región, sin ninguna dependencia de pago; 0 USD al mes. | Revisión en cada entrega |
| RNF-002 Capacidad | Hasta 4 perfiles. El documento de estado de un perfil cabe en el tope de cuerpo de 4,000,000 bytes (PD-01 resuelto). | Prueba de ida y vuelta `PUT`/`GET` con un estado de 3,900,000 bytes y prueba de 413 con la fila idéntica si el almacenado supera el tope (CA-072) |
| RNF-003 Localización | Español por defecto (`default_lang: es`); los demás idiomas de openGym siguen disponibles; código, comentarios y documentos técnicos en inglés. | CA-055; revisión |
| RNF-004 Compatibilidad | Funciona en Safari de iPhone (WebKit, preajuste iPhone 15) y como PWA instalada; navegadores de escritorio usables. | Pruebas e2e Playwright WebKit iPhone |
| RNF-005 Seguridad (base de datos) | Todas las tablas con RLS activado y sin políticas (denegar todo); solo el servidor accede, por `DATABASE_URL`. | Prueba de integración sobre todas las tablas con roles `anon` y `authenticated` |
| RNF-006 Seguridad (sesiones y secretos) | Solo se guarda el hash SHA-256 del token de sesión; sin secreto de firma; los secretos son variables de entorno del servidor, nunca `NEXT_PUBLIC_*`; `.env.example` solo con nombres. | Prueba de integración; escaneo del paquete |
| RNF-007 Mutaciones que fallan en cerrado | Toda mutación comprueba precondiciones consultables en la puerta, mantiene la reclamación atómica dentro de la transacción, no modifica nada al fallar y responde 409 ante un conflicto tardío con el error accionable. | Una prueba de contrato por ruta que modifica: fila idéntica tras el fallo |
| RNF-008 Límite de cuerpo | El cuerpo máximo de `PUT /api/data` es 4,000,000 bytes (413 `body too large` por encima), por debajo del límite de cuerpo de las funciones de Vercel (PD-01 resuelto). | Prueba de 413 y comprobación contra la documentación de Vercel |
| RNF-009 Disciplina de pruebas | TDD estricto; los nombres de prueba llevan el id CA (`SCF-xxx` en el andamiaje); orden de CI: tipos, lint, unitarias, integración (contra Supabase local, nunca omitidas), e2e. Ninguna prueba fallida se borra ni se debilita. | CI; ADR 0007 |
| RNF-010 Cumplimiento de licencias | AGPL-3.0 con avisos de upstream; repositorio público; enlace al código fuente en la app; medios de Gym visual sin modificar, con su aviso y solo para uso no comercial dentro de la app. | CA-056, CA-058; revisión |
| RNF-011 Paridad con upstream | Las pruebas del frontend de upstream (Vitest 4 + happy-dom, 898 archivos) pasan; los parches están numerados y justificados en `vendor/PATCHES.md`. | CI (CA-057) |
| RNF-012 Continuidad | Un uso mínimo diario evita la pausa del proyecto gratuito de Supabase (CA-085); una copia de seguridad semanal cifrada con `age` se restaura con éxito (CA-084); una copia ausente o con más de 10 días hace fallar el uso mínimo diario (CA-091). | Simulacro de restauración, pruebas unitarias del uso mínimo diario |

**Criterios de aceptación de RNF-012:**
- CA-084: Dada una copia de seguridad cifrada, cuando se ejecuta el simulacro de restauración (volcado solo de datos, descifrado, `supabase db reset`, truncado y restauración en una sola transacción), entonces los recuentos de filas coinciden en cada tabla pública y la copia no se lee sin la clave privada.
- CA-085: Dada una petición a `/api/internal/keepalive` sin el secreto de cron, cuando se atiende, entonces se rechaza y no se modifica nada.
- CA-091: Dado `last_backup_at` nulo o con más de 10 días, cuando se llama al uso mínimo diario con el secreto, entonces actualiza `touched_at` y responde 503 `{error:'backup stale'}`.

**Datos comunes por RNF:** Fuente: aprobación del responsable (REF-001) / Prioridad: alta salvo RNF-001 y RNF-002 (media) / Responsable: Martin Perez / Estado actual: no implementado / Entrega: por módulo / Evidencia: ninguna todavía / Aprobador: Martin Perez (pendiente).

## 6 2 Datos e integraciones

**Datos principales** (Postgres, solo servidor, RLS sin políticas):
- `profiles`: id (16 caracteres base64url), nombre, `name_key` (nombre sin mayúsculas ni acentos, único: reclamación atómica de CA-024), sujeto de Google (único), `auth_user_id` (usuario de Supabase Auth, nulo hasta el primer inicio), creado.
- `profile_state`: id de perfil (clave primaria), `state` como texto (el JSON exacto escrito, como upstream: conserva el orden de claves y admite `\u0000`), `rev` (entero) y `wid` (texto, nulo si no hay `_wid`), ambos escritos en la misma sentencia `UPDATE` que `state` a partir de `_rev` y `_wid` confirmados. Dentro de `state` viven las claves de contabilidad de upstream (`_rev`, `_wid`, `_wids`, `_unstamped`, `_prior`).
- `app_sessions`: hash del token (32 bytes), id de perfil, `admitted_email` (correo verificado con el que se admitió; se vuelve a comprobar contra `ALLOWED_EMAILS` en cada petición), marca de inicio de sesión del proveedor (`provider_auth_at`), creada, caduca, revocada.
- `oidc_flows`: hash de `state`, hash del enlace con la cookie de flujo, hash de la dirección de cliente, modo (`web` o `reauth`), perfil (reautenticación), creado, caduca, usado. Un flujo se reclama una sola vez.
- `keepalive`: una fila (`id = 1`) con `touched_at` y `last_backup_at`; destino del uso mínimo diario y de la comprobación de antigüedad de la copia (RNF-012).

**Integración INT-001:** Supabase Postgres (local con Supabase CLI para desarrollo y pruebas; alojado en producción). Acceso solo desde servidor con `postgres` (postgres.js) y el pooler de transacciones (`prepare:false` en Vercel). Aceptación: los CA de base de datos se ejecutan contra Postgres local real.

**Integración INT-002:** Google mediante Supabase Auth, solo para el intercambio PKCE; ámbitos `openid email profile`. Entra la identidad `google`; los usuarios denegados se eliminan.

**Integración INT-003:** Supabase Storage para los medios de ejercicios (RF-009).

**Integración INT-004:** Vercel Hobby y dominio `mikogym.indoorsolutions.cloud`; secretos como variables de entorno.

**Integración INT-005:** Contrato del SPA de openGym (REF-004): el backend implementa exactamente las rutas descritas allí; no se modifica el SPA salvo parches.

**Integración INT-006:** GitHub Actions (orden: tipos, lint, unitarias, integración, e2e).

**Comportamiento ante fallos:** Proveedor de Google inaccesible: `oidc-error=provider`. Base de datos inaccesible: 503 en las rutas de datos y de sesión; sin escrituras parciales. Estado ilegible: 503 `state unreadable`.

**Conservación y migración:** Proyecto nuevo, sin datos previos. La importación de copias de seguridad la hace la propia app de openGym. Respaldo: el plan gratuito de Supabase no incluye copias automáticas ni evita la pausa por inactividad; por eso hay un uso mínimo diario (`keepalive`) y una copia semanal de datos cifrada con `age` (RNF-012, CA-084, CA-085, CA-091).

## 6 3 Referencias técnicas

ADR en `docs/adr/`: 0001 monorepo pnpm con apps/web, packages/domain y SPA incluido; 0002 incorporación de upstream con commit fijo y lista de parches; 0003 Supabase Postgres solo servidor; 0004 autenticación solo con Google, lista permitida y sesiones propias; 0005 contrato de sincronización con conflicto atómico; 0006 medios en Supabase Storage; 0007 pirámide de pruebas y orden de CI; 0008 Vercel Hobby y Supabase gratuito; 0009 licencias. Contrato de upstream: `docs/research/opengym-api-contract.md`. Proyecto hermano: REF-003. Glosario: `CONTEXT.md`.

# 7 Estado actual y trazabilidad

## 7 1 Inventario a la fecha de corte

Existe el andamiaje de la fase P0 (monorepo, SPA de upstream incorporado con commit fijo, esqueleto de `apps/web`, migración inicial, CI) y `brand/`. Ningún requisito funcional está implementado ni verificado.

| **Módulo o función** | **Estado observado** | **Evidencia y diferencia** |
|----|----|----|
| RF-001..RF-010 | No existe | Proyecto nuevo; falta todo |
| Marca (`brand/`) | Existe | Icono, marca y mascota aprobados; integrados en el SPA en P3 (RF-008), con `mikogym-icon-180.png` y `-512.png` derivados del icono aprobado |

## 7 2 Matriz de trazabilidad

| **Requisito** | **Objetivo y caso** | **Tarea y entrega** | **Prueba y resultado** |
|----|----|----|----|
| RF-001 | OBJ-003 / CU-001 | implementado en P1 (local, sin desplegar) | CA-001..CA-009, CA-073, CA-078..CA-080, CA-088, CA-089 / commits a5cd45f..b6e2b7f; tests/integration, tests/e2e; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RF-002 | OBJ-003 / CU-001 | implementado en P1 (local, sin desplegar) | CA-010..CA-016, CA-071, CA-090 / commits a5cd45f..b6e2b7f; tests/integration, tests/e2e; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RF-003 | OBJ-001, OBJ-004 / CU-001 | implementado en P1 (local, sin desplegar) | CA-017..CA-020, CA-081, CA-083 / commits a5cd45f..b6e2b7f; tests/integration, tests/e2e; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RF-004 | OBJ-003 / CU-001 | implementado en P1 (local, sin desplegar) | CA-021..CA-026 / commits a5cd45f..b6e2b7f; tests/integration, tests/e2e; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RF-005 | OBJ-003 / CU-001 | implementado en P1 (local, sin desplegar) | CA-027..CA-041, CA-072, CA-074, CA-082, CA-086 / commits a5cd45f..b6e2b7f; tests/integration, tests/e2e; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RF-006 | OBJ-003, OBJ-005 / CU-001 | implementado en P2 (local, sin desplegar) | CA-042..CA-047, CA-076, CA-077, CA-087, CA-090 (reautenticación) / commits eadd1ed..f7b64af y fixes de revisión 0197c61..b272c45; tests/integration, tests/e2e; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RF-007 | OBJ-004 / CU-001 | implementado en P2 (servidor) y P3 (SPA) (local, sin desplegar) | CA-048..CA-051 / commits 2c26b52 y b339a7b..3f67326; tests/integration, tests/e2e, `src/mikogym/settings-rows.test.jsx`; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RF-008 | OBJ-001, OBJ-004, OBJ-005 / CU-001 | implementado en P3 (local, sin desplegar) | CA-052..CA-058 / commits b339a7b..3f67326; `src/mikogym/*.test.*`, `tests/scripts/spa-brand.test.ts`, `tests/scripts/build-spa.test.ts`, `tests/e2e/branding.spec.ts`, `pnpm test:spa`; `dod-evidence.sh` en verde; cumple tras PD-05 y el smoke T5.3 |
| RF-009 | OBJ-004, OBJ-005 / CU-001 | implementado en P4 (local, sin desplegar) | CA-059..CA-062, CA-070, CA-075 / commits 561c385 y 7984c1b, más el endurecimiento 59eb5e4, ce0e5d2, 2321be8 y 9e04446; tests/integration, tests/e2e, `tests/scripts/upload-media.test.ts`; `dod-evidence.sh` en verde; cumple tras la carga real en P5 (CA-062, PD-04) y el smoke T5.3 |
| RF-010 | OBJ-003 / CU-001 | implementado en P1 (local, sin desplegar) | CA-063..CA-069 / commits a5cd45f..b6e2b7f; tests/integration, tests/e2e; `dod-evidence.sh` en verde; cumple tras el smoke T5.3 |
| RNF-012 | OBJ-002, OBJ-003 / CU-001 | pendiente | CA-084, CA-085, CA-091 / pendiente |
| RNF-001..RNF-011 | todos | pendiente | según la verificación de cada RNF en 6 1 / pendiente |

## 7 3 Clasificación de diferencias

Defecto: incumple un requisito acordado. Pendiente: requisito acordado aún no completado. Cambio: se propone modificar lo acordado. Por confirmar: falta evidencia o decisión. En 0.2 todo es Pendiente, salvo PD-02, PD-04 y PD-05 (Por confirmar) y las correcciones frente al encargo inicial registradas en `docs/research/opengym-api-contract.md` (caso CSRF sin cabeceras, `_rev` +2, `ts`, 13 códigos de error del SPA).

## 7 4 Conexión con el tablero de trabajo

Una tarjeta por tarea con el id del requisito, criterios de aceptación y dependencia. **Tablero y regla de cierre:** por definir; cierre con evidencia (salida del ejecutor de pruebas, ejecución de CI o commit) y verificación y aceptación por el responsable del producto.

# 8 Cambios y aceptación de entregas

## 8 1 Solicitud de cambio

| **Cambio** | **Fecha y aprobación** | **Impacto** |
|----|----|----|
| Versión 0.2: reconciliación con el plan de implementación (ver Control de versiones); CA-070 a CA-091, RNF-012 y modelo de datos 6.2 | 2026-11-26, Martin Perez | Sin cambio de alcance; ajusta CA-008, CA-052, CA-054, RNF-002, RNF-008, PD-01, PD-03 |
| Versión 0.3: CA-090 enmendado tras la revisión de implementación de P1 (JA-003/JB-003) | 2026-11-27, Martin Perez | Sin cambio de alcance; un rechazo `group` revoca todas las sesiones de la identidad de Google |
| Versión 0.4: CA-076 enmendado tras la revisión de implementación de P2 (F3) | 2026-11-27, Martin Perez | Sin cambio de alcance; solo un 404 `user_not_found` del administrador cuenta como usuario ya inexistente |

## 8 2 Registro de entrega y aceptación

Sin entregas todavía. Un requisito se marca "cumple" solo con evidencia (ruta de la salida del ejecutor, enlace de CI o commit).

*DO THIS*
1. Aprobar el SRS 0.1 (o pedir cambios) y los ADR 0001..0009.
2. Resolver PD-02 (correos) al desplegar y PD-04/PD-05 antes de RF-009 y RF-008.
3. Verificar PD-01 (límite de cuerpo de Vercel) antes de poner RF-005 en producción.
