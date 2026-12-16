import { execSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const ROOT = process.cwd()
const VERSION_TS_PATH = resolve(ROOT, 'src/config/appVersion.ts')
const GRADLE_PATH = resolve(ROOT, 'android/app/build.gradle')
const APK_DEBUG_PATH = resolve(ROOT, 'android/app/build/outputs/apk/debug/app-debug.apk')
const RELEASE_DIR = resolve(ROOT, 'dist-release')

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return {}
  const out = {}
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const idx = line.indexOf('=')
    if (idx === -1) continue
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
    out[key] = val
  }
  return out
}

function parseArgs(argv) {
  let bump = 'patch'
  let notes = 'Mejoras generales y correcciones.'
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--no-bump') bump = 'none'
    else if (arg === '--minor') bump = 'minor'
    else if (arg === '--major') bump = 'major'
    else if (arg === '--notes' && argv[i + 1]) {
      notes = argv[i + 1]
      i++
    }
  }
  return { bump, notes }
}

function bumpSemver(versionName, bump) {
  const parts = versionName.split('.').map((n) => Number(n) || 0)
  while (parts.length < 3) parts.push(0)
  if (bump === 'major') return `${parts[0] + 1}.0.0`
  if (bump === 'minor') return `${parts[0]}.${parts[1] + 1}.0`
  if (bump === 'patch') return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
  return versionName
}

async function main() {
  const { bump, notes } = parseArgs(process.argv.slice(2))
  const env = {
    ...loadEnvFile(resolve(ROOT, '.env')),
    ...loadEnvFile(resolve(ROOT, '.env.local')),
    ...process.env,
  }

  const versionContent = readFileSync(VERSION_TS_PATH, 'utf8')
  const codeMatch = versionContent.match(/APP_VERSION_CODE\s*=\s*(\d+)/)
  const nameMatch = versionContent.match(/APP_VERSION_NAME\s*=\s*['"]([^'"]+)['"]/)

  const currentCode = codeMatch ? Number(codeMatch[1]) : 1
  const currentName = nameMatch ? nameMatch[1] : '1.0.0'

  const nextCode = bump === 'none' ? currentCode : currentCode + 1
  const nextName = bump === 'none' ? currentName : bumpSemver(currentName, bump)

  console.log(`\n🚀 Preparando release FinanzasApp v${nextName} (build ${nextCode})...`)

  // 1. Actualizar src/config/appVersion.ts
  writeFileSync(
    VERSION_TS_PATH,
    `export const APP_VERSION_CODE = ${nextCode}\nexport const APP_VERSION_NAME = '${nextName}'\n`,
    'utf8',
  )

  // 2. Actualizar android/app/build.gradle
  let gradleContent = readFileSync(GRADLE_PATH, 'utf8')
  gradleContent = gradleContent.replace(/versionCode\s+\d+/, `versionCode ${nextCode}`)
  gradleContent = gradleContent.replace(/versionName\s+"[^"]+"/, `versionName "${nextName}"`)
  writeFileSync(GRADLE_PATH, gradleContent, 'utf8')

  // 3. Compilar web + sincronizar Capacitor + compilar APK
  console.log('📦 Compilando bundle web y sincronizando Android...')
  execSync('pnpm build', { stdio: 'inherit', cwd: ROOT })
  execSync('pnpm exec cap sync android', { stdio: 'inherit', cwd: ROOT })

  console.log('🤖 Compilando APK con Gradle...')
  const gradleCmd = process.platform === 'win32' ? '.\\gradlew.bat assembleDebug' : './gradlew assembleDebug'
  execSync(gradleCmd, { stdio: 'inherit', cwd: resolve(ROOT, 'android') })

  if (!existsSync(APK_DEBUG_PATH)) {
    throw new Error(`No se encontró el APK compilado en ${APK_DEBUG_PATH}`)
  }

  // 4. Preparar artefactos en dist-release/
  mkdirSync(RELEASE_DIR, { recursive: true })
  const outApkPath = resolve(RELEASE_DIR, 'finanzasapp-latest.apk')
  copyFileSync(APK_DEBUG_PATH, outApkPath)

  const supabaseUrl = (env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const apkUrl = supabaseUrl
    ? `${supabaseUrl}/storage/v1/object/public/releases/finanzasapp-latest.apk`
    : ''

  const versionJson = {
    versionCode: nextCode,
    versionName: nextName,
    releasedAt: new Date().toISOString(),
    notes,
    apkUrl,
  }
  const outVersionPath = resolve(RELEASE_DIR, 'version.json')
  writeFileSync(outVersionPath, JSON.stringify(versionJson, null, 2), 'utf8')

  // 5. Subir automáticamente a Supabase Storage si existe SUPABASE_SERVICE_ROLE_KEY
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  if (supabaseUrl && serviceRoleKey) {
    console.log('☁️ Subiendo finanzasapp-latest.apk y version.json a Supabase Storage (bucket: releases)...')
    const supabase = createClient(supabaseUrl, serviceRoleKey)

    const apkBuffer = readFileSync(outApkPath)
    const { error: apkErr } = await supabase.storage
      .from('releases')
      .upload('finanzasapp-latest.apk', apkBuffer, {
        contentType: 'application/vnd.android.package-archive',
        upsert: true,
      })
    if (apkErr) throw new Error(`Error subiendo APK: ${apkErr.message}`)

    const jsonBuffer = readFileSync(outVersionPath)
    const { error: jsonErr } = await supabase.storage
      .from('releases')
      .upload('version.json', jsonBuffer, {
        contentType: 'application/json',
        upsert: true,
      })
    if (jsonErr) throw new Error(`Error subiendo version.json: ${jsonErr.message}`)

    console.log('\n✅ ¡Release publicado con éxito en Supabase Storage!')
    console.log(`   Versión: v${nextName} (build ${nextCode})`)
    console.log(`   Link directo APK: ${apkUrl}`)
    console.log('   Tus dispositivos Android detectarán la actualización automáticamente.\n')
  } else {
    console.log('\n✅ APK y version.json generados en: dist-release/')
    console.log('   Para publicación 100% automática, agrega SUPABASE_SERVICE_ROLE_KEY=... en .env.local')
    console.log('   (sin prefijo VITE_ para que nunca se exponga en el frontend).')
    console.log('   O sube manualmente los 2 archivos de dist-release/ al bucket "releases" en Supabase Storage.\n')
  }
}

main().catch((err) => {
  console.error('\n❌ Error en publish-apk:', err.message)
  process.exit(1)
})
