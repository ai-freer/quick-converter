const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { version } = require('../package.json');
const { buildNativeApp } = require('./pack-native.cjs');
const engineRecipe = require('./release/engine-sources.json');
const updates = require('./release/sparkle.cjs');

const root = path.resolve(__dirname, '..');
const releaseFiles = path.join(__dirname, 'release');
const notaryProfile = process.env.QUICK_CONVERTER_NOTARY_PROFILE ||
  spawnSync('git', ['config', '--local', '--get', 'quickconverter.notaryProfile'],
    { cwd: root, encoding: 'utf8' }).stdout?.trim() || 'quick-converter-notary';
const cmakeArchive = {
  file: 'cmake-4.5.1-macos-universal.tar.gz',
  url: 'https://github.com/Kitware/CMake/releases/download/v4.5.1/cmake-4.5.1-macos-universal.tar.gz',
  sha256: 'e1fb288543e4eb2a410e385ecebc64323bda51f0205782f2b094ccd5d572ca2d',
};

const run = (file, args, options) => execFileSync(file, args, { stdio: 'inherit', ...options });
const read = (file, args) => execFileSync(file, args, { encoding: 'utf8' });
const sha256 = file => read('/usr/bin/shasum', ['-a', '256', file]).split(/\s+/)[0];

function downloadVerified({ file, url, sha256: expected }, directory) {
  const destination = path.join(directory, file);
  const cached = process.env.QUICK_CONVERTER_CACHE && path.join(process.env.QUICK_CONVERTER_CACHE, file);
  if (cached && fs.existsSync(cached)) {
    fs.copyFileSync(cached, destination);
    if (sha256(destination) !== expected) throw new Error(`SHA-256 mismatch: ${file}`);
    return destination;
  }
  console.log(`Downloading ${file}`);
  run('/usr/bin/curl', [
    '--fail', '--silent', '--show-error', '--location', '--retry', '2', '--max-time', '180',
    '--proto', '=https', '--proto-redir', '=https', '--output', destination, url,
  ]);
  if (sha256(destination) !== expected) throw new Error(`SHA-256 mismatch: ${file}`);
  return destination;
}

function signingIdentity() {
  const requested = process.env.QUICK_CONVERTER_SIGNING_IDENTITY;
  const identities = read('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning']);
  const matches = [...identities.matchAll(/^\s*\d+\)\s+([0-9A-F]{40})\s+"(Developer ID Application: .+)"$/gm)]
    .filter(([, hash, name]) => !requested || requested.toUpperCase() === hash || requested === name);
  if (matches.length !== 1) {
    throw new Error('Select one available Developer ID Application certificate with QUICK_CONVERTER_SIGNING_IDENTITY.');
  }
  return matches[0][1];
}

function buildEngine(work, sourceZip) {
  // Reuse both halves of the published GPL build together, only when explicitly selected.
  if (process.env.QUICK_CONVERTER_REUSE_ENGINE === '0.2.11') {
    const previous = path.join(root, 'dist/release-v0.2.11/Quick-Converter-0.2.11');
    const archive = previous + '-arm64.zip';
    const sources = previous + '-FFmpeg-corresponding-source.zip';
    if (sha256(archive) !== 'e90d886e28e0f5cca05262170df4bcfb37d4360395defd869646a0de665ea986' ||
        sha256(sources) !== '10967e64fd53cad93c67289ac157189240769ccf92390109647ff1174aa59f28') {
      throw new Error('Cached engine and source must match the published v0.2.11 pair.');
    }
    run('/usr/bin/ditto', ['-x', '-k', archive, path.join(work, 'previous')]);
    const dir = path.join(work, 'previous/Quick Converter.app/Contents/Resources/engine');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json')));
    const recipe = ({ version, sources }) => ({ version, sources: sources.map(({ file, sha256 }) => ({ file, sha256 })) });
    require('node:assert/strict').deepEqual(recipe(manifest), recipe(engineRecipe));
    fs.copyFileSync(sources, sourceZip);
    return dir;
  }
  const source = path.join(work, 'source-archive');
  fs.mkdirSync(source);
  for (const archive of engineRecipe.sources) downloadVerified(archive, source);
  fs.writeFileSync(path.join(source, 'SHA256SUMS'), engineRecipe.sources
    .map(({ file, sha256 }) => `${sha256}  ${file}\n`).join(''));
  fs.copyFileSync(path.join(root, 'COPYING.GPLv3'), path.join(source, 'COPYING.GPLv3'));
  fs.copyFileSync(path.join(releaseFiles, 'FFmpeg-source.md'), path.join(source, 'README.md'));
  const buildScript = path.join(source, 'build-ffmpeg.sh');
  fs.copyFileSync(path.join(releaseFiles, 'build-ffmpeg.sh'), buildScript);
  fs.chmodSync(buildScript, 0o755);

  let cmake = process.env.CMAKE;
  if (!cmake) {
    const tool = downloadVerified(cmakeArchive, work);
    run('/usr/bin/tar', ['-xzf', tool, '-C', work]);
    cmake = path.join(work, 'cmake-4.5.1-macos-universal/CMake.app/Contents/bin/cmake');
  }
  run(cmake, ['--version']);
  console.log('Building FFmpeg, FFprobe, x264, x265 and LAME');
  const build = path.join(work, 'engine-build');
  run('/bin/bash', [buildScript, build], { env: { ...process.env, CMAKE: cmake } });
  run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--noextattr', '--keepParent', source, sourceZip]);
  return path.join(build, 'prefix/bin');
}

function signApp(app, { engine, executable }, identity) {
  const node = path.join(engine, 'node');
  const ffmpeg = path.join(engine, 'ffmpeg');
  const ffprobe = path.join(engine, 'ffprobe');
  const fast = path.join(engine, 'fast-upscale');
  for (const binary of [node, ffmpeg, ffprobe, fast, executable]) {
    run('/usr/bin/lipo', [binary, '-verify_arch', 'arm64']);
    const build = read('/usr/bin/xcrun', ['vtool', '-arch', 'arm64', '-show-build', binary]);
    const [, major, minor, patch = '0'] = build.match(/\bminos\s+(\d+)\.(\d+)(?:\.(\d+))?/) || [];
    if (!major || Number(major) * 10000 + Number(minor) * 100 + Number(patch) > 130500) {
      throw new Error(`${path.basename(binary)} must support macOS 13.5: ${build.trim()}`);
    }
    const dylibs = read('/usr/bin/otool', ['-arch', 'arm64', '-L', binary]).split('\n').slice(1);
    const external = dylibs.filter(line => line.trim() && !/^\s+\/(?:System\/Library|usr\/lib)\//.test(line) &&
      !(binary === executable && line.trim().startsWith('@rpath/Sparkle.framework/Versions/B/Sparkle ')));
    if (binary === executable && !dylibs.some(line => line.includes('@rpath/Sparkle.framework/'))) {
      throw new Error('Release binary missing Sparkle');
    }
    if (external.length) throw new Error(`${binary} depends on unbundled libraries:\n${external.join('\n')}`);
  }

  const options = ['--force', '--options', 'runtime', '--timestamp', '--sign', identity];
  updates.signFramework(app, options);
  run('/usr/bin/codesign', [...options, '--entitlements', path.join(releaseFiles, 'node-entitlements.plist'), node]);
  for (const binary of [ffmpeg, ffprobe, fast, app]) run('/usr/bin/codesign', [...options, binary]);
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  run(node, ['-e', 'const increment = new Function("n", "return n + 1"); for (let i = 0; i < 100000; i++) increment(i);']);
}

function notarize(app, work) {
  const submission = path.join(work, `Quick-Converter-${version}-arm64-for-notary.zip`);
  run('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, submission]);
  const notaryOptions = ['--keychain-profile', notaryProfile, '--output-format', 'json'];
  const { id } = JSON.parse(read('/usr/bin/xcrun', ['notarytool', 'submit', submission, ...notaryOptions]));
  if (!id) throw new Error('Apple did not return a notarization submission ID.');
  console.log(`Apple notarization submission: ${id}`);
  const { status } = JSON.parse(read('/usr/bin/xcrun', ['notarytool', 'wait', id, ...notaryOptions]));
  if (status !== 'Accepted') {
    run('/usr/bin/xcrun', ['notarytool', 'log', id, '--keychain-profile', notaryProfile]);
    throw new Error(`Apple notarization returned ${status} for ${id}.`);
  }
  run('/usr/bin/xcrun', ['stapler', 'staple', app]);
}

function packRelease() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Release builds require an Apple Silicon Mac.');
  const output = path.resolve(root, process.env.QUICK_CONVERTER_RELEASE_DIR || `dist/release-v${version}`);
  if (fs.existsSync(output)) throw new Error(`Release output already exists: ${output}`);
  const identity = signingIdentity();
  run('/usr/bin/xcrun', ['--find', 'swiftc']);
  run('pkg-config', ['--version']);
  try {
    read('/usr/bin/xcrun', ['notarytool', 'history', '--keychain-profile', notaryProfile, '--output-format', 'json']);
  } catch {
    throw new Error(`Unable to access Apple notarization using the Keychain profile ${notaryProfile}.`);
  }

  fs.mkdirSync(path.dirname(output), { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-converter-release-'));
  let assets;
  try {
    assets = fs.mkdtempSync(path.join(path.dirname(output), '.quick-converter-release-'));
    const installer = `Quick-Converter-${version}-arm64.zip`;
    const sourceArchive = `Quick-Converter-${version}-FFmpeg-corresponding-source.zip`;
    const sparkle = updates.prepare(work, downloadVerified);
    const engineDir = buildEngine(work, path.join(assets, sourceArchive));
    const app = path.join(work, 'Quick Converter.app');
    const manifest = path.join(work, 'manifest.json');
    fs.writeFileSync(manifest, JSON.stringify({
      ...engineRecipe, platform: 'darwin-arm64', provider: 'Quick Converter',
      ffmpegLicense: 'GPL-3.0-or-later', sourceArchive,
    }, null, 2) + '\n');
    const files = buildNativeApp(app, {
      sparkle, engineDir, manifest, notices: path.join(releaseFiles, 'THIRD-PARTY-NOTICES.md'),
    });
    signApp(app, files, identity);
    notarize(app, work);

    const zip = path.join(assets, installer);
    run('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip]);
    const verification = path.join(work, 'verified');
    run('/usr/bin/ditto', ['-x', '-k', zip, verification]);
    const extracted = path.join(verification, path.basename(app));
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', extracted]);
    run('/usr/bin/xcrun', ['stapler', 'validate', extracted]);
    run('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=4', extracted]);
    run('/usr/bin/syspolicy_check', ['distribution', extracted]);
    updates.signFeed(sparkle.dir, zip, version);
    fs.writeFileSync(path.join(assets, 'SHA256SUMS.txt'), [installer, sourceArchive, 'appcast.xml']
      .map(file => `${sha256(path.join(assets, file))}  ${file}\n`).join(''));

    if (fs.existsSync(output)) throw new Error(`Release output already exists: ${output}`);
    fs.renameSync(assets, output);
    console.log(`Verified release assets: ${output}`);
  } finally {
    if (assets) fs.rmSync(assets, { recursive: true, force: true });
    fs.rmSync(work, { recursive: true, force: true });
  }
}

try {
  packRelease();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
