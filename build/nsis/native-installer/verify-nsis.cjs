const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const { join, resolve } = require('node:path')
const { NsisScriptGenerator } = require('app-builder-lib/out/targets/nsis/nsisScriptGenerator')

// Compile fixtures only. A PE-shaped DLL lets makensis discover the export
// names. Its exports contain no code and the fixtures must never be executed.
const root = resolve(__dirname, '../../..')
const tools = join(root, 'artifacts/installer-1.16-tools')
const compiler = join(tools, 'nsis-3.0.4.1/makensis.exe')
const resources = join(tools, 'nsis-resources-3.4.1/plugins/x86-unicode')
const templates = join(root, 'node_modules/app-builder-lib/templates/nsis')
const output = mkdtempSync(join(root, 'artifacts/installer-native-static-'))
const plugins = join(output, 'compile-only')
mkdirSync(plugins)

const names = readFileSync(join(__dirname, 'plugin.def'), 'utf8').trim().split(/\r?\n/).slice(2).map(line => line.trim()).sort()
const dll = Buffer.alloc(2048)
dll.write('MZ')
dll.writeUInt32LE(0x80, 0x3c)
dll.write('PE\0\0', 0x80, 'binary')
const file = 0x84
const optional = file + 20
const section = optional + 224
dll.writeUInt16LE(0x14c, file)
dll.writeUInt16LE(1, file + 2)
dll.writeUInt16LE(224, file + 16)
dll.writeUInt16LE(0x2002, file + 18)
dll.writeUInt16LE(0x10b, optional)
dll.writeUInt32LE(0x2000, optional + 56)
dll.writeUInt32LE(0x200, optional + 60)
dll.writeUInt32LE(16, optional + 92)
dll.writeUInt32LE(0x1000, optional + 96)
dll.writeUInt32LE(0x300, optional + 100)
dll.write('.edata', section)
dll.writeUInt32LE(0x600, section + 8)
dll.writeUInt32LE(0x1000, section + 12)
dll.writeUInt32LE(0x600, section + 16)
dll.writeUInt32LE(0x200, section + 20)
const directory = 0x200
dll.writeUInt32LE(0x1070, directory + 12)
dll.writeUInt32LE(1, directory + 16)
dll.writeUInt32LE(names.length, directory + 20)
dll.writeUInt32LE(names.length, directory + 24)
dll.writeUInt32LE(0x1100, directory + 28)
dll.writeUInt32LE(0x1140, directory + 32)
dll.writeUInt32LE(0x1180, directory + 36)
dll.write('AuriInstallerUI.dll\0', 0x270)
let nameOffset = 0x3b0
for (const [index, name] of names.entries()) {
  dll.writeUInt32LE(0x1500, 0x300 + index * 4)
  dll.writeUInt32LE(0x1000 + nameOffset - directory, 0x340 + index * 4)
  dll.writeUInt16LE(index, 0x380 + index * 2)
  nameOffset += dll.write(name + '\0', nameOffset)
}
writeFileSync(join(plugins, 'AuriInstallerUI.dll'), dll)

const generator = new NsisScriptGenerator()
generator.include(join(templates, 'include/StdUtils.nsh'))
generator.addIncludeDir(join(templates, 'include'))
generator.addIncludeDir(templates)
generator.flags(['updated', 'force-run', 'keep-shortcuts', 'no-desktop-shortcut', 'delete-app-data', 'allusers', 'currentuser'])
generator.addPluginDir('x86-unicode', resources)
generator.macro('addLangs', ['!insertmacro MUI_LANGUAGE "English"', '!insertmacro MUI_LANGUAGE "PortugueseBR"'])
const language = readFileSync(join(templates, 'messages.yml'), 'utf8') + '\n' +
  readFileSync(join(templates, 'assistedMessages.yml'), 'utf8')
// This check tests structure. Upstream localized strings are compile-only stubs.
const upstreamStrings = [...new Set([...language.matchAll(/^([a-zA-Z][\w-]*):\s*$/gm)].map(match => match[1]))]
const defaults = {
  PROJECT_DIR: root, APP_ID: 'app.auri.desktop', APP_GUID: '6af4fead-2076-5c6e-b5ab-c262254e968d',
  UNINSTALL_APP_KEY: '6af4fead-2076-5c6e-b5ab-c262254e968d', PRODUCT_NAME: 'Auri', PRODUCT_FILENAME: 'Auri',
  APP_FILENAME: 'auri-desktop', APP_DESCRIPTION: 'Auri Desktop', VERSION: '1.16.0', APP_PACKAGE_NAME: 'auri-desktop',
  SHORTCUT_NAME: 'Auri', UNINSTALL_DISPLAY_NAME: 'Auri', APP_BUILD_DIR: join(output, 'payload'),
  UNINSTALLER_OUT_FILE: join(output, 'uninstaller.dat'), INSTALL_MODE_PER_ALL_USERS_REQUIRED: ''
}
mkdirSync(defaults.APP_BUILD_DIR)
writeFileSync(join(defaults.APP_BUILD_DIR, 'placeholder.txt'), 'compile-only fixture')
writeFileSync(defaults.UNINSTALLER_OUT_FILE, 'compile-only fixture')

for (const [name, native, uninstaller] of [
  ['default', false, false], ['native', true, false],
  ['default-uninstaller', false, true], ['native-uninstaller', true, true]
]) {
  const defines = { ...defaults }
  if (native) defines.AURI_NATIVE_UI_PLUGIN_DIR = plugins
  if (uninstaller) defines.BUILD_UNINSTALLER = ''
  const script = [
    'Unicode true',
    'OutFile "' + join(output, name + '-never-run.exe') + '"',
    generator.build(),
    ...upstreamStrings.flatMap(key => [
      'LangString ' + key + ' 1033 "' + key + '"',
      'LangString ' + key + ' 1046 "' + key + '"'
    ]),
    '!include "' + join(root, 'build/nsis', native ? 'native-installer/entry.nsh' : 'installer.nsh') + '"',
    '!include "' + join(templates, 'installer.nsi') + '"'
  ].join('\r\n')
  const filename = join(output, name + '.nsi')
  writeFileSync(filename, '\ufeff' + script, 'utf8')
  const arguments = ['/WX', '/V3', ...Object.entries(defines).map(([key, value]) => '/D' + key + (value ? '=' + value : '')), '-']
  const result = spawnSync(compiler, arguments, { input: Buffer.from('\ufeff' + script, 'utf8'), encoding: 'utf8', cwd: templates, windowsHide: true, shell: false,
    env: { ...process.env, TEMP: output, TMP: output } })
  writeFileSync(join(output, name + '.txt'), (result.stdout ?? '') + (result.stderr ?? ''))
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  console.log(name + ': makensis compiled ' + filename)
}

assert(readFileSync(join(output, 'default-uninstaller-never-run.exe')).equals(
  readFileSync(join(output, 'native-uninstaller-never-run.exe'))
), 'The native build must keep the uninstaller byte-identical for the same compile-only inputs.')

const updaterScript = readFileSync(join(root, 'node_modules/electron-updater/out/NsisUpdater.js'), 'utf8')
assert.match(updaterScript, /const args = \["--updated"\];[\s\S]*?args\.push\("\/S"\);[\s\S]*?args\.push\("--force-run"\);/)
const manifest = JSON.parse(readFileSync(join(root, 'build/generated/browser-extension/manifest.json'), 'utf8'))
assert.equal(manifest.version, '0.3.2')
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
assert.equal(packageJson.build.appId, 'app.auri.desktop')
assert.equal(packageJson.build.nsis.include, 'build/nsis/installer.nsh')
assert.equal(packageJson.build.nsis.perMachine, false)
assert.equal(packageJson.build.publish[0].channel, 'latest')
console.log('Updater arguments, package identity and Embedded extension version checked.')
