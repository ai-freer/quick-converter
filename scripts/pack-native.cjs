const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { version } = require('../package.json');

const root = path.resolve(__dirname, '..');
const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' });

function buildNativeApp(app, {
  sparkle,
  engineDir = path.join(root, 'vendor/darwin-arm64'),
  manifest = path.join(root, 'vendor/manifest.json'),
  notices = path.join(root, 'THIRD-PARTY-NOTICES.md'),
} = {}) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('需要 Apple Silicon Mac 和 Xcode 26 或更新版本');
  const contents = path.join(app, 'Contents');
  const resources = path.join(contents, 'Resources');
  const executable = path.join(contents, 'MacOS', 'Quick Converter');
  const engine = path.join(resources, 'engine');
  const sources = fs.readdirSync(path.join(root, 'src/native')).filter(file => file.endsWith('.swift')).sort();
  for (const directory of [path.dirname(executable), engine, path.join(resources, 'core')]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  const updaterFlags = sparkle ? require('./release/sparkle.cjs').embed(contents, sparkle.dir) : [];
  run('/usr/bin/xcrun', ['swiftc', '-O', '-target', 'arm64-apple-macosx13.5', ...updaterFlags,
    ...sources.map(file => path.join(root, 'src/native', file)), '-o', executable]);
  run('/usr/bin/xcrun', ['swiftc', '-O', '-target', 'arm64-apple-macosx13.5',
    path.join(root, 'src/upscale/FastUpscale.swift'), '-o', path.join(engine, 'fast-upscale')]);
  for (const file of ['ffmpeg', 'ffprobe']) fs.copyFileSync(path.join(engineDir, file), path.join(engine, file));
  fs.copyFileSync(process.execPath, path.join(engine, 'node'));
  const nodeLicense = process.env.QUICK_CONVERTER_NODE_LICENSE || path.join(path.dirname(path.dirname(process.execPath)), 'LICENSE');
  fs.copyFileSync(nodeLicense, path.join(engine, 'NODE-LICENSE'));
  fs.copyFileSync(manifest, path.join(engine, 'manifest.json'));
  for (const file of ['native-worker.cjs', 'media.cjs']) fs.copyFileSync(path.join(root, 'src/core', file), path.join(resources, 'core', file));
  fs.copyFileSync(path.join(root, 'assets/icon.icns'), path.join(resources, 'icon.icns'));
  fs.copyFileSync(notices, path.join(resources, 'THIRD-PARTY-NOTICES.md'));
  for (const file of ['LICENSE', 'COPYING.GPLv3']) fs.copyFileSync(path.join(root, file), path.join(resources, file));

  const plist = {
    ...sparkle?.plist,
    CFBundleIdentifier: 'local.quickconverter.app',
    CFBundleName: 'Quick Converter',
    CFBundleDisplayName: 'Quick Converter',
    CFBundleExecutable: 'Quick Converter',
    CFBundlePackageType: 'APPL',
    CFBundleIconFile: 'icon.icns',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    CFBundleDevelopmentRegion: 'zh_CN',
    CFBundleLocalizations: ['zh-Hans', 'en'],
    LSMinimumSystemVersion: '13.5',
    LSApplicationCategoryType: 'public.app-category.video',
    NSHighResolutionCapable: true,
    NSRequiresAquaSystemAppearance: false,
  };
  fs.writeFileSync(path.join(contents, 'Info.plist'), JSON.stringify(plist));
  run('/usr/bin/plutil', ['-convert', 'xml1', path.join(contents, 'Info.plist')]);
  return { engine, executable };
}

function packLocal() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-converter-native-'));
  const app = path.join(temp, 'Quick Converter.app');
  try {
    const { engine } = buildNativeApp(app);
    for (const file of [path.join(engine, 'node'), path.join(engine, 'ffmpeg'), path.join(engine, 'ffprobe'), path.join(engine, 'fast-upscale'), app]) {
      run('/usr/bin/codesign', ['--force', '--sign', '-', file]);
    }
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
    if (process.argv.includes('--open')) {
      run('/usr/bin/open', ['-W', app]);
      return;
    }
    const dist = path.join(root, 'dist');
    fs.mkdirSync(dist, { recursive: true });
    const zip = path.join(dist, `Quick-Converter-${version}-arm64.zip`);
    const staged = path.join(dist, `.quick-converter-${process.pid}.zip`);
    try {
      run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--noextattr', '--keepParent', app, staged]);
      fs.renameSync(staged, zip);
    } finally { fs.rmSync(staged, { force: true }); }
    console.log(`Verified native app archived at: ${zip}`);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (require.main === module) packLocal();
module.exports = { buildNativeApp };
