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
- Desplegar exactamente las mismas reglas (`firestore.rules`) en **`appcompras`** (producción) y **`dev-appcompras`** (desarrollo) en cada despliegue (`deploy.yml` al hacer `push` a `main`/`master`, y `sync-firestore-rules.yml` en ramas `dev`/`develop` o ejecución manual).
- Compilar la app apuntando a **`appcompras`** y publicarla en **Firebase Hosting** (`nodal-world-wmn89`).

### Pasos únicos de configuración
1. **Activar Firebase Hosting**: abre [Firebase Console — Hosting](https://console.firebase.google.com/project/nodal-world-wmn89/hosting) y pulsa **Comenzar** (si aún no está habilitado).
2. **Obtener la clave de cuenta de servicio (JSON)**:
   - Ve a [Firebase Console — Cuentas de servicio](https://console.firebase.google.com/project/nodal-world-wmn89/settings/serviceaccounts/adminsdk).
   - Pulsa **Generar nueva clave privada** y descarga el archivo `.json`.
   - *(Alternativa de privilegio mínimo)*: en Google Cloud IAM crea una cuenta de servicio con los roles **Administrador de Firebase Hosting** (`roles/firebasehosting.admin`) y **Administrador de reglas de Firebase** (`roles/firebaserules.admin`) y descarga su clave JSON.
3. **Añadir el secreto en GitHub**:
   - En tu repositorio de GitHub, ve a **Settings → Secrets and variables → Actions → New repository secret**.
   - **Name**: `FIREBASE_SERVICE_ACCOUNT`
   - **Secret**: pega el contenido completo del archivo `.json` descargado y guarda.
4. **Desplegar**: haz `push` a `main` (o pulsa **Run workflow** en la pestaña **Actions**).
5. Tu aplicación quedará publicada en `https://nodal-world-wmn89.web.app` (y `https://nodal-world-wmn89.firebaseapp.com`), dominios ya autorizados por defecto en Firebase Authentication.

