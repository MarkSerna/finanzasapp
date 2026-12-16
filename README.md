# FinanzasApp — Finanzas Personales, Presupuestos y Liquidación de Deudas

Aplicación multiplataforma (**PC Web + Android APK**) construida con **Vite + React + TypeScript + Tailwind CSS + Dexie.js (Offline-First) + Recharts + Transformers.js (IA Local) + Capacitor + Supabase**.

---

## Características Principales

- **Autenticación y Seguridad:** Login/Registro persistente con Supabase Auth y **Row Level Security (RLS)** estricto por `user_id`.
- **Arquitectura Offline-First:** Base de datos local en **IndexedDB (Dexie.js)** con cola de sincronización bidireccional automática al recuperar conexión.
- **Control Familiar y de Prima:** Titulares del hogar configurables (ej. Pámela, Marco), control independiente de **Prima de Servicios** por semestre y pagos programados convertibles a transacción en 1 clic.
- **Gastos Hormiga:** Registro rápido `+ Hormiga` con chips predefinidos, detección automática por umbral/frecuencia y proyección anualizada.
- **Dashboard Analítico:** Selector mes/año, tarjetas KPI, semáforo salarial, desglose por titular y gráficos interactivos con **Recharts**.
- **Asesor IA Local Liviana (Web Worker):**
  - **Capa 1 (Determinista):** Cálculo de flujo libre real, desviaciones presupuestales, fugas hormiga y comparativa **Método Avalancha vs. Bola de Nieve** con intereses ahorrados y fecha estimada de libertad financiera.
  - **Capa 2 (Opcional):** LLM cuantizado (`SmolLM2-360M-Instruct` o `Qwen2.5-0.5B-Instruct` ONNX q4 vía `@huggingface/transformers`) cacheado localmente + fallback instantáneo basado en reglas.
- **Notificaciones Unificadas:** Recordatorios automáticos **1 día antes** y **el mismo día** del vencimiento de pagos pendientes y cuotas de deudas (`@capacitor/local-notifications` en Android y `Notification API` en PC Web).

---

## Requisitos Previos

- **Node.js** `22 LTS` (o superior)
- **pnpm** (`corepack enable` o `npm i -g pnpm`)
- Proyecto en **Supabase**
- Para compilar `.apk`: **Android Studio** (con Android SDK y JDK 17+) o **Gradle**

---

## Configuración Inicial (PC Web)

1. **Instalar dependencias (exclusivamente con `pnpm`):**
   ```bash
   pnpm install
   ```

2. **Crear el esquema en Supabase:**
   - Abre el **SQL Editor** de tu proyecto en Supabase.
   - Copia y ejecuta todo el contenido de `supabase/schema.sql`.

3. **Configurar variables de entorno:**
   - Crea `.env.local` en la raíz del proyecto a partir de `.env.example`:
     ```env
     VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
     VITE_SUPABASE_ANON_KEY=tu-publishable-o-anon-key
     ```

4. **Ejecutar en modo desarrollo:**
   ```bash
   pnpm dev
   ```

5. **Validar tipos y compilación de producción:**
   ```bash
   pnpm tsc --noEmit
   pnpm build
   ```

---

## Compilación y Generación del `.apk` para Android (Capacitor)

Cada vez que modifiques código web, compila y sincroniza los assets hacia el proyecto nativo Android con:

```bash
pnpm android:sync
```
*(Ejecuta `pnpm build && npx cap sync android`)*

### Opción A: Generar `.apk` desde Android Studio (Recomendado)

1. Abre el proyecto nativo Android:
   ```bash
   pnpm android:open
   ```
   *(O abre manualmente la carpeta `android/` desde Android Studio).*
2. Espera a que termine **Gradle Sync**.
3. Para generar un **APK de prueba (Debug)**:
   - Menú superior: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
   - Al terminar, haz clic en **locate** en la notificación inferior; el archivo estará en:
     ```text
     android/app/build/outputs/apk/debug/app-debug.apk
     ```
4. Para generar un **APK de producción firmado (Release)**:
   - Menú superior: **Build → Generate Signed Bundle / APK... → APK**.
   - Crea o selecciona tu archivo `.jks` (Keystore), elige la variante `release` y compila.
   - El APK firmado quedará en:
     ```text
     android/app/build/outputs/apk/release/app-release.apk
     ```

### Opción B: Generar `.apk` por línea de comandos con Gradle

Asegúrate de tener `ANDROID_HOME` (Android SDK) y `JAVA_HOME` (JDK 17+) configurados en tus variables de entorno.

1. Compila y sincroniza el bundle web:
   ```bash
   pnpm android:sync
   ```

2. Compila el APK Debug con Gradle:
   - **En Windows (PowerShell):**
     ```powershell
     cd android
     .\gradlew.bat assembleDebug
     ```
   - **En macOS / Linux:**
     ```bash
     cd android
     ./gradlew assembleDebug
     ```

3. Encuentra tu `.apk` listo para instalar en tu celular Android en:
   ```text
   android/app/build/outputs/apk/debug/app-debug.apk
   ```

4. *(Opcional)* Instalar directamente por USB con ADB (con Depuración USB activada):
   ```bash
   adb install -r android/app/build/outputs/apk/debug/app-debug.apk
   ```

---

## Actualizaciones del `.apk` vía Supabase Storage (Sin VPS)

La app instalada en Android puede comprobar y descargar nuevas versiones directamente desde tu propio proyecto de Supabase (incluso con tu PC apagado):

### Configuración única (solo la primera vez)
1. Ejecuta `supabase/migration_releases_bucket.sql` en el **SQL Editor** de Supabase para crear el bucket público `releases`.
2. *(Opcional, para subida automática por consola)*: agrega en `.env.local` tu clave secreta de Supabase **sin el prefijo `VITE_`** (así nunca se empaqueta en el frontend):
   ```env
   SUPABASE_SERVICE_ROLE_KEY=tu-secret-o-service-role-key
   ```

### Publicar una nueva versión en 1 comando
```bash
pnpm android:release -- --notes "Nuevas mejoras y correcciones"
```
Esto sube automáticamente `versionCode` y `versionName` en `src/config/appVersion.ts` y `android/app/build.gradle`, compila el `.apk` y publica `finanzasapp-latest.apk` + `version.json` en Supabase Storage (o los deja listos en `dist-release/` si prefieres subirlos manualmente).

En los teléfonos Android instalados aparecerá un aviso automático de **Nueva versión disponible** (y también pueden verificar manualmente en **Configuración → Buscar actualizaciones**).
