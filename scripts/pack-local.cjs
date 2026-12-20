const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { build, Platform, Arch } = require('electron-builder');
const pkg = require('../package.json');
(async () => {
  const root = path.resolve(__dirname, '..');
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-converter-pack-'));
  try {
    await build({ projectDir: root, targets: Platform.MAC.createTarget(['dir'], Arch.arm64),
      config: { directories: { output: temporary } }, publish: 'never' });
    const app = path.join(temporary, 'mac-arm64/Quick Converter.app');
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
    await fs.mkdir(path.join(root, 'dist'), { recursive: true });
    const zip = path.join(root, 'dist', `Quick-Converter-${pkg.version}-arm64.zip`);
    await fs.rm(zip, { force: true });
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--noextattr', '--keepParent', app, zip]);
    console.log(`Verified local app archived at: ${zip}`);
  } finally { await fs.rm(temporary, { recursive: true, force: true }); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
