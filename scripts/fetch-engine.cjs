const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const manifest = require('../vendor/manifest.json');
(async () => {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('This build currently targets Apple Silicon Macs.');
  const root = path.resolve(__dirname, '../vendor');
  await fs.mkdir(path.join(root, manifest.platform), { recursive: true });
  for (const [name, file] of Object.entries(manifest.files)) {
    const target = path.join(root, manifest.platform, name);
    const valid = async () => createHash('sha256').update(await fs.readFile(target)).digest('hex') === file.sha256;
    if (!await valid().catch(() => false)) {
      const response = await fetch(file.url);
      if (!response.ok) throw new Error(`Download failed: ${response.status}`);
      const zip = path.join(root, `${name}.zip`);
      await fs.writeFile(zip, Buffer.from(await response.arrayBuffer()));
      execFileSync('/usr/bin/ditto', ['-x', '-k', zip, path.dirname(target)]);
      if (!await valid()) { await fs.rm(target, { force: true }); throw new Error(`${name} SHA-256 mismatch`); }
      await fs.rm(zip, { force: true });
    }
    await fs.chmod(target, 0o755);
    console.log(`${name} ${manifest.version}: verified`);
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
