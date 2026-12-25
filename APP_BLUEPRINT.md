# APP_BLUEPRINT — Plantilla de Arquitectura y Especificación de `appCompras`

> **Propósito de este documento**
> Este documento sirve para dos objetivos complementarios:
> 1. **Replicar `appCompras` íntegramente** (usando las Partes I, II y III).
> 2. **Construir una aplicación nueva con otro dominio** manteniendo exactamente la misma arquitectura, estilo visual, motor PWA offline, seguridad Firebase y lecciones aprendidas: conserva la **Parte I** y la **Parte III**, y sustituye únicamente la **Parte II** definiendo el nuevo dominio con la misma estructura.
>
> **Estado de referencia**: `appCompras v1.2.5` · **Mantenimiento**: actualizar la Parte III cada vez que se descubra o resuelva un fallo relevante para evitar repetirlo en futuras apps.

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

- **Identidad y textos**: `appName`, `devAppName`, `shortName` (<= 12 caracteres), `devShortName` (<= 12 caracteres), `titleSubtitle`, `description` (SEO / OpenGraph / `metadata.json`), `manifestDescription` (texto mostrado al instalar la PWA, en la pantalla de inicio de sesión y en Configuración), `productionUrl`, `lang`.
- **Aislamiento de prefijos**: `storagePrefix` (claves de `localStorage`) y `collectionPrefix` (prefijo obligatorio para todas las colecciones Firestore dentro de un proyecto compartido).
- **Tema de acento**: `theme.accentPreset` (`emerald`, `blue`, `amber`, `violet`, `teal`, `rose`, `indigo`, `black`), `themeColor`, `backgroundColor`, `accentColor`.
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
| `utils/appUrl.ts` + `utils/clipboard.ts` | Recuerda la última URL online en `localStorage` para mostrarla incluso sin cobertura y ofrece `copyTextToClipboard` con respaldo compatible con iframes. |
| `store/useAppCore.tsx` | `AppCoreProvider`: estado de sesión Google + lista blanca (con borrado automático de cuentas recién creadas no autorizadas), cola global de toasts con soporte *Deshacer*, agregación de estado `hasPendingWrites`/`isFromCache`, recuperación de restauración de BD y reconexión automática al recuperar red. |
| `pwa/pwaUpdateManager.ts` | Registro del Service Worker en modo `prompt`, comprobación activa de `/version.json` + SW al arrancar, volver a la pestaña, recuperar foco y reconectar; activación en 1 clic con limpieza segura de precache obsoleto si hace falta. |
| `theme/accentThemes.ts` + `dynamicAppIcon.ts` | 8 paletas completas (`50..950`) en orden de alto contraste (incluyendo `black` monocromo en lugar de `slate`), variantes de 3 tonos por familia (`getAccentToneVariants`, `findAccentPresetByHex`), aplicación antes del primer pintado con `--accent-*`, puente desacoplado de persistencia en la nube (`registerAccentPersistenceHandler`, `syncAccentPresetFromCloud`) sin bucles de escritura y sincronización automática del favicon (reemplazando todos los `<link rel="icon">` incluido `favicon.ico`), `apple-touch-icon` y manifiesto PWA *Blob* reversible a partir de `/icon.svg`. |
| `hooks/useHorizontalSwipe.ts` | Gestor táctil ligero de deslizamiento horizontal para navegar entre vistas sin interferir con el scroll vertical, barras horizontales interiores ni modales abiertos. |
| `services/genericBackupService.ts` | Motor genérico de exportación/importación JSON versionada con límite de 5 MB, límite de 5000 registros e inspección previa para confirmación. |
| `services/genericProdToDevSync.ts` | Motor genérico de copia limpia unidireccional Producción → Desarrollo por fases (borrado hijo→padre y escritura padre→hijo respetando integridad referencial, pasando `source` de solo lectura a `afterSync` para clonar preferencias remapeadas). |
| `components/CoreLayout.tsx` | Carcasa completa: splash de hidratación de sesión, puerta `<LoginView />`, cabecera oscura fija con ranura `subHeader` fija pegada debajo, soporte de gestos horizontales en `<main>`, banner de actualización PWA, banner offline, aviso de restauración de BD (solo online) y `<ToastContainer />`. |
| `components/settings/` | `CoreSettingsLayout` + `SettingsSection` + `AccountAndSystemCard` (cuenta, identidad/versión/`manifestDescription`, red/PWA/IndexedDB, infraestructura Firebase y URL con botón contiguo de copiar al portapapeles en color de acento) + `AppearanceAndInstallSubcard` (selector de acento sincronizado + instalación PWA) + `BackupAndDevToolsCard` (backup JSON y herramientas dev). |
| `components/` auxiliares | `LoginView` (muestra nombre, versión, `manifestDescription` y acceso con Google), `ConnectivityBadge` + `OfflineBanner`, `UpdateAvailableBanner`, `PWAInstallButton`, `ToastContainer`, `ConfirmDialog`, `ErrorBoundary`. |

### Capa 2 — Dominio particular (`/src/features/<dominio>/`)
Cada nueva app implementa únicamente su carpeta de dominio con esta estructura:
- `config/collections.ts`: nombres de colecciones construidos con `collectionName(...)`.
- `types/<dominio>.ts`: interfaces TypeScript y constantes `FIELD_LIMITS` sincronizadas con `firebase-blueprint.json` y `firestore.rules`.
- `utils/`: normalización, sanitización, formato y preferencias locales (`viewPrefs.ts`).
- `hooks/`: suscripciones en tiempo real a Firestore aisladas del store principal.
- `services/`: adaptadores de dominio sobre `genericBackupService`, `genericProdToDevSync`, importación en Firestore y datos de prueba dev.
- `store/`: Provider de dominio que consume `useAppCore()` y expone estado y acciones CRUD limpias.
- `components/`: vistas principales, subcomponentes reutilizables, modales/hojas y `<SettingsView />` declarativo sobre `<CoreSettingsLayout />`.

## 4. Guía Visual y de Experiencia de Usuario (UX)

- **Tipografía y densidad**:
  - **Fuentes web fijas (Google Fonts)**: `Plus Jakarta Sans` para títulos y marca (`.font-display`) y `DM Sans` para interfaz y cuerpo, cacheadas offline por Workbox (`CacheFirst`). Preferir fuentes web fijas frente a fuentes del sistema asegura identidad visual coherente entre apps derivadas y métricas idénticas (anchos y saltos de línea) en Android, iOS y escritorio.
  - **Densidad base y palancas de compacidad**: la escala y espaciados por defecto priorizan el uso táctil cómodo en móvil (como en `appCompras`). Si una app o vista futura requiere mayor densidad de información (p. ej. inventarios o tablas de existencias), ajustar tamaño de fuente, interlineado y rellenos (`padding`) sobre estas mismas fuentes fijas —o una alternativa web ligeramente más estrecha como `Inter`— en lugar de recurrir a fuentes del sistema, y aplicar `tabular-nums` en cantidades, contadores y fechas para alinear cifras en columna sin añadir una tercera familia monoespaciada.
- **Superficies y contraste**: fondo claro neutro (`bg-slate-50`), tarjetas blancas limpias (`bg-white border border-slate-200 rounded-xl shadow-xs`), cabecera fija oscura (`bg-slate-900 text-white`) y botones principales con el color de acento (`bg-accent-600 hover:bg-accent-500 text-white`).
- **Distinción visual Dev vs Prod**:
  - **Producción**: nombre de la app en blanco y versión discreta (`text-slate-400`); herramientas de desarrollo ocultas.
  - **Desarrollo**: nombre `devAppName` y versión envueltos en resaltado suave del color de acento (`bg-accent-100 text-accent-950 border-accent-200/90`, versión en `text-accent-700`); herramientas de desarrollo visibles únicamente en Configuración.
- **Navegación y Configuración**:
  - Acceso a Configuración exclusivamente mediante el **avatar del usuario** (y opcionalmente tocando el indicador de conectividad), evitando recargar la cabecera con iconos extra.
  - Subcabecera fija (`sticky`) compacta pegada bajo la cabecera oscura (`subHeader` en `<CoreLayout />`) con navegación, filtro y orden siempre visibles.
  - Pestaña de Configuración estructurada con `<CoreSettingsLayout />` en 3 tarjetas blancas sin numerar con subtarjetas interiores (`bg-slate-50`):
    - **Cuenta, Aplicación y Apariencia** (núcleo: cuenta, identidad/versión, red/PWA/Firebase, color de acento e instalación PWA).
    - **Gestión específica del dominio** (subtarjetas propias de la app).
    - **Respaldo y Mantenimiento** (Backup JSON + herramientas dev).
- **Mobile-first y accesibilidad**:
  - Botón flotante principal en la zona del pulgar en móvil (`sm:hidden`) y botón integrado en barra superior en escritorio.
  - Modales y hojas con entrada de texto anclados en la **parte superior en móvil** (`items-start sm:items-center pt-4 max-h-[calc(100dvh-2rem)]`) para que el teclado virtual nunca tape los campos, con cierre limpio mediante `X` en la cabecera, clic fuera o tecla `Escape` (evitando botones `Cancelar` redundantes en diálogos de alta/edición para aprovechar el ancho en móvil), acción principal alineada a la derecha y sin autoenfoque inicial en pantallas táctiles móviles cuando el diálogo incluye una lista de selección rápida debajo.
  - Áreas táctiles generosas (`min-h-[40px]` / filas `min-h-[52px]`), cierre con tecla `Escape` en modales/sheets (`useEscapeKey`) y envío con `Enter` en formularios y ediciones en línea.
  - Confirmación explícita (`ConfirmDialog`) antes de acciones destructivas (`destructive={true}`) o importaciones (`destructive={false}`).

## 5. Seguridad, Aislamiento de Entornos y Despliegue

- **Aislamiento obligatorio Dev / Prod**: `firebase-applet-config.json` apunta siempre a la base de desarrollo. `isDevelopmentRuntime()` fuerza la base dev en `localhost`, `127.0.0.1`, `*.local`, `ais-dev-*`, `ais-pre-*` y `*.ai.studio` incluso si hubiera una variable de entorno equivocada.
- **Control de acceso y limpieza automática de cuentas**: cuando hay lista blanca en `authorizedEmails`, cualquier intento con una cuenta Google no autorizada se rechaza antes de montar listeners de Firestore; si la cuenta se creó en ese mismo intento (`isNewUser === true`), se elimina automáticamente de Firebase Authentication (`deleteUser`) antes de cerrar sesión, protegiendo las cuentas preexistentes de otras apps en el proyecto compartido.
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
- `color`: color hexadecimal exacto (`^#[0-9a-fA-F]{6}$`, elegido de la paleta unificada de 8 colores de acento en orden de alto contraste —incluyendo `black` para modo blanco y negro— y con tonos claro/base/oscuro para diferenciar más de 8 ubicaciones).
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
- `quantity`: cantidad en texto libre (1–40 chars; por defecto `"1"`, ej. `"2"`, `"500 g"`, `"2 litros"`).
- `createdAt`, `updatedAt`: timestamps de servidor.

### 2.4 `appCompras_settings` (`UserSettings`) — Inicialización y preferencias globales sincronizadas
Un único documento por usuario con ID = `userId`. Todos los campos son **estándar (obligatorios en `firebase-blueprint.json` y `firestore.rules`)** con valores por defecto compatibles en caso de faltar en un documento heredado (migración transparente en la primera escritura tanto en `dbcompras` como en `dbcompras-dev`), y se replican en `localStorage` como caché espejo síncrona para arranque instantáneo sin parpadeos y uso offline:
- `ownerId`: igual a `userId` y `request.auth.uid` (inmutable, obligatorio).
- `seededDefaults`: booleano que indica si ya se crearon las ubicaciones iniciales (`SanAgus` y `Sejas`).
- `accentPreset`: preset de color de acento (`emerald`, `blue`, `amber`, `violet`, `teal`, `rose`, `indigo`, `black`; por defecto `'emerald'`). Sincronización bidireccional en vivo entre dispositivos.
- `sortPrefs`: mapa acotado (`<= 50` entradas, valores estrictamente limitados a `['updatedAt', 'alpha', 'lastCheckedAt']`) de clave de vista (`todo`, `favorites`, `catalog`, `history`, `list:<listId>`) a modo de orden (por defecto `{}`). Sincronización en vivo y limpieza automática de ubicaciones borradas.
- `lastAddListIds`: lista acotada (`<= 50` IDs válidos; por defecto `[]`) con las últimas ubicaciones usadas al añadir. **Solo se guarda al pulsar `Añadir`** (formulario o botón rápido del historial), nunca al alternar chips.
- `lastView`: objeto `{ tab: 'todo' | 'favorites' }` o `{ tab: 'list', listId }` (nunca `settings`; por defecto `{ tab: 'todo' }`). Se escribe al navegar y **se lee únicamente una vez al abrir la aplicación** (dentro de una ventana inicial y antes de cualquier interacción manual) para no provocar saltos de pantalla en sesiones abiertas simultáneamente.
- `createdAt`, `updatedAt`: timestamps de servidor.
- **Ajuste estrictamente local**: `appCompras_last_url_v1` (`lastUrl`) permanece siempre local en `localStorage` por dispositivo/instalación para no mezclar URLs entre entornos o espejos en modo sin conexión.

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
5. **Preferencias globales con caché espejo local**:
   - **Color de acento (`accentPreset`)** y **ordenación independiente por vista (`sortPrefs` para `todo`, cada `list:<id>`, `favorites`, `catalog` e `history`)**: se sincronizan en vivo en `appCompras_settings/{uid}` y se espejan en `localStorage` para arranque instantáneo y soporte offline.
   - **Últimas ubicaciones al añadir (`lastAddListIds`)**: se sincronizan en `appCompras_settings/{uid}` + `localStorage` **exclusivamente al pulsar `Añadir`** (no al alternar chips de ubicación).
   - **Última vista abierta (`lastView`)**: se guarda al cambiar de pestaña (excluyendo Configuración) y **solo se aplica una vez al arrancar la app** (antes de cualquier interacción del usuario y dentro de la ventana de inicio de 8 s) para evitar saltos de pantalla entre dispositivos abiertos a la vez.
   - **Compatibilidad y migración automática entre entornos**: `normalizeUserSettingsDoc()` rellena valores por defecto compatibles en memoria cuando falta cualquier campo en un documento heredado (sin sobrescribir el caché local hasta que exista valor en nube); en la primera escritura sobre ese documento (ya sea por cambio de preferencia, sembrado o copia Prod→Dev), `useSyncedPreferences` y `prodToDevSync` rellenan todos los campos estándar faltantes y eliminan el antiguo `defaultSort` con `deleteField()` en el mismo `updateDoc`, cumpliendo la regla estricta de 8 campos en `dbcompras` y `dbcompras-dev`. Además, las escrituras deduplican no-ops y degradan silenciosamente a caché local si hubiera una ventana temporal de despliegue.
6. **Sembrado inicial seguro**: solo cuando el usuario está online, sin escrituras pendientes y los 4 listeners confirman sincronización con servidor (`!fromCache`), si `seededDefaults === false` y tiene `0` ubicaciones, se crean en un único batch atómico `SanAgus` (`#059669`) y `Sejas` (`#2563EB`) y se marca `seededDefaults = true` (usando `batch.update` si el documento `settings` ya existía para conservar `createdAt` y preferencias previas).
7. **Borrado en cascada seguro**:
   - Eliminar una **ubicación** borra sus `ListEntry` asociados pero **conserva todos los productos en el catálogo**. Si el usuario estaba viendo esa ubicación, vuelve automáticamente a `"Todo"`.
   - Eliminar un **producto definitivamente** borra todos sus `ListEntry` activos en cualquier lista y elimina el `CatalogProduct` del catálogo y favoritos.
8. **Copias de seguridad JSON**: exporta e importa `lists`, `products` y `entries`. La importación fusiona por nombre normalizado sin borrar datos no incluidos, descarta entradas huérfanas, acota timestamps futuros (`clampPastTimestampMillis`) e ignora campos heredados obsoletos (`defaultSort`).
9. **Herramientas exclusivas de desarrollo**: *Copiar datos de producción a desarrollo* (limpia `dbcompras-dev` y copia exactamente `dbcompras` —incluyendo preferencias de `appCompras_settings` con `listId` remapeados— sin tocar producción) y *Cargar datos de ejemplo* están bloqueadas tanto por UI como por lógica fuera de `isDevDatabase`.

## 5. Vistas y Flujos Principales

- **Subcabecera fija unificada (`ShoppingSubHeader`) y navegación por deslizamiento**: pegada bajo la cabecera oscura sin ocultarse al hacer scroll; reúne los chips de `Todo` (con contador total), cada ubicación real con su color y contador propio, `Favoritos` (con contador), el buscador instantáneo, el selector de orden independiente por vista (sincronizado en la nube) y el botón principal `+ Añadir` en escritorio. En dispositivos táctiles se puede deslizar horizontalmente sobre la lista para recorrer los chips de izquierda a derecha y llegar finalmente a `Configuración` (deteniéndose en los extremos y centrando automáticamente el chip activo en la barra superior, sin añadir chip de Configuración). Toda la edición de ubicaciones se centraliza en Configuración. Recuerda la última vista visitada en Firestore + `localStorage` y la restaura únicamente al abrir la aplicación.
- **Vista de Lista (`ShoppingListView`) + Panel `Reponer rápido` (`QuickRestockRail`)**: lista directa de productos sin tarjetas intermedias redundantes. Cada fila muestra borde lateral del color de la tienda, botón circular táctil de tachado, nombre + cantidad condicional, etiqueta clicable de tienda (en vista `Todo`), estrella de favorito y botón editar. En pantallas anchas (`xl`) muestra un panel lateral fijo (`sticky top-28`) con los últimos 8 productos tachados: dentro de una ubicación repone a un toque en esa tienda; en `Todo` omite el nombre de tienda y al pulsar `+` abre `AddProductSheet` precargado con la última ubicación seleccionada por defecto (consistente con `Favoritos`).
- **Vista `Favoritos` (`FavoritesView`)**: mismo layout directo que las listas, mostrando cada favorito con su estrella, fecha explícita con año (`formatShortDateEs`, sin textos relativos como *«Hace 4 días»*), indicador de ubicaciones pendientes (`PendingLocationsText`) y botón `+ Añadir` que abre `AddProductSheet` precargado con ese producto y la última ubicación usada.
- **Hoja `Añadir producto` (`AddProductSheet` + `HistoryQuickPickList`)**: anclada en la parte superior en móvil (`100dvh`) y **sin abrir automáticamente el teclado virtual en móvil** para dejar visible de inmediato la lista de historial; formulario compacto en una fila con `Producto` amplio + `Cantidad` compacta (`104 px` en móvil / `124 px` en escritorio mediante `QuantityStepper` con botones `− / +` y texto libre como `500 g` o `2 litros`), estrella `Favorito` y botón `X` de cierre en cabecera oscura (más cierre por clic fuera o `Escape`, sin botón `Cancelar` redundante), barra inferior única con `UBIC.` y chips deslizables horizontalmente aprovechando el ancho extra a la izquierda seguidos del botón `Añadir` (o `Añadir (N)`) fijo a la derecha (guardando las ubicaciones elegidas en Firestore + `localStorage` solo al pulsar `Añadir`), más lista inferior de historial con orden sincronizado.
- **Modal `Editar` (`EditEntryModal`)**: diálogo compacto anclado arriba en móvil, sin barra lateral de color ni acciones redundantes (sin asignación a otras listas, sin borrado definitivo del catálogo y sin botón `Cancelar`, cerrándose con `X`, clic fuera o `Escape`), con `Producto` + `QuantityStepper` compacto (`104 px` / `124 px`) en una fila, estrella de favorito en cabecera y botón `Guardar` alineado a la derecha. Renombrar el producto actualiza su nombre globalmente en el catálogo y en todas las listas, mientras que la cantidad y la entrada editada son específicas de esa ubicación.
- **Vista `Configuración` (`SettingsView`)**:
  - **Cuenta, Aplicación y Apariencia** (`AccountAndSystemCard`, genérica, 3 subtarjetas).
  - **Gestión de Compras** (tarjeta con 2 subtarjetas: `LocationsManagerSection` con franja lateral de `5px`, botón `+ Nueva ubicación` que despliega un formulario editable en línea reutilizado con `LocationColorPicker` unificado y tonos automáticos al superar 8 ubicaciones; y `CatalogManagerSection` con barra compacta de filtro + orden sincronizado y fechas explícitas con año mediante `formatShortDateEs`).
  - **Respaldo y Mantenimiento** (`BackupAndDevToolsCard`, genérica, subtarjetas Exportar/Importar JSON + herramientas dev).

## 6. Mapa Modular de `appCompras` (`/src/features/shopping/`)

| Módulo | Responsabilidad |
| --- | --- |
| `config/collections.ts` | Nombres prefijados de las 4 colecciones Firestore (`appCompras_*`). |
| `types/shopping.ts` | Tipos de dominio (`UserSettings`, `UserSettingsSnapshotMeta`, `PersistedView`, `SortPrefsMap`), `FIELD_LIMITS`, `DEFAULT_LOCATIONS`, paleta `LOCATION_COLORS` sincronizada con `ACCENT_PRESET_LIST` y `pickNextLocationColor()` con degradación por tonos (> 8 ubicaciones). |
| `utils/normalize.ts` | Normalización anti-duplicados, sanitizadores, `stepQuantity`, `formatProductDisplay`, `formatShortDateEs`, `formatRelativeTimeEs` y `compareAlphaEs`. |
| `utils/viewPrefs.ts` | Valores por defecto compatibles (`buildDefaultUserSettings`, `normalizeUserSettingsDoc`, `buildCompletePreferenceFields`), sanitizadores acotados para Firestore (`sanitizeLastView`, `sanitizeSortPrefs`, `sanitizeLastAddListIds`), comparadores anti no-op y caché espejo en `localStorage`. |
| `hooks/useShoppingSubscriptions.ts` | Suscripciones en tiempo real a las 4 colecciones Firestore (normalizando documentos heredados de `settings` con valores por defecto compatibles y metadatos de backfill) con caché IndexedDB, estabilización de timestamps y reintento ante restauración transitoria. |
| `hooks/useSyncedPreferences.ts` | Hook dedicado a la sincronización bidireccional de las 4 preferencias estándar (`accentPreset`, `sortPrefs`, `lastAddListIds` y `lastView` solo en arranque) con backfill automático en la primera escritura sobre documentos heredados. |
| `services/backupService.ts` | Serialización, inspección y sanitización pura de copias JSON (sin dependencias del SDK Firebase para tests unitarios rápidos en Node). |
| `services/backupImportService.ts` | Escritura en Firestore por etapas (padres → hijos) de copias JSON ya validadas. |
| `services/prodToDevSync.ts` | Adaptador de dominio sobre `runProdToDevSync` para copia limpia Producción → Desarrollo (incluyendo preferencias completas remapeadas con valores por defecto compatibles). |
| `services/sampleDataService.ts` | Sembrado de datos de prueba exclusivo de desarrollo (`isDevDatabase`). |
| `store/useShoppingStore.tsx` | `ShoppingProvider`: sembrado inicial seguro, integración de `useSyncedPreferences` y acciones CRUD de ubicaciones, productos y entradas. |
| `components/ShoppingSubHeader.tsx` | Subcabecera fija unificada (chips de vistas/ubicaciones, filtro, orden y botón `+ Añadir` en escritorio). |
| `components/ShoppingListView.tsx` + `QuickRestockRail.tsx` | Lista principal de pendientes y panel lateral de reposición rápida en escritorio (`xl`). |
| `components/FavoritesView.tsx` | Vista directa de productos favoritos con fechas explícitas y alta precargada. |
| `components/AddProductSheet.tsx` + `HistoryQuickPickList.tsx` | Hoja de alta rápida con barra unificada de `UBIC.` + `Añadir` e historial filtrable. |
| `components/EditEntryModal.tsx` | Diálogo compacto de edición de nombre global y cantidad por ubicación. |
| `components/QuantityStepper.tsx`, `PendingLocationsText.tsx`, `SortControl.tsx`, `LocationColorPicker.tsx` | Piezas UI reutilizables compartidas entre vistas, modales y Configuración. |
| `components/SettingsView.tsx` + `settings/` | Configuración declarativa sobre `<CoreSettingsLayout />` con `LocationsManagerSection` y `CatalogManagerSection`. |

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
| Al cambiar el color de acento, el favicon de la pestaña del navegador seguía apareciendo verde. | `<link rel="icon" href="/favicon.ico" sizes="any">` permanecía intacto en `<head>`, mutar `.href` in-place no repinta el tab en Chromium/Safari y `icon.svg` no declaraba `width`/`height` para `<canvas>`. | Capturar todos los `<link rel="icon">` iniciales, reemplazarlos con nodos nuevos SVG + PNG (`32×32`, `192×192`), inyectar `width="512" height="512"` en `recolorIconSvg` y restaurar los enlaces originales al restablecer el tema. *(Verificado por test).* |

### Firebase, Offline y Reglas de Seguridad
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Error `403 permission-denied` en consola en cada arranque de la app. | Una sonda inicial `testConnection()` leía `test/connection` antes de iniciar sesión (denegado por default-deny). | No ejecutar lecturas a Firestore antes de que `authReady && user` estén confirmados. |
| Al quedarse sin cobertura aparecía *"base de datos completando una restauración"* junto al banner offline. | `isTransientFirestoreUnavailable` coincidía con errores offline y activaba `databaseRestoring` sin comprobar `navigator.onLine`. | No activar ni mostrar `databaseRestoring` cuando `!navigator.onLine`; el estado sin red corresponde exclusivamente a `OfflineBanner`. |
| Errores de desfase horario (`lastCheckedAt > request.time`) al importar backups o deshacer. | El reloj local del dispositivo puede ir segundos por delante del servidor de Firebase. | Acotar cualquier timestamp pasado con `clampPastTimestampMillis` (margen de seguridad `SAFE_CLOCK_SKEW_MS`) en un módulo puro sin SDK Firebase. |
| Riesgo de desincronizar correos permitidos entre frontend y Firestore. | Lista blanca definida en dos sitios (`app.identity.json` y `firestore.rules`). | Mantener test automático que falla el CI si `authorizedEmails` difiere entre ambos archivos. *(Verificado por test).* |
| Peligro de escribir datos de pruebas en producción desde AI Studio o local. | `firebase-applet-config.json` o una variable de entorno podía apuntar a producción. | Comprometer `firebase-applet-config.json` siempre apuntando a la BD dev y blindar `isDevelopmentRuntime()` en `src/core/firebase/config.ts`. *(Verificado por test).* |
| Intentos de acceso con cuentas Google no autorizadas dejaban usuarios creados en *Firebase > Authentication*. | `signInWithPopup` registra el usuario antes de devolver el correo; llamar solo a `signOut` no borra esa cuenta. | En `signInWithGoogle`, esperar al resultado antes de cerrar sesión en `onAuthStateChanged`, comprobar `getAdditionalUserInfo(result)?.isNewUser === true` y ejecutar `deleteUser(result.user)` solo para cuentas recién creadas (protegiendo así cuentas preexistentes de otras apps en el proyecto compartido). |
| Sincronizar preferencias en Firestore podía causar parpadeos al arrancar, saltos de pestaña entre dispositivos abiertos, valores envenenados en mapas dinámicos o rechazos al actualizar documentos heredados de producción. | Leer preferencias solo desde Firestore retrasa el primer pintado; aplicar `lastView` en cada snapshot cambia de pantalla en mitad de una sesión; un documento previo sin campos nuevos o con `defaultSort` falla reglas estrictas de `hasAll`/`hasOnly`. | Definir los 4 campos de preferencia como **estándar requeridos** en `firebase-blueprint.json` y `firestore.rules` (validando también `prefs.values().hasOnly(...)`), normalizar lecturas heredadas con valores por defecto compatibles (`normalizeUserSettingsDoc`), realizar *backfill* automático de campos faltantes + limpieza de `defaultSort` con `deleteField()` en la primera escritura (`useSyncedPreferences`, sembrado y `prodToDevSync`), conservar `localStorage` como caché espejo síncrona e hidratar `lastView` solo una vez al abrir la app. *(Verificado por tests funcionales y de seguridad).* |

### Interfaz React y Plantilla
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Al escribir en `AddProductSheet`, el texto se borraba solo si llegaba un snapshot de Firestore. | El `useEffect` de inicialización del formulario dependía de `lists` y reiniciaba todos los campos al cambiar la referencia del array. | Inicializar formularios solo en la transición `open: false → true` (`wasOpenRef`), separando la validación de IDs seleccionados. |
| Al pulsar la estrella de favorito dentro de `EditEntryModal`, no cambiaba visualmente hasta cerrar. | El modal renderizaba el snapshot congelado recibido por props (`item`) en lugar del estado vivo del store. | Leer las entidades vivas desde el store (`products.find(...)`, `entries.find(...)`) usando la prop solo como referencia/fallback. |
| Al limpiar una coincidencia exacta en `AddProductSheet`, el botón `Favorito` quedaba activado por error. | El efecto sincronizaba `isFavorite` al entrar en coincidencia, pero no lo restablecía al salir. | Rastrear el ID sincronizado (`syncedMatchIdRef`) y restablecer `isFavorite = false` cuando la coincidencia desaparece. |
| Filtraciones de texto o estructura del dominio dentro de `/src/core/`. | Copias de frases específicas (*"tus listas"*, comentarios de otra app) o secciones de Configuración duplicadas. | Usar `<CoreSettingsLayout />` + `<SettingsSection />` en todas las secciones y blindar `/src/core/` con tests de cero imports a `/features/` y cero palabras del dominio. *(Verificado por test).* |
| En móvil, el teclado virtual tapaba los campos al abrir diálogos anclados abajo (`items-end`). | Las hojas tipo *bottom sheet* empujaban los inputs hacia la mitad inferior de la pantalla. | Anclar los diálogos con entrada de texto en la parte superior en móvil (`items-start sm:items-center pt-4 max-h-[calc(100dvh-2rem)]`) para dejar siempre libre la zona del teclado. |
| Al hacer scroll en escritorio (`xl`), el panel lateral `Reponer rápido` quedaba cortado bajo la subcabecera fija. | `aside` usaba `sticky top-18` calculado solo para la cabecera oscura, sin contar la altura de la subcabecera fija. | Ajustar el desplazamiento superior de los paneles laterales `sticky` sumando cabecera + subcabecera (`sticky top-28`). |
| Desde `Todo`, «Reponer rápido» añadía siempre a la primera ubicación (`SanAgus`) aunque la última usada fuera otra. | Se usaba `activeList ?? lists[0]` como destino silencioso cuando no había ubicación activa. | En una ubicación concreta, reponer a un toque en esa tienda; en vistas agregadas (`Todo`, `Favoritos`), abrir el diálogo precargado con la última ubicación seleccionada en `localStorage`. |
| Fechas relativas (*«Hace 4 días»*) resultaban ambiguas en Catálogo y Favoritos. | Se usaba `formatRelativeTimeEs` en lugar de una fecha calendario explícita. | Usar `formatShortDateEs` (día, mes y año, p. ej. `21 nov 2026`) en listados persistentes de Catálogo y Favoritos. *(Verificado por test).* |
| La paleta de acento y los colores de ubicaciones divergían y al crear más de 8 ubicaciones se repetían colores. | Se mantenían dos arrays separados y sin variantes de tono. | Derivar `LOCATION_COLORS` directamente de `ACCENT_PRESET_LIST` (8 colores de alto contraste terminando en `black`) con 3 tonos por familia (`Claro`/`Base`/`Oscuro`) y asignación automática en `pickNextLocationColor`. *(Verificado por test).* |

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
