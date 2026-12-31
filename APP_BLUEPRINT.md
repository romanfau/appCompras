# APP_BLUEPRINT — Plantilla de Arquitectura y Especificación de `appCompras`

> **Propósito de este documento**
> Este documento cumple dos objetivos complementarios:
> 1. **Replicar `appCompras` íntegramente** (usando las Partes I, II y III).
> 2. **Construir una aplicación nueva con otro dominio** manteniendo exactamente la misma arquitectura en dos capas, estilo visual, motor PWA offline-first, seguridad Firebase, pruebas automáticas y lecciones aprendidas: conserva la **Parte I** y la **Parte III**, y sustituye únicamente la **Parte II** definiendo el nuevo dominio con la misma estructura.
>
> **Estado de referencia**: `appCompras v1.5.2` · **Mantenimiento**: actualizar la Parte III cada vez que se descubra o resuelva un fallo relevante para evitar repetirlo en futuras apps.

---

# PARTE I — BASE GENÉRICA REUTILIZABLE (PLANTILLA)

Todo lo descrito en esta parte es **100 % independiente del dominio** y vive aislado en `/src/core/`, la configuración raíz del repositorio y los workflows de CI/CD.

## 1. Stack Tecnológico, Build y Principios

- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react`.
- **Compilación Vite 8 (`vite.config.ts`)**:
  - Resolución de rutas moderna con `import.meta.dirname` (sin `__dirname`).
  - **Plugins propios incluidos en plantilla**:
    - `sync-html-identity`: sincroniza automáticamente `<html lang>`, `<title>`, `meta[name="description"]`, `og:title`, `og:description`, `theme-color` y `apple-mobile-web-app-title` en `index.html` a partir de `app.identity.json`.
    - `emit-version-json`: expone `/version.json` en dev y genera `dist/version.json` (`{ version, buildId }`) en cada build para detección fiable de nuevas versiones.
    - `copy-unbundled-src-assets`: copia `src/assets` si existe y, cuando `VITE_GITHUB_PAGES=true`, genera `404.html` + `.nojekyll`.
  - **Code splitting (Rolldown)**: `build.rolldownOptions.output.codeSplitting` separa `vendor-firebase`, `vendor-react` y `vendor-icons`; además las vistas secundarias pesadas (como `SettingsView`) se cargan bajo demanda con `React.lazy` + `Suspense`.
- **PWA & Offline-first**: `vite-plugin-pwa` en modo `registerType: 'prompt'` con Workbox, persistencia de sesión Firebase Auth en IndexedDB, caché multi-pestaña de Firestore en IndexedDB (`persistentLocalCache` + `persistentMultipleTabManager`), cola offline en `localStorage` con resolución de conflictos **LWW (*Last-Write-Wins*)** por marca de tiempo real y sincronización instantánea entre pestañas abiertas mediante el evento nativo `storage`.
- **Backend / Datos**: Firebase Authentication (Google Sign-In con `signInWithPopup`) y Cloud Firestore con reglas endurecidas (`firestore.rules`) validadas con `@firebase/eslint-plugin-security-rules`.
- **Scripts de calidad (`package.json`)**:
  - `npm run dev` — servidor de desarrollo en puerto `3000`.
  - `npm run lint` — comprobación de tipos (`tsc --noEmit`).
  - `npm run lint:rules` — auditoría estática de `firestore.rules` (`eslint firestore.rules`).
  - `npm test` — tests unitarios, de seguridad e invariantes (`tsx --test tests/*.test.ts`).
  - `npm run verify` — ejecuta `lint` + `lint:rules` + `test` en cadena (puerta obligatoria en local y CI).
  - `npm run build` — build de producción + generación de Service Worker, manifiesto y `version.json`.
- **Política de versionado (SemVer `MAYOR.MENOR.PARCHE`)**:
  - **Apps nuevas en desarrollo inicial**: arrancar en `0.1.0` (`0.1.x` para parches, `0.2.0` para nuevas funciones) y pasar a `1.0.0` al declarar la primera versión estable para producción.
  - **En producción**: `PARCHE` para correcciones y ajustes menores, `MENOR` para nuevas funciones compatibles con los datos existentes y `MAYOR` para cambios que rompen compatibilidad. Nunca retroceder el número de versión.
  - La versión vive en `package.json` y sus *fallbacks* en `vite.config.ts` y `src/core/config/appConfig.ts` (verificados sincronizados por test).

## 2. Fuente Única de Identidad y Secuencia de Arranque

### 2.1 `/app.identity.json`
Toda la parametrización de marca, PWA, tema, acceso y bases de datos se centraliza en `/app.identity.json`, consumido tanto en tiempo de compilación (`vite.config.ts`) como en tiempo de ejecución (`src/core/config/appConfig.ts`):

- **Identidad y textos**: `appName`, `devAppName`, `shortName` (<= 12 chars), `devShortName` (<= 12 chars), `titleSubtitle`, `description` (SEO / OpenGraph / `metadata.json`), `manifestDescription` (texto mostrado al instalar la PWA, en `<LoginView />` y en Configuración), `productionUrl`, `lang`.
- **Aislamiento de prefijos**: `storagePrefix` (claves de `localStorage`) y `collectionPrefix` (prefijo obligatorio para todas las colecciones Firestore dentro de un proyecto Firebase compartido).
- **Tema de acento**: `theme.accentPreset` (`emerald`, `blue`, `amber`, `violet`, `teal`, `rose`, `indigo`, `black`), `themeColor`, `backgroundColor`, `accentColor`.
- **Control de acceso**: `authorizedEmails` (0 correos = cualquier cuenta de Google verificada con datos privados por UID; 1 correo = uso exclusivo; 2+ correos = acceso restringido multiusuario). Debe coincidir exactamente con `authorizedEmails()` en `firestore.rules`.
- **Bases de datos Firebase**: `firebase.managedProjectId`, `firebase.prodDatabaseId`, `firebase.devDatabaseId`.

### 2.2 Arranque sin parpadeos (`src/main.tsx` + `src/index.css`)
- **`src/main.tsx`** ejecuta **síncronamente antes de `createRoot().render(<App />)`**:
  1. `initAccentTheme()` — aplica las variables CSS `--accent-50..950` desde caché local (o defecto de `app.identity.json`) y actualiza el favicon/manifiesto antes del primer pintado.
  2. `initPwaUpdateManager()` — registra el Service Worker en modo `prompt` y activa el sondeo de actualizaciones.
- **`src/index.css`** conecta Tailwind CSS v4 (`@import "tailwindcss";`) con el sistema de acentos mediante `@theme inline { --color-accent-50: var(--accent-50); ... --color-accent-950: var(--accent-950); }`, define las familias `--font-display` y `--font-sans`, utilidades de soporte móvil (`.pt-safe`, `.no-scrollbar`), animaciones suaves (`.animate-slide-up`, `.animate-swipe-in-right`, `.animate-swipe-in-left`) y respeta `@media (prefers-reduced-motion: reduce)`.

## 3. Arquitectura en Dos Capas (`/src/core` vs `/src/features`)

Regla estricta verificada por tests automáticos: **`/src/core/` nunca puede importar nada de `/src/features/` ni contener textos o identificadores específicos de una app concreta.**

### Capa 1 — Núcleo reutilizable (`/src/core/`)
| Módulo | Responsabilidad |
| --- | --- |
| `config/appConfig.ts` | Expone `APP_CONFIG`, `APP_VERSION`, `isDevelopmentRuntime()`, `isEmailAuthorized()`, `getAccessModeSummary()` y `getAppBranding()`. |
| `firebase/config.ts` | Inicializa Firebase, Auth persistente y Firestore offline; enruta automáticamente a `devDatabaseId` en dev/localhost/AI Studio y a `prodDatabaseId` en Hosting de producción; expone `collectionName(suffix)`, `isDevDatabase`, `firestoreDatabaseId`, `isTransientFirestoreUnavailable()` y `prodSyncSourceDb` (solo lectura en dev). |
| `firebase/firestoreHelpers.ts` | `commitFirestoreWrite` (resolución optimista < 450 ms para respuesta instantánea offline con captura segura de errores diferidos), `commitChunkedBatches` (lotes seguros de <= 350 operaciones) y `getFirestoreErrorCode`. |
| `store/useAppCore.tsx` | `AppCoreProvider` + `useAppCore()`: sesión Google + lista blanca (con borrado automático de cuentas recién creadas no autorizadas), cola global de toasts con soporte *Deshacer*, agregación multi-colección de `hasPendingWrites`/`isFromCache`, gestión de `databaseRestoring` + `listenerEpoch` y reconexión automática al recuperar red. |
| `pwa/pwaUpdateManager.ts` | Registro del Service Worker en modo `prompt`, comprobación activa de `/version.json` + SW al arrancar, volver a la pestaña, recuperar foco y reconectar; activación en 1 clic con limpieza segura de precache obsoleto si hace falta. |
| `sync/offlineLwwQueue.ts` | Primitivas genéricas de cola offline en `localStorage` con resolución de conflictos **LWW (*Last-Write-Wins*)** por marca de tiempo real (`resolveLwwConflict`), suscripción multi-pestaña al evento nativo `storage` (`subscribeCrossTabStorage`) y bloqueo cooperativo entre pestañas (`acquireCrossTabLock` / `releaseCrossTabLock`) para reproducir mutaciones offline sin duplicados. |
| `theme/accentThemes.ts` + `dynamicAppIcon.ts` | 8 paletas completas (`50..950`) en orden de alto contraste (incluyendo `black` monocromo en lugar de `slate`), variantes de 3 tonos por familia (`getAccentToneVariants`, `findAccentPresetByHex`), aplicación antes del primer pintado con `--accent-*`, sincronización instantánea entre pestañas vía evento `storage`, puente desacoplado de persistencia en la nube (`registerAccentPersistenceHandler`, `syncAccentPresetFromCloud`) sin bucles de escritura y sincronización automática del favicon (reemplazando todos los `<link rel="icon">` incluido `favicon.ico`), `apple-touch-icon` y manifiesto PWA *Blob* reversible a partir de `/icon.svg`. |
| `hooks/` | 6 hooks reutilizables: `useAccentTheme` (tema de acento reactivo), `useEscapeKey` (cierre accesible con tecla `Escape`), `useHorizontalSwipe` (navegación táctil horizontal sin interferir con scroll vertical, barras interiores ni modales), `useOnlineStatus` (conectividad en vivo), `usePWAInstall` (detección de ejecución standalone y estado del Service Worker sin interceptar el menú nativo del navegador) y `usePWAUpdate` (estado y activación de actualizaciones PWA). |
| `utils/` | `timeHelpers.ts` (`clampPastTimestampMillis` puro sin SDK Firebase), `appUrl.ts` (recuerda la última URL online en `localStorage` para mostrarla sin cobertura) y `clipboard.ts` (`copyTextToClipboard` con respaldo compatible con iframes). |
| `services/genericBackupService.ts` | Motor genérico de exportación/importación JSON versionada (`serializeBackupJson`, `parseBackupEnvelope`) con límite de 5 MB, límite de 5000 registros e inspección previa para confirmación. |
| `services/genericProdToDevSync.ts` | Motor genérico `runProdToDevSync` de copia limpia unidireccional Producción → Desarrollo por fases (`deleteStages` hijo→padre, `writeStages` padre→hijo con `awaitServerAck: true`, `createContext` para remapeo de IDs y `afterSync` con acceso de solo lectura a `source` para clonar preferencias remapeadas). |
| `components/CoreLayout.tsx` | Carcasa completa: splash de hidratación de sesión, puerta `<LoginView />`, cabecera oscura fija con ranura `subHeader` fija pegada debajo, soporte de gestos horizontales en `<main>` con zona segura inferior, banner de actualización PWA, banner offline, aviso de restauración de BD (solo online), `floatingAction`, `overlays` y `<ToastContainer />`. |
| `components/settings/` | `CoreSettingsLayout` + `SettingsSection` + `AccountAndSystemCard` (cuenta, identidad/versión/`manifestDescription`, red/PWA/IndexedDB, infraestructura Firebase, lista completa de colecciones, URL con botón contiguo de copiar en color de acento y subtarjeta de **Cola offline Last-Write-Wins** con contador de pendientes y botón *Sincronizar ahora*) + `AppearanceAndInstallSubcard` (selector de acento sincronizado + guía textual de instalación en iOS/Android sin botón de instalación) + `BackupAndDevToolsCard` (backup JSON y herramientas dev). |
| `components/` auxiliares | `LoginView`, `ConnectivityBadge` + `OfflineBanner`, `UpdateAvailableBanner`, `ToastContainer`, `ConfirmDialog`, `ErrorBoundary`. |

### Capa 2 — Dominio particular (`/src/features/<dominio>/`)
Cada nueva app implementa únicamente su carpeta de dominio con esta estructura:
- `config/collections.ts`: nombres de colecciones construidos con `collectionName(...)`.
- `types/<dominio>.ts`: interfaces TypeScript y constantes `FIELD_LIMITS` sincronizadas con `firebase-blueprint.json` y `firestore.rules`.
- `utils/`: lógica pura sin SDK Firebase (normalización, sanitización, formato, planificadores de mutación, preferencias locales/espejo) fácilmente testeable en Node.
- `hooks/`: suscripciones en tiempo real a Firestore y sincronización de preferencias aisladas del store principal.
- `services/`: adaptadores de dominio sobre `genericBackupService`, `genericProdToDevSync`, importación en Firestore y datos de prueba dev.
- `store/`: `<DomainProvider>` que consume `useAppCore()` y expone estado y acciones CRUD limpias.
- `components/`: vistas principales, subcomponentes reutilizables, modales/hojas y `<SettingsView />` declarativo sobre `<CoreSettingsLayout />`.

## 4. Contratos de Integración Core ↔ Dominio

Para construir una nueva app sobre la plantilla, el dominio se enchufa al núcleo mediante 5 contratos explícitos:

1. **Árbol raíz en `src/App.tsx`**:
   ```tsx
   <ErrorBoundary>
     <AppCoreProvider>
       <DomainProvider>
         <DomainWorkspace />
       </DomainProvider>
     </AppCoreProvider>
   </ErrorBoundary>
   ```
   `SettingsView` se importa con `React.lazy(...)` envuelto en `<Suspense>` para no penalizar el arranque inicial.
2. **Ranuras de `<CoreLayout>`**:
   - `brandIcon`, `onBrandClick`, `onSettingsClick`, `isSettingsActive`
   - `headerActions` (opcional, antes de `ConnectivityBadge`)
   - `subHeader` (barra fija pegada bajo la cabecera oscura: chips de navegación, filtro, orden, acciones de vista)
   - `mainTouchHandlers` (salida de `useHorizontalSwipe`)
   - `floatingAction` (CTA móvil en zona del pulgar con `env(safe-area-inset-bottom)`)
   - `overlays` (modales y hojas montados fuera de `<main>`)
3. **Contrato de `useAppCore()` para el store/hooks del dominio**:
   - **Sesión**: `user`, `authReady`, `authBusy`, `signInWithGoogle`, `signOut`.
   - **Sincronización y resiliencia**: cada listener Firestore reporta su estado mediante `reportSyncMeta(sourceKey, { hasPendingWrites, isFromCache })`, se reinicia al cambiar `listenerEpoch`, llama a `resetSyncMeta()` al cerrar sesión, usa `handleAsyncSyncError` en `commitFirestoreWrite` y activa `setDatabaseRestoring(true)` únicamente ante `isTransientFirestoreUnavailable(err) && navigator.onLine`.
   - **Feedback global**: `pushToast({ message, tone, undoLabel, onUndo }, durationMs)`.
4. **Configuración declarativa con `<CoreSettingsLayout>`**:
   - Pasa `collections={Object.values(DOMAIN_COLLECTIONS)}` para que `AccountAndSystemCard` muestre automáticamente el inventario exacto de colecciones Firestore.
   - Inyecta las tarjetas de gestión propias del dominio en `sections={[() => <SettingsSection ... />]}`.
   - Conecta `backup={{ ... }}` para habilitar Exportar/Importar JSON y, solo en desarrollo (`isDevDatabase`), las herramientas de *Copiar Producción → Desarrollo* y *Datos de ejemplo*.
5. **Puente de tema de acento en la nube (sin acoplamiento inverso)**:
   - El hook de preferencias del dominio registra un callback con `registerAccentPersistenceHandler(fn)` al montar y llama a `syncAccentPresetFromCloud(preset)` al recibir cambios remotos desde Firestore. Así `core` actualiza la nube sin conocer el esquema de `config` del dominio y sin provocar bucles de escritura.

## 5. Patrón de Preferencias: Local vs Global Sincronizado

Regla de diseño probada para decidir dónde y cuándo guardar cada ajuste en futuras apps:

| Categoría | Almacenamiento | Comportamiento | Ejemplos |
| --- | --- | --- | --- |
| **Visuales y de vista** | Firestore (`{prefix}config/{uid}`) + espejo `localStorage` | Sincronización bidireccional en vivo; `localStorage` garantiza arranque sin parpadeo y modo offline. | `accentPreset`, `sortPrefs` por vista. |
| **Memoria de última acción** | Firestore + espejo `localStorage` | Se guarda **únicamente al confirmar la acción principal** (ej. al pulsar *Añadir*), nunca al alternar opciones intermedias. | `lastAddListIds`. |
| **Última vista abierta** | Firestore + espejo `localStorage` | Se guarda al navegar (nunca `settings`) y **se lee solo una vez al abrir la app** (antes de cualquier interacción manual y dentro de una ventana inicial de 8 s) para evitar saltos de pantalla entre dispositivos abiertos simultáneamente. | `lastView`. |
| **Estrictamente local por dispositivo/entorno** | Solo `localStorage` | No se sincroniza en la nube porque depende de la instalación, dominio o entorno actual. | `lastUrl` (URL activa recordada para modo offline). |

**Evolución segura de `config` entre Dev y Prod**:
- Declarar todos los campos de preferencia como **estándar requeridos** en `firebase-blueprint.json` y `firestore.rules` (con cotas de tamaño y enums/listas permitidas en mapas y arrays).
- Al leer documentos heredados o incompletos, aplicar un normalizador (`normalizeUserSettingsDoc`) que rellene en memoria valores por defecto compatibles sin pisar el caché local hasta que exista dato en nube.
- En la primera escritura sobre un documento heredado, hacer *backfill* completo de todos los campos estándar faltantes y limpiar campos obsoletos con `deleteField()` en el mismo `updateDoc` (evitando rechazos por `hasAll`/`hasOnly`), deduplicando *no-ops* y degradando con seguridad al caché local ante ventanas transitorias.

## 6. Guía Visual y de Experiencia de Usuario (UX)

- **Tipografía y densidad**:
  - **Fuentes web fijas (Google Fonts)**: `Plus Jakarta Sans` para títulos y marca (`.font-display`) y `DM Sans` para interfaz y cuerpo, cacheadas offline por Workbox (`CacheFirst`). Preferir fuentes web fijas frente a fuentes del sistema asegura identidad visual coherente entre apps derivadas y métricas idénticas en Android, iOS y escritorio.
  - **Densidad base y palancas de compacidad**: la escala y espaciados por defecto priorizan el uso táctil cómodo en móvil. Si una app futura requiere mayor densidad (p. ej. inventarios o tablas), ajustar tamaño, interlineado y `padding` sobre estas mismas fuentes fijas —o `Inter`— y aplicar `tabular-nums` en cantidades, contadores y fechas para alinear cifras sin añadir una tercera fuente monoespaciada.
- **Superficies y contraste**: fondo claro neutro (`bg-slate-50`), tarjetas blancas limpias (`bg-white border border-slate-200 rounded-xl shadow-xs`), cabecera fija oscura (`bg-slate-900 text-white`) y botones principales con el color de acento (`bg-accent-600 hover:bg-accent-500 text-white`).
- **Distinción visual Dev vs Prod**:
  - **Producción**: nombre de la app en blanco y versión discreta (`text-slate-400`); herramientas de desarrollo ocultas.
  - **Desarrollo**: nombre `devAppName` y versión envueltos en resaltado suave del color de acento (`bg-accent-100 text-accent-950 border-accent-200/90`, versión en `text-accent-700`); herramientas de desarrollo visibles únicamente en Configuración.
- **Navegación y Configuración**:
  - Acceso a Configuración exclusivamente mediante el **avatar del usuario** (un toque abre Configuración y un segundo toque regresa a la vista anterior, con respaldo seguro a la vista inicial si la lista previa fue borrada) y opcionalmente tocando el indicador de conectividad, evitando recargar la cabecera con iconos extra. En la tarjeta *Estado y entorno Firebase*, el estado de red se muestra con iconos de nube (`Cloud` / `CloudOff`).
  - Subcabecera fija (`sticky`) compacta pegada bajo la cabecera oscura (`subHeader` en `<CoreLayout />`) con navegación, filtro, orden y acciones contextuales siempre visibles.
  - Pestaña de Configuración estructurada con `<CoreSettingsLayout />` en 3 tarjetas blancas sin numerar con subtarjetas interiores (`bg-slate-50`):
    - **Cuenta, Aplicación y Apariencia** (núcleo: cuenta, identidad/versión, red/PWA/Firebase/colecciones/URL, color de acento e instalación PWA).
    - **Gestión específica del dominio** (subtarjetas propias de la app).
    - **Respaldo y Mantenimiento** (Backup JSON + herramientas dev).
- **Mobile-first y accesibilidad**:
  - Botón flotante principal en la zona del pulgar en móvil (`sm:hidden`) respetando `env(safe-area-inset-bottom, 0px)` en el botón flotante, la pila de toasts y el relleno inferior de `<main>`; botón integrado en barra superior en escritorio.
  - Modales y hojas con entrada de texto anclados en la **parte superior en móvil** (`items-start sm:items-center pt-4 max-h-[calc(100dvh-2rem)]`) para que el teclado virtual nunca tape los campos, con cierre limpio mediante `X` en cabecera, clic fuera o `Escape` (sin botones `Cancelar` redundantes en diálogos de alta/edición para aprovechar el ancho en móvil), acción principal alineada a la derecha y sin autoenfoque inicial en pantallas táctiles móviles cuando el diálogo incluye una lista de selección rápida debajo.
  - En listas móviles, evitar disparar modales de edición al tocar el texto del elemento (reservar la edición a un botón explícito) para prevenir aperturas accidentales al hacer scroll o tachar.
  - Áreas táctiles generosas (`min-h-[40px]` / filas `min-h-[52px]`), soporte `Escape` (`useEscapeKey`), envío con `Enter`, **confirmaciones de borrado inline** (sin modal) en listas de gestión dentro de Configuración para agilizar la limpieza, y `ConfirmDialog` reservado a operaciones globales críticas (cerrar sesión con cambios offline pendientes, importar backup JSON o sobrescribir dev desde prod).

## 7. Seguridad, Aislamiento de Entornos, Testing y CI/CD

### 7.1 Aislamiento Dev / Prod y Control de Acceso
- `firebase-applet-config.json` apunta **siempre** a la base de desarrollo (`devDatabaseId`). `isDevelopmentRuntime()` fuerza la base dev en `localhost`, `127.0.0.1`, `*.local`, `ais-dev-*`, `ais-pre-*` y `*.ai.studio` incluso ante una variable de entorno equivocada.
- Cuando `authorizedEmails` tiene lista blanca, cualquier intento con una cuenta Google no autorizada se rechaza antes de montar listeners de Firestore; si la cuenta se creó en ese mismo intento (`isNewUser === true`), se elimina automáticamente de Firebase Authentication (`deleteUser`) antes de cerrar sesión, protegiendo cuentas preexistentes de otras apps del proyecto compartido.

### 7.2 Reglas de Firestore (`firestore.rules`) y Cabeceras HTTP (`firebase.json`)
- **Firestore default-deny**: `match /{document=**} { allow read, write: if false; }`. Solo se abren colecciones prefijadas (`{collectionPrefix}*`), con validación estricta de esquema (`hasAll` + `hasOnly`), tamaños máximos, tipos, inmutabilidad de campos clave (`id`, `ownerId`, `createdAt`), verificación de `request.time` y validación de integridad referencial (`existsAfter` / `getAfter`).
- **Cabeceras de seguridad globales en `firebase.json` (`"**"`)**:
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: SAMEORIGIN`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
  - `Cross-Origin-Opener-Policy: same-origin-allow-popups` (necesario para Google Sign-In popup)
- **Política de caché HTTP en `firebase.json`**:
  - `Cache-Control: no-cache, no-store, must-revalidate` en `"/"` y `"/@(index.html|sw.js|registerSW.js|manifest.webmanifest|version.json)"`.
  - `Cache-Control: public, max-age=31536000, immutable` en `"/assets/**"`.

### 7.3 Estrategia de Tests Automáticos (`/tests/`)
Toda app derivada debe mantener tres niveles de tests rápidos en Node (`tsx --test tests/*.test.ts`, sin necesidad de emulador pesado para CI instantáneo):
1. **Tests de lógica pura de dominio**: normalización, planificadores de mutación, backups JSON, preferencias y formateadores (módulos desacoplados del SDK Firebase).
2. **Tests estáticos de seguridad (`firestoreRulesSecurity.test.ts`)**: verifican *default-deny*, autenticación y propiedad (`ownerId`), inmutabilidad, validación de mapas/arrays acotados, integridad referencial y concordancia con `firebase-blueprint.json`.
3. **Tests invariantes de plantilla (`templateInvariants.test.ts`)**: garantizan que `src/core/` no importa de `src/features/` ni contiene texto del dominio, que `authorizedEmails` coincide entre `app.identity.json` y `firestore.rules`, que `firebase-applet-config.json` apunta a dev, que las colecciones mostradas en Configuración coinciden exactamente con `firebase-blueprint.json` y `firestore.rules`, que `package.json`/`vite.config.ts`/`appConfig.ts` comparten versión, que `manifest.name` no lleva número de versión, que `firebase.json` aplica cabeceras no-cache y seguridad y que no hay assets huérfanos en `public/`.

### 7.4 Workflows GitHub Actions (`.github/workflows/`) y OIDC (WIF)
- **`ci.yml`**: en PRs y `push` a `dev`/`develop` ejecuta `npm run lint`, `npm run lint:rules`, `npm test` y `npm run build` apuntando a `prodDatabaseId`.
- **`sync-firestore-rules.yml`**: al cambiar `firestore.rules` o `firebase.json` en `dev`/`develop` (o manual), valida y despliega las reglas simultáneamente en **dev y prod**.
- **`deploy.yml`**: al hacer `push` a `main`/`master` (o manual), ejecuta toda la verificación, compila con `VITE_FIRESTORE_DATABASE_ID=<prodDatabaseId>` y despliega `firestore:rules,hosting` en Firebase.
- **`deploy-github-pages.yml`** *(opcional, deshabilitado por defecto en repos privados)*: plantilla lista para publicar en GitHub Pages (`VITE_GITHUB_PAGES=true`) si una futura app vive en un repositorio público.
- **Autenticación sin claves JSON (Workload Identity Federation / OIDC)**: cuenta de servicio restringida al repositorio GitHub con los 5 roles IAM mínimos: `roles/firebasehosting.admin`, `roles/firebaserules.admin`, `roles/firebase.viewer`, `roles/datastore.viewer` y `roles/serviceusage.serviceUsageConsumer`.

---

# PARTE II — ESPECIFICACIÓN PARTICULAR DE `appCompras`

> **Cómo usar esta parte**:
> - Para **replicar `appCompras`**, implementa exactamente lo especificado a continuación sobre la Parte I.
> - Para **crear otra app diferente**, sustituye esta Parte II describiendo el objetivo, entidades, relaciones, reglas de negocio, vistas y mapa modular del nuevo dominio.

## 1. Objetivo de la Aplicación

**`appCompras`** es una PWA privada *mobile-first* para gestionar las listas de compra del hogar organizadas por **ubicaciones/tiendas reales** (como *SanAgus*, *Sejas*, *Mercado* o *Farmacia*), manteniendo una **memoria persistente de productos** (catálogo, historial de últimas compras y favoritos) que permite añadir o reponer artículos en segundos y usar la app sin cobertura dentro de los comercios.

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
- `comment`: comentario opcional por producto y ubicación (0–160 chars; por defecto `""`, ej. `"25% de descuento"`, `"Oferta válida hasta final de mes"`). Compatible con documentos heredados sin el campo (por defecto `""` al leer y relleno automático al actualizar).
- `createdAt`, `updatedAt`: timestamps de servidor.

### 2.4 `appCompras_config` (`UserSettings`) — Inicialización y preferencias globales sincronizadas
Un único documento por usuario con ID = `userId`. Todos los campos son **estándar (obligatorios en `firebase-blueprint.json` y `firestore.rules`)** con valores por defecto compatibles y migración transparente en `dbcompras` y `dbcompras-dev`:
- `ownerId`: igual a `userId` y `request.auth.uid` (inmutable, obligatorio).
- `seededDefaults`: booleano que indica si ya se crearon las ubicaciones iniciales (`SanAgus` y `Sejas`).
- `accentPreset`: preset de color de acento (`emerald`, `blue`, `amber`, `violet`, `teal`, `rose`, `indigo`, `black`; por defecto `'emerald'`). Sincronización en vivo entre dispositivos.
- `sortPrefs`: mapa acotado (`<= 50` entradas, valores en `['updatedAt', 'alpha', 'lastCheckedAt']`) de clave de vista (`todo`, `favorites`, `catalog`, `history`, `list:<listId>`) a modo de orden (por defecto `{}`). Sincronización en vivo y limpieza automática de ubicaciones borradas.
- `lastAddListIds`: lista acotada (`<= 50` IDs válidos; por defecto `[]`) con las últimas ubicaciones usadas al añadir. **Solo se guarda al pulsar `Añadir`**, nunca al alternar chips.
- `lastView`: objeto `{ tab: 'todo' | 'favorites' }` o `{ tab: 'list', listId }` (nunca `settings`; por defecto `{ tab: 'todo' }`). Se escribe al navegar y **se lee solo una vez al abrir la app**.
- `createdAt`, `updatedAt`: timestamps de servidor.
- **Ajuste estrictamente local**: `appCompras_last_url_v1` (`lastUrl`) permanece local en `localStorage` por dispositivo/instalación.

## 3. Relaciones entre Elementos

```text
ShoppingList (appCompras_lists) 1 ───────< N ListEntry (appCompras_entries) N >─────── 1 CatalogProduct (appCompras_products)
                                                │
                                                ├─ id = listId__productId
                                                ├─ quantity (independiente por ubicación)
                                                └─ comment (independiente por ubicación, ej. ofertas)

User (Firebase Auth uid) 1 ──────── 1 UserSettings (appCompras_config/{uid})
```

- Un **mismo producto** puede estar pendiente a la vez en varias ubicaciones con **cantidades distintas** (ej. *Huevos* `"12"` en *SanAgus* y `"6"` en *Sejas*).
- Un producto **no puede aparecer duplicado** dentro de la misma ubicación gracias al ID determinista `listId__productId`.
- La integridad referencial se valida tanto en el cliente como en `firestore.rules` mediante `existsAfter` y `getAfter`.

## 4. Reglas de Negocio

1. **Regla estricta de `"Todo"`**: `"Todo"` es exclusivamente una vista agregada virtual que reúne los pendientes de todas las ubicaciones reales. Ningún artículo puede existir solo en `"Todo"` sin pertenecer al menos a una `ShoppingList` real.
2. **Prevención de duplicados en catálogo**: al añadir o renombrar un producto se compara `normalizedName` (sin acentos, sin distinción de mayúsculas y sin espacios extra). Si ya existe, se reutiliza el `CatalogProduct` existente en lugar de crear uno nuevo; si ya estaba pendiente en alguna ubicación, esa ubicación aparece atenuada y no se sobrescribe desde **Añadir**.
3. **Regla de visualización de cantidad**: si `quantity === "1"` (o está vacía), se muestra únicamente el nombre del producto (*Leche*). Cualquier otro valor se muestra entre paréntesis con el color de la ubicación (*Leche (2 litros)*).
4. **Ciclo de tachado (comprar) y Deshacer**: al marcar el círculo de un producto pendiente se elimina su `ListEntry`, se actualiza `lastCheckedAt` en `CatalogProduct` con `serverTimestamp()` y se muestra un toast con botón **Deshacer** durante 4,5 s que restaura el `ListEntry` y el `lastCheckedAt` previo.
5. **Aislamiento de ubicaciones ocupadas (Alta, Duplicado y Movimiento)**: cada entrada `(producto + ubicación)` posee su propia `quantity` y `comment` independientes. Por eso, tanto en **Añadir** como en **Editar**, las ubicaciones donde ese producto **ya existe** se muestran **atenuadas y bloqueadas** en `LocationChipsSelector` (`occupiedListIds`): nunca se pueden sobrescribir ni borrar desde otro diálogo; si se pulsa un chip atenuado aparece un aviso inline (`«Ya existe en [Tienda]. Para editarlo allí, ábrelo desde [Tienda].»`). Al abrir `Editar en [Tienda]` solo aparece marcado el chip de la ubicación actual: desde ahí se puede editar en sitio, duplicar en una o varias ubicaciones **libres** o mover a ubicaciones **libres** en un único batch atómico (`planEntryLocationsUpdate`), sin tocar jamás las demás tiendas ocupadas.
6. **Sembrado inicial seguro**: solo cuando el usuario está online, sin escrituras pendientes y los 4 listeners confirman sincronización con servidor (`!fromCache`), si `seededDefaults === false` y tiene `0` ubicaciones, se crean en un único batch atómico `SanAgus` (`#059669`) y `Sejas` (`#2563EB`) y se marca `seededDefaults = true` (usando `batch.update` si el documento `config` ya existía para conservar `createdAt` y preferencias previas).
7. **Borrado en cascada seguro**:
   - Eliminar una **ubicación** borra sus `ListEntry` asociados pero **conserva todos los productos en el catálogo**. Si el usuario estaba viendo esa ubicación, vuelve automáticamente a `"Todo"`.
   - Eliminar un **producto definitivamente** borra todos sus `ListEntry` activos en cualquier lista y elimina el `CatalogProduct` del catálogo y favoritos.
8. **Copias de seguridad JSON y herramientas dev**:
   - Exporta e importa `lists`, `products` y `entries`, fusionando por nombre normalizado sin borrar datos no incluidos, descartando entradas huérfanas, acotando timestamps futuros (`clampPastTimestampMillis`) e ignorando campos obsoletos (`defaultSort`).
   - *Copiar datos de producción a desarrollo* (clona `dbcompras` → `dbcompras-dev` incluyendo preferencias remapeadas sin tocar producción) y *Cargar datos de ejemplo* están bloqueadas tanto por UI como por lógica fuera de `isDevDatabase`.

## 5. Vistas y Flujos Principales

- **Subcabecera fija unificada (`ShoppingSubHeader`) y navegación por deslizamiento**: pegada bajo la cabecera oscura; reúne los chips de `Todo` (activo en blanco con borde oscuro marcado y contador negro para no chocar con el tema ni con ubicaciones en negro), cada ubicación real con su color relleno y contador propio, `Favoritos` (con contador), buscador instantáneo, selector de orden independiente por vista (sincronizado en la nube), botón para copiar la lista visible como texto plano (agrupada por tienda en `Todo` o directa en cada ubicación) y botón principal `+ Añadir` en escritorio. En móvil permite deslizar horizontalmente entre chips hasta `Configuración` (deteniéndose en los extremos y centrando el chip activo).
- **Vista de Lista (`ShoppingListView`) + Panel `Reponer rápido` (`QuickRestockRail`)**: lista directa de productos con borde lateral del color de la tienda, botón circular de tachado, nombre + cantidad condicional (texto no clicable para evitar aperturas accidentales en móvil) y, solo cuando existe, el **comentario específico de esa ubicación** debajo del nombre en texto pequeño discreto (`text-[11px] text-slate-500`, idéntico al subtítulo de Favoritos; sin ocupar espacio si está vacío), etiqueta clicable de tienda en `Todo`, estrella de favorito y botón editar. El buscador instantáneo filtra por nombre, ubicación y comentario, y la copia como texto incluye el comentario si existe. Si el filtro no tiene coincidencias, `Añadir "<término>"` abre `AddProductSheet` con el texto precargado. En escritorio (`xl`) incluye panel lateral fijo (`sticky top-28`) con los últimos 8 productos tachados (reposición a 1 toque en una ubicación; apertura precargada en `Todo`).
- **Vista `Favoritos` (`FavoritesView`)**: mismo layout directo, mostrando cada favorito con su estrella, fecha explícita con año (`formatShortDateEs`), indicador de ubicaciones pendientes (`PendingLocationsText`) y botón `+ Añadir` precargado.
- **Hoja `Añadir producto` (`AddProductSheet` + `HistoryQuickPickList`)**: anclada arriba en móvil sin autoenfoque táctil para mostrar de inmediato el historial; soporta precarga por `CatalogProduct` o texto libre (`initialQuery`); fila compacta `Producto` + `QuantityStepper` (`104 px` móvil / `124 px` escritorio) seguida de una línea compacta de `Comentarios` (`h-8`, por producto y ubicación), estrella `Favorito` y `X` en cabecera oscura (sin botón `Cancelar`); barra inferior con `LocationChipsSelector` (`UBIC.`) + botón `Añadir` / `Añadir (N)` fijo a la derecha (guardando `lastAddListIds` solo al pulsar `Añadir`). Cuando el nombre coincide con un producto ya pendiente en alguna ubicación, esos chips se atenúan automáticamente y muestran el aviso inline al tocarlos (restaurando la selección previa al limpiar la búsqueda); el historial filtrable usa orden sincronizado, botones rápidos `+ Añadir` en el color de acento del tema (deshabilitados como `En lista` si ya está en todas las seleccionadas) y `addProductToLists` nunca sobrescribe entradas existentes.
- **Modal `Editar` (`EditEntryModal`)**: diálogo compacto anclado arriba en móvil con cabecera fija `Editar en [Ubicación actual]` (sin borrado definitivo del catálogo ni botón `Cancelar`), `Producto` + `QuantityStepper` en una fila, línea compacta de `Comentarios` debajo (`h-8`), estrella de favorito en cabecera y barra inferior idéntica a `AddProductSheet` con `LocationChipsSelector` (`UBIC.`) + botón `Guardar`. Al abrir selecciona **solo la ubicación actual** y atenúa las demás ubicaciones donde el producto ya existe (con aviso inline al tocarlas): así permite editar en sitio, duplicar a ubicaciones libres o mover a ubicaciones libres en un batch atómico (`updateEntryLocations`) sin riesgo de pisar ni borrar datos independientes de otras tiendas. Renombrar actualiza el nombre globalmente en el catálogo y en todas las listas.
- **Vista `Configuración` (`SettingsView`, carga diferida con `React.lazy`)**:
  - **Cuenta, Aplicación y Apariencia** (`AccountAndSystemCard`, genérica, 3 subtarjetas; la subtarjeta de Apariencia e Instalación conserva únicamente el selector de acento y la guía textual para iOS/Android).
  - **Gestión de Compras** (`LocationsManagerSection` con franja de `5px`, formulario inline, `LocationColorPicker` unificado y confirmación de borrado inline + `CatalogManagerSection` con filtro, orden sincronizado, fechas explícitas y confirmación de borrado definitivo inline).
  - **Respaldo y Mantenimiento** (`BackupAndDevToolsCard`, genérica, Exportar/Importar JSON + herramientas dev).

## 6. Mapa Modular y de Tests de `appCompras`

### Dominio (`/src/features/shopping/`)
| Módulo | Responsabilidad |
| --- | --- |
| `config/collections.ts` | Nombres prefijados de las 4 colecciones Firestore (`appCompras_*`), verificados contra `firebase-blueprint.json` y `firestore.rules`. |
| `types/shopping.ts` | Tipos de dominio (`UserSettings`, `UserSettingsSnapshotMeta`, `PersistedView`, `SortPrefsMap`), `FIELD_LIMITS`, `DEFAULT_LOCATIONS`, paleta `LOCATION_COLORS` sincronizada con `ACCENT_PRESET_LIST` y `pickNextLocationColor()` con degradación por tonos (> 8 ubicaciones). |
| `utils/normalize.ts` | Normalización anti-duplicados, sanitizadores, `stepQuantity`, `formatProductDisplay`, `formatShortDateEs`, `formatRelativeTimeEs` y `compareAlphaEs`. |
| `utils/formatListText.ts` | Selector compartido `selectVisibleEntries` y formateador `formatShoppingListAsText` para copiar listas visibles como texto plano. |
| `utils/entryLocations.ts` | Planificador puro `planEntryLocationsUpdate` que calcula el diff atómico (`toCreate`/`toUpdate`/`toDelete`) al editar cantidad, comentario y duplicar/mover a ubicaciones libres sin modificar ni borrar las demás ubicaciones ocupadas. |
| `utils/viewPrefs.ts` | Valores por defecto compatibles (`buildDefaultUserSettings`, `normalizeUserSettingsDoc`, `buildCompletePreferenceFields`), sanitizadores acotados para Firestore (`sanitizeLastView`, `sanitizeSortPrefs`, `sanitizeLastAddListIds`), comparadores anti no-op y caché espejo en `localStorage`. |
| `utils/offlineQueue.ts` | Definición de mutaciones offline de dominio (`ShoppingOfflineMutation`), compactación de cola (`compactShoppingQueue`) y proyector optimista puro con resolución LWW (`applyOfflineMutationsToState`) compartido en tiempo real entre pestañas. |
| `hooks/useShoppingSubscriptions.ts` | Suscripciones en tiempo real a las 4 colecciones Firestore (normalizando documentos parciales de `config` con metadatos de backfill), caché IndexedDB, estabilización de timestamps y reintento ante restauración transitoria. |
| `hooks/useSyncedPreferences.ts` | Sincronización bidireccional de las 4 preferencias estándar (`accentPreset`, `sortPrefs`, `lastAddListIds` y `lastView` solo en arranque) con backfill automático en la primera escritura y sincronización multi-pestaña vía evento `storage`. |
| `services/offlineSyncService.ts` | Reproductor de la cola offline contra Firestore al recuperar conexión: consulta el estado real del servidor (`getDocFromServer`), aplica resolución LWW (`resolveLwwConflict`) evitando sobrescribir ediciones más recientes de otros dispositivos y coordina el volcado con bloqueo multi-pestaña (`acquireCrossTabLock`). |
| `services/backupService.ts` + `backupImportService.ts` | Serialización/inspección/sanitización pura de copias JSON y escritura en Firestore por etapas (padres → hijos). |
| `services/prodToDevSync.ts` + `sampleDataService.ts` | Adaptador sobre `runProdToDevSync` (incluyendo preferencias remapeadas) y sembrado de datos de prueba exclusivo de desarrollo. |
| `store/useShoppingStore.tsx` | `ShoppingProvider`: sembrado inicial seguro, integración de `useSyncedPreferences`, proyección optimista de la cola offline LWW con sincronización multi-pestaña vía `storage`, volcado automático al reconectar y acciones CRUD (incluido `updateEntryLocations` atómico multi-ubicación). |
| `components/ShoppingSubHeader.tsx` | Subcabecera fija unificada (chips de vistas/ubicaciones, filtro, orden, copia como texto y botón `+ Añadir` en escritorio). |
| `components/ShoppingListView.tsx` + `QuickRestockRail.tsx` | Lista principal de pendientes y panel lateral de reposición rápida en escritorio (`xl`). |
| `components/FavoritesView.tsx` | Vista directa de productos favoritos con fechas explícitas y alta precargada. |
| `components/AddProductSheet.tsx` + `HistoryQuickPickList.tsx` | Hoja de alta rápida con `LocationChipsSelector` (chips ocupados atenuados), comentario por ubicación, precarga por producto/filtro e historial filtrable. |
| `components/EditEntryModal.tsx` | Diálogo compacto de edición (`Editar en [Tienda]`): nombre global, cantidad, comentario y duplicado/movimiento seguro a ubicaciones libres (`LocationChipsSelector`). |
| `components/LocationChipsSelector.tsx`, `QuantityStepper.tsx`, `PendingLocationsText.tsx`, `SortControl.tsx`, `LocationColorPicker.tsx` | Piezas UI reutilizables compartidas entre vistas, modales y Configuración (`LocationChipsSelector` soporta `occupiedListIds` atenuados + `onOccupiedClick`). |
| `components/SettingsView.tsx` + `settings/` | Configuración declarativa (carga diferida) sobre `<CoreSettingsLayout />` con `LocationsManagerSection` y `CatalogManagerSection` (ambos con confirmación de borrado inline). |

### Suite de Tests (`/tests/`)
| Archivo | Cobertura |
| --- | --- |
| `tests/normalize.test.ts` | Normalización de nombres, cantidades, fechas en español y ordenación alfabética. |
| `tests/entryLocations.test.ts` | Planificación atómica de edición en sitio, duplicado/movimiento a ubicaciones libres, aislamiento estricto de ubicaciones ya ocupadas y rechazo de 0 ubicaciones válidas. |
| `tests/formatListText.test.ts` | Selección de pendientes visibles y exportación a texto plano por tienda o agrupado en `Todo`. |
| `tests/backupService.test.ts` | Serialización, validación de límites, sanitización de backups JSON y acotación de timestamps. |
| `tests/viewPrefs.test.ts` | Sanitización, compatibilidad con documentos heredados, backfill completo y puente de tema en la nube. |
| `tests/offlineLwwQueue.test.ts` | Resolución de conflictos LWW, persistencia y compactación de cola offline, bloqueo entre pestañas y proyección optimista de estado. |
| `tests/firestoreRulesSecurity.test.ts` | Auditoría estática de `firestore.rules` (default-deny, propiedad, inmutabilidad, esquemas y compatibilidad dev/prod). |
| `tests/templateInvariants.test.ts` | Invariantes de arquitectura (cero fugas en `src/core/`, sincronización de correos, colecciones, versiones, cabeceras HTTP, Vite 8, confirmaciones inline, guía PWA textual y cableado LWW multi-pestaña). |

---

# PARTE III — REGISTRO VIVO DE LECCIONES APRENDIDAS Y CHECKLIST

> **Regla de mantenimiento**: cada vez que aparezca un problema técnico, visual o de despliegue en `appCompras` o en futuras apps derivadas, añade aquí una fila con **Síntoma → Causa → Regla preventiva** y, si es verificable estáticamente, añade su test en `tests/templateInvariants.test.ts`.

## 1. Fallos Resueltos y Reglas Preventivas (*Pitfalls & Guardrails*)

### PWA, Build, Instalación y Actualizaciones
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Al actualizar la PWA en escritorio cambiaba el nombre del acceso directo y se perdía el icono. | `manifest.name` incluía `v${appVersion}` y las rutas de iconos variaban. | **Nunca incluir el número de versión en `manifest.name` ni `short_name`**. Usar rutas canónicas estables (`${base}pwa-*.png`) y `id: base`. *(Verificado por test).* |
| El banner de nueva versión no aparecía al abrir producción ni tras `Ctrl+F5`. | Firebase Hosting cacheaba `/` y `index.html`, y el SW solo comprobaba en intervalos tardíos o perdía el controlador en recarga forzada. | Configurar `Cache-Control: no-cache, no-store, must-revalidate` en `"/"` y `index.html / sw.js / registerSW.js / manifest.webmanifest / version.json` en `firebase.json`; emitir `/version.json` en cada build como `NetworkOnly` y sondear al arrancar, al enfocar y al reconectar. *(Verificado por test).* |
| Al pulsar `X` en el banner de actualización, reaparecía a los 15 s al cambiar de pestaña. | `runBackgroundCheck` ponía `dismissed: false` en cada comprobación positiva. | Solo reiniciar `dismissed: false` cuando se detecta una **versión distinta** a la ya avisada o en una comprobación manual explícita. |
| El precache de Workbox descargaba 369 KB de imágenes sin uso y entradas duplicadas de iconos. | Existían imágenes sobrantes en `public/assets/aistudio/` y `VitePWA` repetía `includeAssets` encima de `globPatterns`. | Mantener `public/` limpio sin assets huérfanos y no duplicar en `includeAssets` archivos ya cubiertos por `globPatterns`. *(Verificado por test).* |
| Al cambiar el color de acento, el favicon de la pestaña del navegador seguía apareciendo verde. | `<link rel="icon" href="/favicon.ico" sizes="any">` permanecía intacto en `<head>`, mutar `.href` in-place no repinta el tab en Chromium/Safari y `icon.svg` no declaraba `width`/`height` para `<canvas>`. | Capturar todos los `<link rel="icon">` iniciales, reemplazarlos con nodos nuevos SVG + PNG (`32×32`, `192×192`), inyectar `width="512" height="512"` en `recolorIconSvg` y restaurar los enlaces originales al restablecer el tema. *(Verificado por test).* |
| Bundle único > 1 MB y aviso de `__dirname` deprecado al compilar en Vite 8 ESM. | Todo el SDK de Firebase y React se empaquetaba junto al código de la app y `vite.config.ts` usaba `__dirname`. | Usar `import.meta.dirname`, configurar `rolldownOptions.output.codeSplitting` (`vendor-firebase`, `vendor-react`, `vendor-icons`) y diferir vistas secundarias (`SettingsView`) con `React.lazy`. *(Verificado por test).* |

### Firebase, Offline y Reglas de Seguridad
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Error `403 permission-denied` en consola en cada arranque de la app. | Una sonda inicial `testConnection()` leía `test/connection` antes de iniciar sesión (denegado por default-deny). | No ejecutar lecturas a Firestore antes de que `authReady && user` estén confirmados. |
| Al quedarse sin cobertura aparecía *"base de datos completando una restauración"* junto al banner offline. | `isTransientFirestoreUnavailable` coincidía con errores offline y activaba `databaseRestoring` sin comprobar `navigator.onLine`. | No activar ni mostrar `databaseRestoring` cuando `!navigator.onLine`; el estado sin red corresponde exclusivamente a `OfflineBanner`. |
| Errores de desfase horario (`lastCheckedAt > request.time`) al importar backups o deshacer. | El reloj local del dispositivo puede ir segundos por delante del servidor de Firebase. | Acotar cualquier timestamp pasado con `clampPastTimestampMillis` (margen de seguridad `SAFE_CLOCK_SKEW_MS`) en un módulo puro sin SDK Firebase. |
| Riesgo de desincronizar correos permitidos o colecciones mostradas en Configuración frente a Firestore. | Definiciones repartidas entre frontend (`app.identity.json`, `collections.ts`), `firebase-blueprint.json` y `firestore.rules`. | Mantener tests automáticos que fallan el CI si `authorizedEmails` o las colecciones mostradas en Configuración divergen de `firebase-blueprint.json` y `firestore.rules`. *(Verificado por tests).* |
| Peligro de escribir datos de pruebas en producción desde AI Studio o local. | `firebase-applet-config.json` o una variable de entorno podía apuntar a producción. | Comprometer `firebase-applet-config.json` siempre apuntando a la BD dev y blindar `isDevelopmentRuntime()` en `src/core/firebase/config.ts`. *(Verificado por test).* |
| Intentos de acceso con cuentas Google no autorizadas dejaban usuarios creados en *Firebase > Authentication*. | `signInWithPopup` registra el usuario antes de devolver el correo; llamar solo a `signOut` no borra esa cuenta. | En `signInWithGoogle`, esperar al resultado antes de cerrar sesión en `onAuthStateChanged`, comprobar `getAdditionalUserInfo(result)?.isNewUser === true` y ejecutar `deleteUser(result.user)` solo para cuentas recién creadas (protegiendo cuentas preexistentes de otras apps del proyecto compartido). |
| Sincronizar preferencias en Firestore podía causar parpadeos al arrancar, saltos de pestaña entre dispositivos abiertos, valores envenenados en mapas dinámicos o rechazos al actualizar documentos heredados de producción. | Leer preferencias solo desde Firestore retrasa el primer pintado; aplicar `lastView` en cada snapshot cambia de pantalla en mitad de una sesión; un documento previo sin campos nuevos o con campos obsoletos falla reglas estrictas de `hasAll`/`hasOnly`. | Definir las preferencias como **estándar requeridas** en `firebase-blueprint.json` y `firestore.rules` (validando `prefs.values().hasOnly(...)`), normalizar lecturas heredadas con defaults compatibles, hacer *backfill* + `deleteField()` en la primera escritura, conservar `localStorage` como caché espejo e hidratar `lastView` solo una vez al abrir la app. *(Verificado por tests).* |
| Cabeceras de seguridad demasiado estrictas pueden romper el login con Google. | Un `Cross-Origin-Opener-Policy: same-origin` bloquea la comunicación del popup de `signInWithPopup`. | Configurar `Cross-Origin-Opener-Policy: same-origin-allow-popups` junto con `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy` en `firebase.json`. *(Verificado por test).* |
| Renombrar una colección Firestore (`appCompras_settings` → `appCompras_config`) sin perder datos ni disparar sembrado duplicado en dev/prod. | Cambiar el nombre directamente dejaría documentos huérfanos en la colección antigua y haría creer al cliente que es un usuario nuevo sin `seededDefaults`. | Aplicar un despliegue en **2 fases**: (1) mantener una regla transitoria estricta solo de `get` y `delete` del propietario en la ruta antigua (sin `list`/`create`/`update`), migrar atómicamente en un único `writeBatch` (`set` destino + `delete` origen) antes del sembrado inicial y soportar lectura de respaldo en `prodToDevSync`; (2) una vez migrados dev y prod, retirar la regla y todo el código transitorio para dejar la colección antigua bloqueada por *default-deny*. *(Verificado por tests).* |

### Interfaz React, UX Móvil y Plantilla
| Síntoma encontrado | Causa raíz | Regla preventiva aplicada |
| --- | --- | --- |
| Al escribir en `AddProductSheet`, el texto se borraba solo si llegaba un snapshot de Firestore. | El `useEffect` de inicialización del formulario dependía de `lists` y reiniciaba todos los campos al cambiar la referencia del array. | Inicializar formularios solo en la transición `open: false → true` (`wasOpenRef`), separando la validación de IDs seleccionados. |
| Al pulsar la estrella de favorito dentro de `EditEntryModal`, no cambiaba visualmente hasta cerrar. | El modal renderizaba el snapshot congelado recibido por props (`item`) en lugar del estado vivo del store. | Leer las entidades vivas desde el store (`products.find(...)`, `entries.find(...)`) usando la prop solo como referencia/fallback. |
| Al limpiar una coincidencia exacta en `AddProductSheet`, el botón `Favorito` quedaba activado por error. | El efecto sincronizaba `isFavorite` al entrar en coincidencia, pero no lo restablecía al salir. | Rastrear el ID sincronizado (`syncedMatchIdRef`) y restablecer `isFavorite = false` cuando la coincidencia desaparece. |
| Confusión al mostrar marcadas otras relaciones N:M con atributos propios (`quantity`/`comment`) al editar una sola entrada. | Mostrar todas las ubicaciones marcadas hacía parecer que la edición sobrescribiría o borraría datos que el usuario no estaba viendo en pantalla. | En relaciones N:M con atributos independientes por destino, seleccionar solo el origen (`Editar en [Tienda]`) y atenuar/bloquear los demás destinos ocupados en `LocationChipsSelector` tanto en Alta como en Edición, mostrando aviso inline al tocarlos para editar cada uno en su propia lista. *(Verificado por tests).* |
| Filtraciones de texto o estructura del dominio dentro de `/src/core/`. | Copias de frases específicas (*"tus listas"*, comentarios de otra app) o secciones de Configuración duplicadas. | Usar `<CoreSettingsLayout />` + `<SettingsSection />` en todas las secciones y blindar `/src/core/` con tests de cero imports a `/features/` y cero palabras del dominio. *(Verificado por test).* |
| En móvil, el teclado virtual tapaba los campos al abrir diálogos anclados abajo (`items-end`), y los botones flotantes/toasts chocaban con la barra de gestos del sistema. | Hojas ancladas abajo y posiciones fijas sin `safe-area-inset-bottom`. | Anclar diálogos con inputs arriba en móvil (`items-start sm:items-center pt-4 max-h-[calc(100dvh-2rem)]`) sin botón `Cancelar` redundante y sumar `env(safe-area-inset-bottom, 0px)` en FAB móvil, toasts y `padding-bottom` de `<main>`. *(Verificado por test).* |
| Al tocar un producto en móvil para desplazarse o tachar, se abría accidentalmente el diálogo de edición. | Hacer clicable el nombre completo de la fila amplía demasiado el disparador de edición en pantallas táctiles. | Mantener el texto del producto no clicable y reservar la edición para un botón dedicado explícito. |
| Al hacer scroll en escritorio (`xl`), el panel lateral `Reponer rápido` quedaba cortado bajo la subcabecera fija. | `aside` usaba `sticky top-18` calculado solo para la cabecera oscura, sin contar la altura de la subcabecera fija. | Ajustar el desplazamiento superior de los paneles laterales `sticky` sumando cabecera + subcabecera (`sticky top-28`). |
| Desde `Todo`, «Reponer rápido» añadía siempre a la primera ubicación (`SanAgus`) aunque la última usada fuera otra. | Se usaba `activeList ?? lists[0]` como destino silencioso cuando no había ubicación activa. | En una ubicación concreta, reponer a un toque en esa tienda; en vistas agregadas (`Todo`, `Favoritos`), abrir el diálogo precargado con la última ubicación usada. |
| Fechas relativas (*«Hace 4 días»*) resultaban ambiguas en Catálogo y Favoritos. | Se usaba `formatRelativeTimeEs` en lugar de una fecha calendario explícita. | Usar `formatShortDateEs` (día, mes y año, p. ej. `21 nov 2026`) en listados persistentes de Catálogo y Favoritos. *(Verificado por test).* |
| La paleta de acento y los colores de ubicaciones divergían y al crear más de 8 ubicaciones se repetían colores. | Se mantenían dos arrays separados y sin variantes de tono. | Derivar `LOCATION_COLORS` directamente de `ACCENT_PRESET_LIST` (8 colores de alto contraste terminando en `black`) con 3 tonos por familia (`Claro`/`Base`/`Oscuro`) y asignación automática en `pickNextLocationColor`. *(Verificado por test).* |
| Al añadir `black` como tema y color de ubicación, el chip activo `Todo` en negro relleno se confundía con ubicaciones negras. | La vista agregada y las ubicaciones oscuras compartían el mismo estilo de píldora rellena oscura. | Renderizar el chip activo de la vista agregada (`Todo`) en **blanco invertido con borde oscuro marcado y contador negro**, garantizando contraste frente a las 8 píldoras rellenas (incluido `black`) y cualquier tema. |

## 2. Checklist Operativo para Crear una Nueva App desde esta Plantilla

1. **Identidad, iconos y versión inicial (`0.1.0`)**:
   - [ ] Editar `/app.identity.json` (nombres, descripciones, `storagePrefix`, `collectionPrefix`, `theme.accentPreset`, `authorizedEmails`, `firebase.prodDatabaseId` / `devDatabaseId`, `productionUrl`).
   - [ ] Sincronizar `metadata.json` (`name` y `description`) e `index.html`.
   - [ ] Poner la versión inicial en **`0.1.0`** en `package.json`, `vite.config.ts` y `src/core/config/appConfig.ts`.
   - [ ] Reemplazar los iconos PWA en `public/` (`icon.svg`, `favicon.ico`, `apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`) verificando que no queden assets huérfanos en `public/`.
2. **Infraestructura Firebase y GitHub Actions**:
   - [ ] Crear/configurar el proyecto Firebase, habilitar Google Sign-In en Authentication y provisionar dos bases de datos Firestore separadas (`dev` y `prod`).
   - [ ] Configurar `firebase-applet-config.json` apuntando siempre a la base de **desarrollo**.
   - [ ] Actualizar `firebase.json` (bases `dev`/`prod`, `hosting.site`, cabeceras de seguridad y `no-store`) y `.firebaserc`.
   - [ ] Configurar Workload Identity Federation (OIDC) con los 5 roles IAM mínimos y actualizar `.github/workflows/` (`ci.yml`, `sync-firestore-rules.yml`, `deploy.yml` con `VITE_FIRESTORE_DATABASE_ID` de producción).
3. **Dominio (`/src/features/<nuevo-dominio>/`) y Seguridad**:
   - [ ] Reescribir la **Parte II** de este blueprint (objetivo, entidades, relaciones, reglas de negocio, vistas y mapa modular).
   - [ ] Definir `firebase-blueprint.json`, `security_spec.md` y `firestore.rules` (default-deny, `authorizedEmails()` sincronizado, esquemas estrictos con `hasAll`/`hasOnly`, inmutabilidad e integridad referencial).
   - [ ] Implementar `collections.ts`, `types/`, `utils/` puros, `hooks/` (suscripciones + preferencias sincronizadas), `services/` (adaptadores sobre `genericBackupService` y `runProdToDevSync`), `store/` y `components/` (montando `SettingsView` en `React.lazy` sobre `<CoreSettingsLayout />` y el workspace en `src/App.tsx` sobre `<CoreLayout />`).
4. **Tests y verificación previa al primer despliegue (`1.0.0`)**:
   - [ ] Adaptar y ampliar `/tests/` (lógica pura de dominio, `firestoreRulesSecurity.test.ts` y `templateInvariants.test.ts`).
   - [ ] Ejecutar `npm run verify` (`tsc --noEmit` + `eslint firestore.rules` + `tsx --test tests/*.test.ts`) y `npx tsc --noEmit --noUnusedLocals --noUnusedParameters`.
   - [ ] Ejecutar el build de producción (`VITE_BASE_PATH=/ VITE_FIRESTORE_DATABASE_ID=<prod> npm run build`) y comprobar `dist/manifest.webmanifest` y `dist/version.json`.
   - [ ] Probar flujo completo en desarrollo (Google Sign-In, alta/edición/borrado, modo sin conexión, reconexión, copia Prod→Dev y backup JSON) antes de publicar en `main`.
