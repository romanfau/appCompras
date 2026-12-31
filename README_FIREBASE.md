# Configuración de Firebase y Reglas de Seguridad — appCompras

## 1. Aislamiento de datos en proyectos compartidos
Todas las colecciones de **appCompras** utilizan el prefijo definido en `app.identity.json` (`collectionPrefix: "appCompras_"`) para evitar cualquier colisión con otras aplicaciones que compartan el mismo proyecto de Firebase:
- `appCompras_lists`: Ubicaciones / listas reales (`SanAgus`, `Sejas` y personalizadas).
- `appCompras_products`: Catálogo / historial persistente y estado de Favoritos (`★`).
- `appCompras_entries`: Productos pendientes asignados a ubicaciones concretas (con cantidad independiente).
- `appCompras_config`: Configuración y preferencias sincronizadas del usuario en la nube (`seededDefaults`, `accentPreset`, `sortPrefs`, `lastAddListIds` y `lastView`, con caché espejo en `localStorage`).

## 2. Cómo reutilizar esta plantilla con tu propio proyecto Firebase
La identidad de la aplicación y el enrutado de bases de datos se centralizan en `app.identity.json`, y las credenciales web públicas se cargan en `src/core/firebase/config.ts` desde `firebase-applet-config.json`:
1. Actualiza `app.identity.json` con el nombre, descripción, tema de acento, prefijos (`storagePrefix` / `collectionPrefix`), correos autorizados e IDs de bases de datos (`prodDatabaseId` y `devDatabaseId`).
2. Edita `firebase-applet-config.json` con las credenciales de tu proyecto Firebase Web (apuntando por defecto a la base de desarrollo).
3. En Firebase Console → Authentication → Sign-in method, habilita **Google**. La app requiere inicio de sesión con Google en el primer arranque y mantiene la sesión y los datos en **IndexedDB** para funcionar sin cobertura.

## 3. Restricción por lista blanca de correos autorizados
El acceso está controlado en dos capas sincronizadas (verificadas automáticamente por `tests/templateInvariants.test.ts`):
- **En el cliente (`app.identity.json`)**: configura el array `authorizedEmails` (vacío = cualquier cuenta verificada con datos privados por UID; 1 correo = acceso exclusivo; 2+ correos = acceso restringido multiusuario).
- **En el servidor (`firestore.rules`)**: mantén exactamente la misma lista de correos en minúsculas dentro de `authorizedEmails()`:
  ```javascript
  function authorizedEmails() {
    return [
      'tu-correo@gmail.com'
    ];
  }
  ```

## 4. Reglas de Firestore
Las reglas completas y validadas con `@firebase/eslint-plugin-security-rules` se encuentran en `firestore.rules`. Restringen toda lectura y escritura a cuentas verificadas y autorizadas (`request.auth.uid == ownerId`), validan esquemas estrictos y garantizan integridad referencial para que ningún producto pendiente exista sin una ubicación real válida.

## 5. Despliegue automático en Firebase Hosting y Reglas de Firestore (GitHub Actions)
El repositorio incluye `firebase.json`, `.firebaserc` y los workflows en `.github/workflows/` configurados para:
- Verificar tipos TypeScript, reglas de seguridad, tests automatizados y build en cada PR o `push` a `dev`/`develop` (`ci.yml`).
- Desplegar exactamente las mismas reglas (`firestore.rules`) en **`dbcompras`** (producción) y **`dbcompras-dev`** (desarrollo) en cada despliegue (`deploy.yml` al hacer `push` a `main`/`master`, y `sync-firestore-rules.yml` en ramas `dev`/`develop` o ejecución manual).
- Compilar la app apuntando a **`dbcompras`** y publicarla en **Firebase Hosting** (`nodal-world-wmn89`).

### Configuración única sin clave JSON (Workload Identity Federation)
Google Cloud bloquea la descarga de claves JSON estáticas en proyectos nuevos. El workflow utiliza autenticación OIDC temporal (**Workload Identity Federation**) vinculada exclusivamente al repositorio `romanfau/appCompras`, sin secretos en GitHub:
1. Abre **Google Cloud Shell** en el proyecto `nodal-world-wmn89` y crea la cuenta de servicio `github-firebase-deploy` junto con el Pool (`github-actions-pool`) y el Proveedor OIDC (`github-actions-provider`) restringidos a `romanfau/appCompras`.
2. Concede a `github-firebase-deploy@nodal-world-wmn89.iam.gserviceaccount.com` los roles `roles/firebasehosting.admin`, `roles/firebaserules.admin`, `roles/firebase.viewer`, `roles/datastore.viewer` y `roles/serviceusage.serviceUsageConsumer`.
3. Haz `push` a `main` (o pulsa **Run workflow** en la pestaña **Actions**): la app quedará publicada en `https://appcompras-romanfau.web.app` junto con las reglas de `dbcompras` y `dbcompras-dev`.
