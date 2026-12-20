const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { signAsync } = require('@electron/osx-sign');

// @electron/osx-sign's generic binary check includes .pak/.dat resource files.
// Sign only Mach-O executables, libraries, frameworks and app bundles. Signing
// data files adds extended-attribute signatures that can invalidate the bundle.
function isMachO(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    return ['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca'].includes(head.toString('hex'));
  } catch { return false; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
module.exports = async options => {
  // Sign a clean staging copy outside Documents/file-provider directories.
  // Only the newly generated build artifact is touched, never user media.
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-converter-sign-'));
  const staged = path.join(temporary, path.basename(options.app));
  try {
    execFileSync('/usr/bin/ditto', ['--norsrc', '--noextattr', '--noqtn', options.app, staged]);
    execFileSync('/usr/bin/xattr', ['-cr', staged]);
    await signAsync({
      ...options, app: staged, identity: '-', timestamp: 'none',
      preAutoEntitlements: false, preEmbedProvisioningProfile: false,
      optionsForFile: file => ({ ...options.optionsForFile?.(file), timestamp: 'none' }),
      ignore: [file => !file.endsWith('.app') && !file.endsWith('.framework') && !isMachO(file)],
    });
    fs.rmSync(options.app, { recursive: true });
    execFileSync('/usr/bin/ditto', ['--norsrc', '--noextattr', '--noqtn', staged, options.app]);
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', options.app]);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
};
