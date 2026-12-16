import { execSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = process.cwd()
const VERSION_TS_PATH = resolve(ROOT, 'src/config/appVersion.ts')
const GRADLE_PATH = resolve(ROOT, 'android/app/build.gradle')
const APK_DEBUG_PATH = resolve(ROOT, 'android/app/build/outputs/apk/debug/app-debug.apk')
const PUBLIC_RELEASES_DIR = resolve(ROOT, 'public/releases')
const PUBLIC_VERSION_JSON_PATH = resolve(PUBLIC_RELEASES_DIR, 'version.json')
const RELEASE_DIR = resolve(ROOT, 'dist-release')

const GITHUB_REPO = 'MarkSerna/finanzasapp'

function parseArgs(argv) {
  let bump = 'patch'
  let notes = 'Mejoras generales y correcciones.'
  let skipGitHub = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--no-bump') bump = 'none'
    else if (arg === '--minor') bump = 'minor'
    else if (arg === '--major') bump = 'major'
    else if (arg === '--skip-github') skipGitHub = true
    else if (arg === '--notes' && argv[i + 1]) {
      notes = argv[i + 1]
      i++
    }
  }
  return { bump, notes, skipGitHub }
}

function bumpSemver(versionName, bump) {
  const parts = versionName.split('.').map((n) => Number(n) || 0)
  while (parts.length < 3) parts.push(0)
  if (bump === 'major') return `${parts[0] + 1}.0.0`
  if (bump === 'minor') return `${parts[0]}.${parts[1] + 1}.0`
  if (bump === 'patch') return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
  return versionName
}

function hasAuthenticatedGhCli() {
  const res = spawnSync('gh', ['auth', 'status'], { stdio: 'ignore' })
  return res.status === 0
}

async function main() {
  const { bump, notes, skipGitHub } = parseArgs(process.argv.slice(2))

  const versionContent = readFileSync(VERSION_TS_PATH, 'utf8')
  const codeMatch = versionContent.match(/APP_VERSION_CODE\s*=\s*(\d+)/)
  const nameMatch = versionContent.match(/APP_VERSION_NAME\s*=\s*['"]([^'"]+)['"]/)

  const currentCode = codeMatch ? Number(codeMatch[1]) : 1
  const currentName = nameMatch ? nameMatch[1] : '1.0.0'

  const nextCode = bump === 'none' ? currentCode : currentCode + 1
  const nextName = bump === 'none' ? currentName : bumpSemver(currentName, bump)
  const tagName = `v${nextName}`
  const apkFileName = `finanzasapp-${tagName}.apk`
  const apkUrl = `https://github.com/${GITHUB_REPO}/releases/download/${tagName}/${apkFileName}`

  console.log(`\n🚀 Preparando release FinanzasApp ${tagName} (build ${nextCode})...`)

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

  // 3. Actualizar public/releases/version.json (servido por Vercel)
  mkdirSync(PUBLIC_RELEASES_DIR, { recursive: true })
  const versionJson = {
    versionCode: nextCode,
    versionName: nextName,
    releasedAt: new Date().toISOString(),
    notes,
    apkUrl,
  }
  writeFileSync(PUBLIC_VERSION_JSON_PATH, `${JSON.stringify(versionJson, null, 2)}\n`, 'utf8')

  // 4. Compilar web + sincronizar Capacitor + compilar APK
  console.log('📦 Compilando bundle web y sincronizando Android...')
  execSync('pnpm build', { stdio: 'inherit', cwd: ROOT })
  execSync('pnpm exec cap sync android', { stdio: 'inherit', cwd: ROOT })

  console.log('🤖 Compilando APK con Gradle...')
  const gradleCmd =
    process.platform === 'win32' ? '.\\gradlew.bat assembleDebug' : './gradlew assembleDebug'
  execSync(gradleCmd, { stdio: 'inherit', cwd: resolve(ROOT, 'android') })

  if (!existsSync(APK_DEBUG_PATH)) {
    throw new Error(`No se encontró el APK compilado en ${APK_DEBUG_PATH}`)
  }

  // 5. Copiar APK a dist-release/
  mkdirSync(RELEASE_DIR, { recursive: true })
  const outApkPath = resolve(RELEASE_DIR, apkFileName)
  copyFileSync(APK_DEBUG_PATH, outApkPath)

  // 6. Publicar en GitHub Releases si gh CLI está autenticado
  if (!skipGitHub && hasAuthenticatedGhCli()) {
    console.log(`☁️ Publicando ${tagName} en GitHub Releases (${GITHUB_REPO})...`)
    const viewRes = spawnSync('gh', ['release', 'view', tagName, '--repo', GITHUB_REPO], {
      stdio: 'ignore',
    })
    if (viewRes.status === 0) {
      execSync(
        `gh release upload ${tagName} "${outApkPath}" --clobber --repo ${GITHUB_REPO}`,
        { stdio: 'inherit', cwd: ROOT },
      )
    } else {
      execSync(
        `gh release create ${tagName} "${outApkPath}" --title "FinanzasApp ${tagName}" --notes "${notes.replace(/"/g, '\\"')}" --repo ${GITHUB_REPO}`,
        { stdio: 'inherit', cwd: ROOT },
      )
    }
    console.log('\n✅ ¡APK subido a GitHub Releases!')
    console.log(`   Link directo APK: ${apkUrl}`)
    console.log('   Ahora haz commit y push de public/releases/version.json para que Vercel avise a los usuarios:')
    console.log(`   git add src/config/appVersion.ts android/app/build.gradle public/releases/version.json`)
    console.log(`   git commit -m "release: ${tagName}" && git push origin main\n`)
  } else {
    console.log(`\n✅ APK generado en: dist-release/${apkFileName}`)
    console.log('   Pasos para publicar:')
    console.log(`   1. Crea el release ${tagName} en https://github.com/${GITHUB_REPO}/releases/new y sube dist-release/${apkFileName}`)
    console.log('   2. Haz commit y push de los archivos actualizados para que Vercel publique public/releases/version.json:\n')
    console.log('      git add src/config/appVersion.ts android/app/build.gradle public/releases/version.json')
    console.log(`      git commit -m "release: ${tagName}" && git push origin main\n`)
  }
}

main().catch((err) => {
  console.error('\n❌ Error en publish-apk:', err.message)
  process.exit(1)
})
