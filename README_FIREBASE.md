# Configuración de Firebase y Reglas de Seguridad — appCompras

## 1. Aislamiento de datos en proyectos compartidos
Todas las colecciones de **appCompras** utilizan el prefijo `appCompras_` para evitar cualquier colisión con otras aplicaciones que compartan el mismo proyecto de Firebase:
- `appCompras_lists`: Ubicaciones / listas reales (`SanAgus`, `Sejas` y personalizadas).
- `appCompras_products`: Catálogo / historial persistente y estado de Favoritos (`★`).
- `appCompras_entries`: Productos pendientes asignados a ubicaciones concretas (con cantidad independiente).
- `appCompras_settings`: Preferencias del usuario (ordenación por defecto).

## 2. Cómo usar tu propio proyecto Firebase
La configuración activa se carga en `src/firebase/config.ts` desde `firebase-applet-config.json`.
Si deseas conectar tu propio proyecto Firebase fuera de AI Studio:
1. Edita `firebase-applet-config.json` (o `CUSTOM_FIREBASE_CONFIG` en `src/firebase/config.ts`) con tus credenciales de Firebase Web.
2. En Firebase Console → Authentication → Sign-in method, habilita **Google**.
3. Si dejas la configuración vacía, la app entra automáticamente en **modo local (`localStorage`)** sin requerir login.

## 3. Restricción por lista blanca de correos autorizados
Puedes restringir el acceso a cuentas específicas de dos formas complementarias:
- **En el cliente (`src/firebase/config.ts`)**: añade los correos permitidos en `AUTHORIZED_EMAILS = ['tu-correo@gmail.com']`.
- **En el servidor (`firestore.rules`)**: añade el filtro de correo dentro de `isVerified()`:
  ```javascript
  function isVerified() {
    return isSignedIn()
      && request.auth.token.email_verified == true
      && request.auth.token.email in ['tu-correo@gmail.com'];
  }
  ```

## 4. Reglas de Firestore recomendadas
Las reglas completas y validadas con `@firebase/eslint-plugin-security-rules` se encuentran en el archivo `firestore.rules` en la raíz del proyecto. Restringen toda lectura y escritura al usuario autenticado y verificado (`request.auth.uid == ownerId`), validan esquemas estrictos y garantizan que ningún producto pendiente exista sin una ubicación real válida.

## 5. Despliegue automático en Firebase Hosting y Reglas de Firestore (GitHub Actions)
El repositorio incluye `firebase.json`, `.firebaserc` y los workflows en `.github/workflows/` configurados para:
- Desplegar exactamente las mismas reglas (`firestore.rules`) en **`dbcompras`** (producción) y **`dbcompras-dev`** (desarrollo) en cada despliegue (`deploy.yml` al hacer `push` a `main`/`master`, y `sync-firestore-rules.yml` en ramas `dev`/`develop` o ejecución manual).
- Compilar la app apuntando a **`dbcompras`** y publicarla en **Firebase Hosting** (`nodal-world-wmn89`).

### Configuración única sin clave JSON (Workload Identity Federation)
Google Cloud bloquea la descarga de claves JSON estáticas en proyectos nuevos. El workflow utiliza autenticación OIDC temporal (**Workload Identity Federation**) vinculada exclusivamente al repositorio `romanfau/appCompras`, sin secretos en GitHub:
1. Abre **Google Cloud Shell** en el proyecto `nodal-world-wmn89` y crea la cuenta de servicio `github-firebase-deploy` junto con el Pool (`github-actions-pool`) y el Proveedor OIDC (`github-actions-provider`) restringidos a `romanfau/appCompras`.
2. Concede a `github-firebase-deploy@nodal-world-wmn89.iam.gserviceaccount.com` los roles `roles/firebasehosting.admin`, `roles/firebaserules.admin`, `roles/firebase.viewer`, `roles/datastore.viewer` y `roles/serviceusage.serviceUsageConsumer`.
3. Haz `push` a `main` (o pulsa **Run workflow** en la pestaña **Actions**): la app quedará publicada en `https://appcompras-romanfau.web.app` junto con las reglas de `dbcompras` y `dbcompras-dev`.

