const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const repository = 'https://github.com/ai-freer/quick-converter';
const feedURL = repository + '/releases/latest/download/appcast.xml';
const account = 'local.quickconverter.app';
const archive = {
  file: 'Sparkle-2.11.0.tar.xz',
  url: 'https://github.com/sparkle-project/Sparkle/releases/download/2.11.0/Sparkle-2.11.0.tar.xz',
  sha256: '34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e',
};
const publicKeyPin = '009bbb8ae5312279821240ff342c703b3e94c543b3e1a56b11e6e47830476ccd';

function prepare(work, downloadVerified) {
  const dir = path.join(work, 'sparkle');
  fs.mkdirSync(dir);
  const file = downloadVerified(archive, work);
  execFileSync('/usr/bin/tar', ['-xf', file, '-C', dir]);
  const publicKey = execFileSync(path.join(dir, 'bin/generate_keys'), ['--account', account, '-p'],
    { encoding: 'utf8' }).trim();
  if (createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex') !== publicKeyPin) {
    throw new Error('Sparkle 更新签名与已发布版本不匹配，请检查此项目的 Keychain 凭据。');
  }
  return { dir, plist: {
    SUFeedURL: feedURL, SUPublicEDKey: publicKey, SUEnableAutomaticChecks: true,
    SUAutomaticallyUpdate: false, SUEnableSystemProfiling: false, SUAllowsPackageUpdates: false,
    SUVerifyUpdateBeforeExtraction: true, SURequireSignedFeed: true, SURequireFeedBundleIdentifier: true,
  } };
}

function embed(contents, dir) {
  const frameworks = path.join(contents, 'Frameworks');
  const dest = path.join(frameworks, 'Sparkle.framework');
  fs.mkdirSync(frameworks, { recursive: true });
  execFileSync('/usr/bin/ditto', ['--norsrc', '--noextattr', path.join(dir, 'Sparkle.framework'), dest]);
  // Only strip development files from the newly staged copy, before signing.
  for (const name of ['Headers', 'PrivateHeaders', 'Modules']) {
    fs.unlinkSync(path.join(dest, name));
    fs.rmSync(path.join(dest, 'Versions/B', name), { recursive: true });
  }
  fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(contents, 'Resources/SPARKLE-LICENSE'));
  return ['-F', dir, '-framework', 'Sparkle', '-Xlinker', '-rpath', '-Xlinker', '@executable_path/../Frameworks'];
}

function signFramework(app, options) {
  const framework = path.join(app, 'Contents/Frameworks/Sparkle.framework');
  for (const target of ['XPCServices/Downloader.xpc', 'XPCServices/Installer.xpc', 'Autoupdate', 'Updater.app', '']) {
    execFileSync('/usr/bin/codesign', [...options, target ? path.join(framework, 'Versions/B', target) : framework]);
  }
}

function signFeed(dir, zip, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || path.basename(zip) !== `Quick-Converter-${version}-arm64.zip`) {
    throw new Error('Invalid update version or archive name');
  }
  const sign = (...args) => execFileSync(path.join(dir, 'bin/sign_update'),
    ['--account', account, ...args], { encoding: 'utf8' }).trim();
  const signature = sign('-p', zip);
  sign('--verify', zip, signature);
  const feed = path.join(path.dirname(zip), 'appcast.xml');
  const url = `${repository}/releases/download/v${version}/${path.basename(zip)}`;
  fs.writeFileSync(feed, `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Quick Converter</title>
    <sparkle:bundleIdentifier>${account}</sparkle:bundleIdentifier>
    <item>
      <title>Quick Converter ${version}</title>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <sparkle:version>${version}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>13.5</sparkle:minimumSystemVersion>
      <enclosure url="${url}" length="${fs.statSync(zip).size}" type="application/octet-stream" sparkle:edSignature="${signature}"/>
    </item>
  </channel>
</rss>
`);
  sign(feed);
  sign('--verify', feed);
}

module.exports = { prepare, embed, signFramework, signFeed };
