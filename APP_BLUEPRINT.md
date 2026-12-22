# APP_BLUEPRINT — Plantilla de Arquitectura y Especificación de `appCompras`

> **Propósito de este documento**
> Este documento sirve para dos objetivos complementarios:
> 1. **Replicar `appCompras` íntegramente** (usando las Partes I, II y III).
> 2. **Construir una aplicación nueva con otro dominio** manteniendo exactamente la misma arquitectura, estilo visual, motor PWA offline, seguridad Firebase y lecciones aprendidas: conserva la **Parte I** y la **Parte III**, y sustituye únicamente la **Parte II** definiendo el nuevo dominio con la misma estructura.
>
> **Estado de referencia**: `appCompras v1.1.1` · **Mantenimiento**: actualizar la Parte III cada vez que se descubra o resuelva un fallo relevante para evitar repetirlo en futuras apps.

---

# PARTE I — BASE GENÉRICA REUTILIZABLE (PLANTILLA)

Todo lo descrito en esta parte es **independiente del dominio** y vive aislado en `/src/core/` y en la configuración raíz del repositorio.

## 1. Stack Tecnológico y Principios

- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react`.
- **PWA & Offline-first**: `vite-plugin-pwa` en modo `registerType: 'prompt'` con Workbox, persistencia de sesión Firebase Auth en IndexedDB y caché multi-pestaña de Firestore en IndexedDB (`persistentLocalCache` + `persistentMultipleTabManager`).
- **Backend / Datos**: Firebase Authentication (Google Sign-In con `signInWithPopup`) y Cloud Firestore con reglas endurecidas (`firestore.rules`) validadas con `@firebase/eslint-plugin-security-rules`.
- **Calidad y CI/CD**: `tsc --noEmit`, `eslint firestore.rules`, tests unitarios e invariantes con `tsx --test tests/*.test.ts` (`npm run verify`) y despliegue automático por GitHub Actions usando **Workload Identity Federation (OIDC)** sin claves JSON estáticas.
- **Política de versionado (SemVer `MAYOR.MENOR.PARCHE`)**:
  - **Apps nuevas en desarrollo inicial**: arrancar en `0.1.0` (`0.1.x` para parches, `0.2.0` para nuevas funciones) y pasar a `1.0.0` al declarar la primera versión estable para producción.
  - **En producción**: `PARCHE` para correcciones y ajustes menores, `MENOR` para nuevas funciones compatibles con los datos existentes y `MAYOR` para cambios que rompen compatibilidad. Nunca retroceder el número de versión.

## 2. Fuente Única de Identidad (`/app.identity.json`)

Toda la parametrización de marca, PWA, tema, acceso y bases de datos se centraliza en `/app.identity.json`, consumido tanto en tiempo de compilación (`vite.config.ts`) como en tiempo de ejecución (`src/core/config/appConfig.ts`):

- **Identidad y textos**: `appName`, `devAppName`, `shortName` (<= 12 caracteres), `devShortName` (<= 12 caracteres), `titleSubtitle`, `description` (SEO / OpenGraph / `metadata.json`), `manifestDescription` (texto mostrado al instalar la PWA y en Configuración), `productionUrl`, `lang`.
- **Aislamiento de prefijos**: `storagePrefix` (claves de `localStorage`) y `collectionPrefix` (prefijo obligatorio para todas las colecciones Firestore dentro de un proyecto compartido).
- **Tema de acento**: `theme.accentPreset` (`emerald`, `blue`, `indigo`, `violet`, `teal`, `amber`, `rose`, `slate`), `themeColor`, `backgroundColor`, `accentColor`.
- **Control de acceso**: `authorizedEmails` (0 correos = cualquier cuenta de Google verificada con datos privados por UID; 1 correo = uso exclusivo; 2+ correos = acceso restringido multiusuario). Debe coincidir exactamente con `authorizedEmails()` en `firestore.rules`.
- **Bases de datos Firebase**: `firebase.managedProjectId`, `firebase.prodDatabaseId`, `firebase.devDatabaseId`.

## 3. Arquitectura en Dos Capas (`/src/core` vs `/src/features`)

Regla estricta verificada por test automático: **`/src/core/` nunca puede importar nada de `/src/features/` ni contener textos o identificadores específicos de una app concreta.**

### Capa 1 — Núcleo reutilizable (`/src/core/`)
| Módulo | Responsabilidad |
| --- | --- |
| `config/appConfig.ts` | Expone `APP_CONFIG`, `APP_VERSION`, `isDevelopmentRuntime()`, `isEmailAuthorized()`, `getAccessModeSummary()` y `getAppBranding()`. |
| `firebase/config.ts` | Inicializa Firebase, Auth persistente y Firestore offline; enruta automáticamente a `devDatabaseId` en dev/localhost/AI Studio y a `prodDatabaseId` en Hosting de producción; expone `collectionName(suffix)` y `prodSyncSourceDb` (solo lectura en dev). |
| `firebase/firestoreHelpers.ts` | `commitFirestoreWrite` (resolución optimista < 450 ms para respuesta instantánea offline con captura segura de errores diferidos) y `commitChunkedBatches` (lotes seguros de <= 350 operaciones). |
| `utils/timeHelpers.ts` | `clampPastTimestampMillis` sin dependencias del SDK Firebase (importable en tests puros de Node). |
| `utils/appUrl.ts` | Recuerda la última URL online en `localStorage` para mostrarla en Configuración incluso sin cobertura. |
| `store/useAppCore.tsx` | `AppCoreProvider`: estado de sesión Google + lista blanca, cola global de toasts con soporte *Deshacer*, agregación de estado `hasPendingWrites`/`isFromCache`, recuperación de restauración de BD y reconexión automática al recuperar red. |
| `pwa/pwaUpdateManager.ts` | Registro del Service Worker en modo `prompt`, comprobación activa de `/version.json` + SW al arrancar, volver a la pestaña, recuperar foco y reconectar; activación en 1 clic con limpieza segura de precache obsoleto si hace falta. |
| `theme/accentThemes.ts` | 8 paletas completas (`50..950`) aplicadas antes del primer pintado mediante variables CSS (`--accent-*` enlazadas a Tailwind v4 con `@theme inline`) y override local en dispositivo. |
| `services/genericBackupService.ts` | Motor genérico de exportación/importación JSON versionada con límite de 5 MB, límite de 5000 registros e inspección previa para confirmación. |
| `services/genericProdToDevSync.ts` | Motor genérico de copia limpia unidireccional Producción → Desarrollo por fases (borrado hijo→padre y escritura padre→hijo respetando integridad referencial). |
| `components/CoreLayout.tsx` | Carcasa completa: splash de hidratación de sesión, puerta `<LoginView />`, cabecera oscura fija, banner de actualización PWA, banner offline, aviso de restauración de BD (solo online), contenedor `<main>` y `<ToastContainer />`. |
| `components/settings/` | `CoreSettingsLayout` + `SettingsSection` + `AccountAndSystemCard` (Sección 1 fija: cuenta, identidad/versión/`manifestDescription`, red/PWA/IndexedDB, infraestructura Firebase, selector de acento e instalación PWA) + `BackupAndDevToolsCard` (Sección final auto-numerada: backup JSON y herramientas exclusivas de dev). |
| `components/` auxiliares | `LoginView`, `ConnectivityBadge` + `OfflineBanner`, `UpdateAvailableBanner`, `PWAInstallButton`, `ToastContainer`, `ConfirmDialog`, `ErrorBoundary`. |

### Capa 2 — Dominio particular (`/src/features/<dominio>/`)
Cada nueva app implementa únicamente su carpeta de dominio con esta estructura:
- `config/collections.ts`: nombres de colecciones construidos con `collectionName(...)`.
- `types/<dominio>.ts`: interfaces TypeScript y constantes `FIELD_LIMITS` sincronizadas con `firebase-blueprint.json` y `firestore.rules`.
- `utils/`: normalización, sanitización, formato y preferencias locales.
- `services/`: adaptadores de dominio sobre `genericBackupService` y `genericProdToDevSync`.
- `store/`: Provider de dominio que consume `useAppCore()`.
- `components/`: vistas principales, modales/hojas y `<SettingsView />` declarativo sobre `<CoreSettingsLayout />`.

## 4. Guía Visual y de Experiencia de Usuario (UX)

- **Tipografía**: `Plus Jakarta Sans` para títulos y marca (`.font-display`), `DM Sans` para interfaz y cuerpo.
- **Superficies y contraste**: fondo claro neutro (`bg-slate-50`), tarjetas blancas limpias (`bg-white border border-slate-200 rounded-xl shadow-xs`), cabecera fija oscura (`bg-slate-900 text-white`) y botones principales con el color de acento (`bg-accent-600 hover:bg-accent-500 text-white`).
- **Distinción visual Dev vs Prod**:
  - **Producción**: nombre de la app en blanco y versión discreta (`text-slate-400`); herramientas de desarrollo ocultas.
  - **Desarrollo**: nombre `devAppName` y versión envueltos en resaltado suave del color de acento (`bg-accent-100 text-accent-950 border-accent-200/90`, versión en `text-accent-700`); herramientas de desarrollo visibles únicamente en Configuración.
- **Navegación y Configuración**:
  - Acceso a Configuración exclusivamente mediante el **avatar del usuario** (y opcionalmente tocando el indicador de conectividad), evitando recargar la cabecera con iconos extra.
  - Barra de subnavegación compacta dentro de tarjeta blanca bajo la cabecera.
  - Pestaña de Configuración siempre estructurada con `<CoreSettingsLayout />`:
    - `1.` Cuenta, Sincronización y Aplicación (núcleo).
    - `2..N.` Secciones de gestión específicas del dominio (numeradas automáticamente).
    - `N+1.` Otros ajustes y mantenimiento (Backup JSON + herramientas dev).
- **Mobile-first y accesibilidad**:
  - Botón flotante principal en la zona del pulgar en móvil (`sm:hidden`) y botón integrado en barra superior en escritorio.
  - Áreas táctiles generosas (`min-h-[40px]` / filas `min-h-[52px]`), cierre con tecla `Escape` en modales/sheets (`useEscapeKey`) y envío con `Enter` en formularios y ediciones en línea.
  - Confirmación explícita (`ConfirmDialog`) antes de acciones destructivas (`destructive={true}`) o importaciones (`destructive={false}`).

## 5. Seguridad, Aislamiento de Entornos y Despliegue

- **Aislamiento obligatorio Dev / Prod**: `firebase-applet-config.json` apunta siempre a la base de desarrollo. `isDevelopmentRuntime()` fuerza la base dev en `localhost`, `127.0.0.1`, `*.local`, `ais-dev-*`, `ais-pre-*` y `*.ai.studio` incluso si hubiera una variable de entorno equivocada.
- **Reglas de Firestore por defecto cerradas**: `match /{document=**} { allow read, write: if false; }`. Solo se abren las colecciones prefijadas de la app, con validación estricta de esquema (`hasAll` + `hasOnly`), tamaños máximos, tipos, inmutabilidad de campos clave (`id`, `ownerId`, `createdAt`) y marcas de tiempo del servidor (`request.time`).
- **Despliegue y caché HTTP (`firebase.json`)**:
  - `Cache-Control: no-cache, no-store, must-revalidate` en `"/"` y `"/@(index.html|sw.js|registerSW.js|manifest.webmanifest|version.json)"`.
  - `Cache-Control: public, max-age=31536000, immutable` en `"/assets/**"`.
- **Workflows GitHub Actions (`.github/workflows/`)**:
  - `ci.yml`: typecheck, lint de reglas, tests y build en PRs y ramas `dev`/`develop`.
  - `sync-firestore-rules.yml`: sincroniza `firestore.rules` en dev y prod al modificar reglas en `dev`.
  - `deploy.yml`: verificación completa + build apuntando a `prodDatabaseId` + despliegue de reglas (dev y prod) y Firebase Hosting al hacer push a `main`/`master`.

---

# PARTE II — ESPECIFICACIÓN PARTICULAR DE `appCompras`

> **Cómo usar esta parte**:
> - Para **replicar `appCompras`**, implementa exactamente lo especificado a continuación sobre la Parte I.
> - Para **crear otra app diferente**, sustituye esta Parte II describiendo el objetivo, entidades, relaciones, reglas de negocio y vistas del nuevo dominio.

## 1. Objetivo de la Aplicación

**`appCompras`** es una PWA privada *mobile-first* para gestionar la lista de la compra del hogar organizada por **ubicaciones/tiendas reales** (como *SanAgus*, *Sejas*, *Mercado* o *Farmacia*), manteniendo una **memoria persistente de productos** (catálogo, historial de últimas compras y favoritos) que permite añadir o reponer artículos en segundos y usar la app sin cobertura dentro de los comercios.

## 2. Entidades y Colecciones Firestore

Prefijo de colecciones: `appCompras_` (proyecto compartido `nodal-world-wmn89`; BD producción `dbcompras`, BD desarrollo `dbcompras-dev`).

### 2.1 `appCompras_lists` (`ShoppingList`) — Ubicaciones / Tiendas reales
Representa cada tienda o lista física donde se compra.
- `id`: string (`lst_<uid8>_<rand>` o `lst_<uid8>_<slug>`, máx. 128 chars, `^[a-zA-Z0-9_-]+$`).
- `ownerId`: UID del propietario (inmutable).
- `name`: nombre visible (1–60 chars, único por usuario tras normalización).
- `color`: color hexadecimal exacto (`^#[0-9a-fA-F]{6}$`, elegido de 10 colores curados).
- `order`: entero (`0` a `10000`) que define el orden en pestañas y gestión.
- `createdAt`, `updatedAt`: timestamps de servidor.

### 2.2 `appCompras_products` (`CatalogProduct`) — Catálogo / Memoria persistente
Memoria histórica de todos los productos añadidos alguna vez. Nunca se borra al tachar un producto de la compra.
- `id`: string (`prd_<uid8>_<rand>`, máx. 128 chars).
- `ownerId`: UID del propietario (inmutable).
- `name`: nombre visible del producto (1–100 chars).
- `normalizedName`: nombre normalizado (minúsculas, sin tildes/diacríticos, espacios colapsados, 1–100 chars) para evitar duplicados.
- `isFavorite`: booleano (`★`).
- `lastCheckedAt`: timestamp nullable (`<= request.time`) del último momento en que se tachó como comprado.
- `createdAt`, `updatedAt`: timestamps de servidor.

### 2.3 `appCompras_entries` (`ListEntry`) — Pendientes activos de compra
Vincula un producto del catálogo con una ubicación real concreta mientras está pendiente de comprar.
- `id`: determinista `<listId>__<productId>` (garantiza unicidad por par tienda–producto incluso con escrituras simultáneas offline).
- `ownerId`: UID del propietario (inmutable).
- `listId`: referencia obligatoria a un documento existente en `appCompras_lists` del mismo usuario (inmutable).
- `productId`: referencia obligatoria a un documento existente en `appCompras_products` del mismo usuario (inmutable).
- `quantity`: cantidad en texto libre (1–40 chars; por defecto `"1"`, ej. `"2"`, `"500g"`, `"2 litros"`).
- `createdAt`, `updatedAt`: timestamps de servidor.

### 2.4 `appCompras_settings` (`UserSettings`) — Estado interno de inicialización
Un único documento por usuario con ID = `userId`.
- `ownerId`: igual a `userId` y `request.auth.uid` (inmutable).
- `seededDefaults`: booleano que indica si ya se crearon las ubicaciones iniciales (`SanAgus` y `Sejas`).
- `createdAt`, `updatedAt`: timestamps de servidor.

## 3. Relaciones entre Elementos

```text
ShoppingList (appCompras_lists) 1 ───────< N ListEntry (appCompras_entries) N >─────── 1 CatalogProduct (appCompras_products)
                                                │
                                                ├─ id = listId__productId
                                                └─ quantity (independiente por ubicación)

User (Firebase Auth uid) 1 ──────── 1 UserSettings (appCompras_settings/{uid})
```

- Un **mismo producto** puede estar pendiente a la vez en varias ubicaciones con **cantidades distintas** (ej. *Huevos* `"12"` en *SanAgus* y `"6"` en *Sejas*).
- Un producto **no puede aparecer duplicado** dentro de la misma ubicación gracias al ID determinista `listId__productId`.
- La integridad referencial se valida tanto en el cliente como en `firestore.rules` mediante `existsAfter` y `getAfter`.

## 4. Reglas de Negocio

1. **Regla estricta de `"Todo"`**: `"Todo"` es exclusivamente una vista agregada virtual que reúne los pendientes de todas las ubicaciones reales. Ningún artículo puede existir solo en `"Todo"` sin pertenecer al menos a una `ShoppingList` real.
2. **Prevención de duplicados en catálogo**: al añadir o renombrar un producto se compara `normalizedName` (sin acentos, sin distinción de mayúsculas y sin espacios extra). Si ya existe, se reutiliza el `CatalogProduct` existente en lugar de crear uno nuevo; si ya estaba pendiente en la tienda elegida y cambia la cantidad, se actualiza la cantidad.
3. **Regla de visualización de cantidad**: si `quantity === "1"` (o está vacía), se muestra únicamente el nombre del producto (*Leche*). Cualquier otro valor se muestra entre paréntesis con el color de la ubicación (*Leche (2 litros)*).
4. **Ciclo de tachado (comprar) y Deshacer**: al marcar el círculo de un producto pendiente se elimina su `ListEntry`, se actualiza `lastCheckedAt` en `CatalogProduct` con `serverTimestamp()` y se muestra un toast con botón **Deshacer** durante 4,5 s que restaura el `ListEntry` y el `lastCheckedAt` previo.
5. **Ordenación independiente por vista (local)**: cada lista (`list:<id>`), `todo`, `favorites`, `catalog` e `history` guarda su propio criterio en `localStorage` (`Recientes`, `A–Z`, y además `Último tachado` en el historial). No se sincroniza en `appCompras_settings`.
6. **Sembrado inicial seguro**: solo cuando el usuario está online, sin escrituras pendientes y los 4 listeners confirman sincronización con servidor (`!fromCache`), si `seededDefaults === false` y tiene `0` ubicaciones, se crean en un único batch atómico `SanAgus` (`#059669`) y `Sejas` (`#2563EB`) y se marca `seededDefaults = true`.
7. **Borrado en cascada seguro**:
   - Eliminar una **ubicación** borra sus `ListEntry` asociados pero **conserva todos los productos en el catálogo**. Si el usuario estaba viendo esa ubicación, vuelve automáticamente a `"Todo"`.
   - Eliminar un **producto definitivamente** borra todos sus `ListEntry` activos en cualquier lista y elimina el `CatalogProduct` del catálogo y favoritos.
8. **Copias de seguridad JSON**: exporta e importa `lists`, `products` y `entries`. La importación fusiona por nombre normalizado sin borrar datos no incluidos, descarta entradas huérfanas, acota timestamps futuros (`clampPastTimestampMillis`) e ignora campos heredados obsoletos (`defaultSort`).
9. **Herramientas exclusivas de desarrollo**: *Copiar datos de producción a desarrollo* (limpia `dbcompras-dev` y copia exactamente `dbcompras` sin tocar producción) y *Cargar datos de ejemplo* están bloqueadas tanto por UI como por lógica fuera de `isDevDatabase`.

## 5. Vistas y Flujos Principales

- **Barra de subnavegación**: chips de `Todo` (con contador total), cada ubicación real con su color y contador propio, `Favoritos (N)` y el botón principal `+ Añadir producto`. Recuerda la última vista visitada en `localStorage`.
- **Vista de Lista (`Todo` / Ubicación concreta)**: barra de herramientas con título, resumen, botón rápido de editar ubicación (si aplica), buscador instantáneo y selector de orden. Cada fila muestra borde lateral del color de la tienda, botón circular táctil de tachado, nombre + cantidad condicional, etiqueta clicable de tienda (en vista `Todo`), estrella de favorito y botón editar. En pantallas anchas (`xl`) muestra un panel lateral fijo **"Reponer rápido"** con los últimos 8 productos tachados.
- **Vista `Favoritos`**: selector superior de una o varias ubicaciones destino para añadir favoritos con un solo toque, buscador, ordenación e indicador de en qué listas ya está pendiente cada favorito.
- **Hoja `Añadir producto` (`AddProductSheet`)**: campo de búsqueda/alta con detección de coincidencia exacta en catálogo, cantidad, botón `Favorito`, selector multi-ubicación y lista inferior scrolleable de todo el historial/catálogo con añadido rápido en 1 toque.
- **Modal `Editar` (`EditEntryModal`)**: edición de cantidad independiente para esa tienda (con botones rápidos `1`, `2`, `3`, `4`, `6`, `500g`, `1 kg`, `2 litros`), renombrado global del producto, estrella de favorito sincronizada en vivo, botones para añadirlo también a otras ubicaciones y eliminación definitiva con confirmación.
- **Vista `Configuración` (`SettingsView`)**:
  - `1.` Cuenta, Sincronización y Aplicación (`AccountAndSystemCard`, genérica).
  - `2.` Gestión de Ubicaciones (`LocationsManagerSection`: crear, editar inline con `Enter`/`Escape`, reordenar arriba/abajo, eliminar).
  - `3.` Gestión del Catálogo (`CatalogManagerSection`: buscar, ordenar, favorito, renombrar inline con `Enter`/`Escape`, eliminar definitivamente).
  - `4.` Otros ajustes y mantenimiento (`BackupAndDevToolsCard`, genérica).

---

# PARTE III — REGISTRO VIVO DE LECCIONES APRENDIDAS Y CHECKLIST

> **Regla de mantenimiento**: cada vez que aparezca un problema técnico, visual o de despliegue en `appCompras` o en futuras apps derivadas, añade aquí una fila con **Síntoma → Causa → Regla preventiva** y, si es verificable estáticamente, añade su test en `tests/templateInvariants.test.ts`.

## 1. Fallos Resueltos y Reglas Preventivas (*Pitfalls & Guardrails*)

### PWA, Instalación y Actualizaciones
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Al actualizar la PWA en escritorio cambiaba el nombre del acceso directo y se perdía el icono. | `manifest.name` incluía `v${appVersion}` y las rutas de iconos variaban. | **Nunca incluir el número de versión en `manifest.name` ni `short_name`**. Usar rutas canónicas estables (`${base}pwa-*.png`) y `id: base`. *(Verificado por test).* |
| El banner de nueva versión no aparecía al abrir producción ni tras `Ctrl+F5`. | Firebase Hosting cacheaba `/` y `index.html`, y el SW solo comprobaba en intervalos tardíos o perdía el controlador en recarga forzada. | Configurar `Cache-Control: no-cache, no-store, must-revalidate` en `"/"` y `index.html / sw.js / registerSW.js / manifest.webmanifest / version.json` en `firebase.json`; emitir `/version.json` en cada build como `NetworkOnly` y sondear al arrancar, al enfocar y al reconectar. *(Verificado por test).* |
| Al pulsar `X` en el banner de actualización, reaparecía a los 15 s al cambiar de pestaña. | `runBackgroundCheck` ponía `dismissed: false` en cada comprobación positiva. | Solo reiniciar `dismissed: false` cuando se detecta una **versión distinta** a la ya avisada o en una comprobación manual explícita. |
| El precache de Workbox descargaba 369 KB de imágenes sin uso y entradas duplicadas de iconos. | Existían imágenes sobrantes en `public/assets/aistudio/` y `VitePWA` repetía `includeAssets` encima de `globPatterns`. | Mantener `public/` limpio sin assets huérfanos y no duplicar en `includeAssets` archivos ya cubiertos por `globPatterns`. *(Verificado por test).* |

### Firebase, Offline y Reglas de Seguridad
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Error `403 permission-denied` en consola en cada arranque de la app. | Una sonda inicial `testConnection()` leía `test/connection` antes de iniciar sesión (denegado por default-deny). | No ejecutar lecturas a Firestore antes de que `authReady && user` estén confirmados. |
| Al quedarse sin cobertura aparecía *"base de datos completando una restauración"* junto al banner offline. | `isTransientFirestoreUnavailable` coincidía con errores offline y activaba `databaseRestoring` sin comprobar `navigator.onLine`. | No activar ni mostrar `databaseRestoring` cuando `!navigator.onLine`; el estado sin red corresponde exclusivamente a `OfflineBanner`. |
| Errores de desfase horario (`lastCheckedAt > request.time`) al importar backups o deshacer. | El reloj local del dispositivo puede ir segundos por delante del servidor de Firebase. | Acotar cualquier timestamp pasado con `clampPastTimestampMillis` (margen de seguridad `SAFE_CLOCK_SKEW_MS`) en un módulo puro sin SDK Firebase. |
| Riesgo de desincronizar correos permitidos entre frontend y Firestore. | Lista blanca definida en dos sitios (`app.identity.json` y `firestore.rules`). | Mantener test automático que falla el CI si `authorizedEmails` difiere entre ambos archivos. *(Verificado por test).* |
| Peligro de escribir datos de pruebas en producción desde AI Studio o local. | `firebase-applet-config.json` o una variable de entorno podía apuntar a producción. | Comprometer `firebase-applet-config.json` siempre apuntando a la BD dev y blindar `isDevelopmentRuntime()` en `src/core/firebase/config.ts`. *(Verificado por test).* |
| Intentos de acceso con cuentas Google no autorizadas dejaban usuarios creados en *Firebase > Authentication*. | `signInWithPopup` registra el usuario antes de devolver el correo; llamar solo a `signOut` no borra esa cuenta. | En `signInWithGoogle`, esperar al resultado antes de cerrar sesión en `onAuthStateChanged`, comprobar `getAdditionalUserInfo(result)?.isNewUser === true` y ejecutar `deleteUser(result.user)` solo para cuentas recién creadas (protegiendo así cuentas preexistentes de otras apps en el proyecto compartido). |

### Interfaz React y Plantilla
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Al escribir en `AddProductSheet`, el texto se borraba solo si llegaba un snapshot de Firestore. | El `useEffect` de inicialización del formulario dependía de `lists` y reiniciaba todos los campos al cambiar la referencia del array. | Inicializar formularios solo en la transición `open: false → true` (`wasOpenRef`), separando la validación de IDs seleccionados. |
| Al pulsar la estrella de favorito dentro de `EditEntryModal`, no cambiaba visualmente hasta cerrar. | El modal renderizaba el snapshot congelado recibido por props (`item`) en lugar del estado vivo del store. | Leer las entidades vivas desde el store (`products.find(...)`, `entries.find(...)`) usando la prop solo como referencia/fallback. |
| Al limpiar una coincidencia exacta en `AddProductSheet`, el botón `Favorito` quedaba activado por error. | El efecto sincronizaba `isFavorite` al entrar en coincidencia, pero no lo restablecía al salir. | Rastrear el ID sincronizado (`syncedMatchIdRef`) y restablecer `isFavorite = false` cuando la coincidencia desaparece. |
| Filtraciones de texto o estructura del dominio dentro de `/src/core/`. | Copias de frases específicas (*"tus listas"*, comentarios de otra app) o secciones de Configuración duplicadas. | Usar `<CoreSettingsLayout />` + `<SettingsSection />` en todas las secciones y blindar `/src/core/` con tests de cero imports a `/features/` y cero palabras del dominio. *(Verificado por test).* |

## 2. Checklist Rápido para Crear una Nueva App desde esta Plantilla

1. **Identidad y versión**:
   - [ ] Editar `app.identity.json` (nombre, descripciones, `storagePrefix`, `collectionPrefix`, `theme.accentPreset`, `authorizedEmails`, `firebase.prodDatabaseId` / `devDatabaseId`, `productionUrl`).
   - [ ] Sincronizar `metadata.json` (`name` y `description`) e `index.html`.
   - [ ] Poner la versión inicial en **`0.1.0`** en `package.json`, `vite.config.ts` y `src/core/config/appConfig.ts`.
   - [ ] Reemplazar los iconos PWA en `public/` (`icon.svg`, `favicon.ico`, `apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`).
2. **Infraestructura Firebase y GitHub Actions**:
   - [ ] Configurar `firebase-applet-config.json` apuntando a la nueva base de **desarrollo**.
   - [ ] Actualizar `firebase.json` (bases dev/prod y `hosting.site`) y `.firebaserc`.
   - [ ] Actualizar `.github/workflows/` (`VITE_FIRESTORE_DATABASE_ID` de producción, proveedor WIF/cuenta de servicio y proyecto).
3. **Dominio (`/src/features/<nuevo-dominio>/`)**:
   - [ ] Escribir la nueva **Parte II** de este blueprint (objetivo, entidades, relaciones, reglas de negocio y vistas).
   - [ ] Definir `firebase-blueprint.json`, `security_spec.md`, `firestore.rules` y `firestore.rules.test.ts`.
   - [ ] Implementar `collections.ts`, `types/`, `utils/`, `services/` (adaptadores sobre `genericBackupService` y `genericProdToDevSync`), `store/` y `components/` (montando `SettingsView` sobre `<CoreSettingsLayout />` y el shell sobre `<CoreLayout />`).
4. **Verificación previa al primer despliegue (`1.0.0`)**:
   - [ ] Ejecutar `npm run verify` (`tsc --noEmit` + `eslint firestore.rules` + `tsx --test tests/*.test.ts`).
   - [ ] Ejecutar `npm run build` y comprobar `dist/manifest.webmanifest` y `dist/version.json`.
   - [ ] Probar flujo completo en dev (Google Sign-In, alta/edición/borrado, modo sin conexión, reconexión y backup JSON) antes de publicar en `main`.
