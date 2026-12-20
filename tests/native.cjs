const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const media = require('../src/core/media.cjs');
const { version } = require('../package.json');

const root = path.resolve(__dirname, '..');
const run = (file, args) => execFileSync(file, args, { encoding: 'utf8', timeout: 15_000 }).trim();
const ff = args => media.run(media.binaries().ffmpeg, ['-v', 'error', '-y', ...args]);

async function waitFor(description, check, timeout = 12_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch {}
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'qc-native-ui-'));
  const profile = path.join(temp, 'profile');
  const prefs = path.join(profile, 'preferences.json');
  const fixed = path.join(temp, '固定位置');
  const artifacts = path.join(root, 'output/native');
  const source = path.join(temp, '演示视频.mp4');
  const subtitle = path.join(temp, 'source.srt');
  const helper = path.join(temp, 'native-ax');
  const app = process.env.TEST_APP_PATH ?? path.join(temp, 'Quick Converter.app');
  const launchArgument = `--user-data-dir=${profile}`;
  let pid;
  try {
    await Promise.all([fs.mkdir(artifacts, { recursive: true }), fs.mkdir(profile), fs.mkdir(fixed)]);
    await fs.writeFile(prefs, JSON.stringify({ directory: fixed, theme: 'light', language: 'zh' }));
    await fs.writeFile(subtitle, '1\n00:00:00,200 --> 00:00:02,000\n你好，世界\n');
    await ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=3',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-i', subtitle,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-c:s', 'mov_text', source]);
    run('/usr/bin/xcrun', ['swiftc', path.join(__dirname, 'native-ax.swift'), '-o', helper]);
    if (!process.env.TEST_APP_PATH) {
      run('/usr/bin/ditto', ['-x', '-k', path.join(root, `dist/Quick-Converter-${version}-arm64.zip`), temp]);
    }
    run('/usr/bin/open', ['-n', '-a', app, '--args', launchArgument]);
    pid = await waitFor('native app launch', () => run('/bin/ps', ['-axo', 'pid=,command=']).split('\n')
      .find(line => line.includes('/Contents/MacOS/Quick Converter ') && line.endsWith(launchArgument))?.trim().split(/\s+/)[0]);

    const ax = (...args) => run(helper, [pid, ...args]);
    const tree = () => ax('tree');
    const contains = text => waitFor(text, () => tree().includes(text));
    const press = (title, role = 'AXButton') => ax('press', title, '', role);
    const selectMode = title => press(title, tree().includes(`AXCheckBox ${title}`) ? 'AXCheckBox' : 'AXButton');
    const screenshot = name => run('/usr/sbin/screencapture', ['-x', '-o', '-l', ax('windowID'), path.join(artifacts, name)]);
    const setAppearance = async (title, value) => {
      ax('menu-press', '显示');
      ax('menu-press', '外观');
      ax('menu-press', title);
      await waitFor(`saved ${value} appearance`, async () => JSON.parse(await fs.readFile(prefs, 'utf8')).theme === value);
    };
    const output = ext => path.join(temp, `演示视频_导出.${ext}`);
    const save = async ext => {
      press('导出文件');
      await contains('AXSheet');
      press('保存');
      await waitFor(`output .${ext}`, () => fs.stat(output(ext)), 30_000);
      await contains('导出完成');
    };

    await contains('拖入视频或音频');
    await waitFor('conversion engine ready', () => /(?:Mac 硬件加速|本地转换引擎)已就绪/.test(tree()));
    const startup = tree();
    assert.match(startup, /AXButton 选择文件…/);
    assert.match(startup, /AXButton 保存位置/);
    assert.doesNotMatch(startup, /导出文件|导入文件后显示导出方式|AX(?:Button|CheckBox) 视频/);
    screenshot('00-startup-light.png');
    await setAppearance('深色', 'dark');
    screenshot('00-startup-dark.png');
    await setAppearance('浅色', 'light');
    press('选择文件…');
    await contains('AXSheet');
    press('取消');
    await waitFor('startup import button restored', () => ax('enabled', '选择文件…', '', 'AXButton') === 'true');
    run('/usr/bin/open', ['-a', app, source]);
    await contains('AXStaticText 演示视频.mp4');
    await waitFor('fixed save location', () => /AXButton 保存位置\|.*固定位置/.test(tree()));
    await waitFor('size estimate', () => /AXStaticText 约 [\d.]+ (KB|MB)/.test(tree()));
    press('与源文件相同');
    await contains('AXStaticText 与源文件相同');
    assert.equal(JSON.parse(await fs.readFile(prefs, 'utf8')).directory, undefined);
    await contains('直接封装 · 无损极速');
    assert.doesNotMatch(tree(), /放大方式|AI 快速超分/);
    press('更换文件');
    await contains('AXSheet');
    press('取消');
    await waitFor('controls restored after cancelling the file panel', () => ax('enabled', '导出文件', '', 'AXButton') === 'true');
    screenshot('01-native-light.png');
    for (const [menu, language, choice, label, value] of [
      ['显示', '语言', 'English', 'Lossless remux', 'en'],
      ['View', 'Language', '简体中文', '直接封装 · 无损极速', 'zh'],
    ]) {
      for (const item of [menu, language, choice]) ax('menu-press', item);
      await contains(label);
      assert.match(tree(), /演示视频.mp4/);
      const saved = JSON.parse(await fs.readFile(prefs, 'utf8'));
      assert.equal(saved.language, value);
      assert.equal(saved.theme, 'light');
    }

    press('下一帧');
    await contains('00:00.033 /');
    await contains('时间轴所在画面');
    ax('drag', '封面时间', '150');
    await waitFor('dragged playhead', () => /AXStaticText 00:01\.\d+ \/|AXStaticText 00:02\.\d+ \//.test(tree()));
    await waitFor('cover selection', () => {
      if (tree().includes('视频截帧')) return true;
      press('设为封面');
      return false;
    });
    await contains('重新编码');
    assert.ok(tree().includes('直接复制'), 'compatible AAC is copied with the cover');
    await save('mp4');
    const video = await media.probe(output('mp4'));
    assert.equal(video.video.frames, 93);
    assert.equal(video.audio.codec, 'aac');

    selectMode('音频');
    await contains('音频转换');
    await save('mp3');
    assert.equal((await media.probe(output('mp3'))).audio.codec, 'mp3');
    selectMode('GIF');
    await contains('GIF 开始');
    await contains('GIF 结束');
    ax('drag', 'GIF 结束', '-200');
    await waitFor('trimmed GIF range', () => /截取 0 到 2\.\d+ 秒/.test(tree()));
    screenshot('03-native-gif.png');
    await save('gif');
    const gif = await media.probe(output('gif'));
    assert.equal(gif.video.codec, 'gif');
    assert.ok(gif.duration < 2.9, 'trim handle shortened the exported GIF');
    selectMode('字幕');
    await contains('提取字幕轨');
    await save('srt');
    assert.match(await fs.readFile(output('srt'), 'utf8'), /你好，世界/);

    selectMode('视频');
    await contains('设为封面');
    await setAppearance('深色', 'dark');
    screenshot('02-native-dark.png');
    console.log('PASS: startup, file picker, save location, appearance, frame stepping, cover, and video / audio / GIF / SRT exports.');
  } finally {
    if (pid) {
      try { process.kill(Number(pid), 'SIGTERM'); } catch {}
    }
    await fs.rm(temp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
