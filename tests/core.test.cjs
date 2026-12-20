const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const m = require('../src/core/media.cjs');
let dir, source, cover, caps;
const ff = args => m.run(m.binaries().ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const countFrames = async file => JSON.parse(await m.run(m.binaries().ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'json', file])).streams[0].nb_read_frames;
const timestamps = async file => JSON.parse(await m.run(m.binaries().ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', file])).frames.map(f => Number(f.best_effort_timestamp_time));
const convert = async (media, options, name) => {
  const output = path.join(dir, name);
  return m.exportFile({ media, options, capabilities: caps, output, expectedTarget: null });
};
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-converter-test-'));
  if (process.platform === 'darwin' && process.arch === 'arm64' && !process.env.QUICK_CONVERTER_ENGINE) {
    const { ffmpeg, ffprobe } = m.binaries();
    for (const file of [ffmpeg, ffprobe]) await fs.symlink(file, path.join(dir, path.basename(file)));
    execFileSync('xcrun', ['swiftc', '-O', '-target', 'arm64-apple-macosx13.5',
      path.join(__dirname, '../src/upscale/FastUpscale.swift'), '-o', path.join(dir, 'fast-upscale')]);
    process.env.QUICK_CONVERTER_ENGINE = dir;
  }
  const original = path.join(dir, '中文 source $` test.mp4');
  await ff(['-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', original]);
  source = await m.probe(original);
  cover = path.join(dir, '封面 green.png');
  await ff(['-f', 'lavfi', '-i', 'color=c=lime:s=300x300', '-frames:v', '1', cover]);
  caps = await m.detectHardware();
});
after(async () => { await fs.rm(dir, { recursive: true, force: true }); });

test('native language switching preserves options and localizes worker messages', { skip: process.platform !== 'darwin' }, () => {
  for (const [source, test] of [['Engine', 'native-options'], ['EngineText', 'engine-text']]) {
    const executable = path.join(dir, test);
    execFileSync('xcrun', ['swiftc', '-target', 'arm64-apple-macosx13.5',
      path.join(__dirname, '../src/native/Language.swift'), path.join(__dirname, '../src/native', source + '.swift'),
      path.join(__dirname, test + '.swift'), '-o', executable]);
    execFileSync(executable);
  }
});

test('probe finds duration, frame rate, dimensions and streams', () => {
  assert.equal(source.video.fps, 30); assert.equal(source.video.width, 640);
  assert.equal(source.audio.sampleRate, 48000); assert.equal(source.video.frames, 60);
});
test('source import rejects still images even when named like a video', async () => {
  const renamed = path.join(dir, 'renamed.mp4');
  const stillGIF = path.join(dir, 'still.gif');
  await fs.copyFile(cover, renamed);
  await ff(['-i', cover, '-frames:v', '1', stillGIF]);
  for (const file of [cover, renamed, stillGIF]) {
    await assert.rejects(m.probe(file, { requireMedia: true }), /不能将静态图片作为源文件/);
  }
});
test('source import accepts single-frame video, audio and animated GIF', async () => {
  const video = path.join(dir, 'single-frame.mp4');
  const audio = path.join(dir, 'source.wav');
  const animation = path.join(dir, 'animated.gif');
  await ff(['-i', source.path, '-an', '-frames:v', '1', video]);
  await ff(['-i', source.path, '-vn', audio]);
  await ff(['-i', source.path, '-an', '-frames:v', '2', animation]);
  assert.equal((await m.probe(video, { requireMedia: true })).video.frames, 1);
  assert.ok((await m.probe(audio, { requireMedia: true })).audio);
  assert.equal((await m.probe(animation, { requireMedia: true })).video.frames, 2);
});
test('unchanged export copies compressed video bytes without encoding', async () => {
  const job = m.plan(source, { format: 'mov' }, caps);
  assert.equal(job.route, '直接封装 · 无损极速');
  const output = await convert(source, { format: 'mov' }, 'copy.mov');
  const hash = file => ff(['-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'hash', '-hash', 'sha256', '-']);
  assert.equal(await hash(source.path), await hash(output.path));
  assert.equal(Number(await countFrames(output.path)), 60);
});
test('software resize preserves all frames and timestamps', async () => {
  const output = await convert(source, { resolution: '480', bitrate: '2', engine: 'software' }, 'software.mp4');
  const probe = await m.probe(output.path);
  assert.equal(probe.video.fps, 30); assert.equal(Number(await countFrames(output.path)), 60);
  assert.equal(probe.video.width, 640); // legacy clients only set an upper bound
  const a = await timestamps(source.path), b = await timestamps(output.path);
  assert.ok(a.every((x, i) => Math.abs(x - b[i]) < 0.0001));
});
test('enlargement is opt-in, bounded, and does not affect GIF or UHD downscaling', () => {
  const size = (width, height, resolution) => m.dimensions({ width, height }, resolution, true);
  assert.deepEqual(size(640, 360, 'source'), { width: 640, height: 360 });
  assert.deepEqual(size(854, 480, '1080'), { width: 1920, height: 1080 });
  assert.deepEqual(size(720, 1280, '1080'), { width: 1080, height: 1920 });
  assert.deepEqual(size(960, 400, '1080'), { width: 1920, height: 800 });
  assert.deepEqual(size(640, 360, '2160'), { width: 640, height: 360 });
  assert.deepEqual(size(3840, 2160, '1440'), { width: 2560, height: 1440 });
  assert.deepEqual(m.plan(source, { mode: 'gif', gifSize: '720' }).dimensions, { width: 640, height: 360 });
  const job = m.plan(source, { resolution: '1080', upscale: 'lanczos' }, { h264: true, scaleVT: true });
  assert.ok(job.args.some(arg => arg.includes('flags=lanczos')));
  assert.ok(!job.args.includes('-hwaccel'));
  for (const features of [{ fastScales: [] }, { variableFrameRate: true }, { sar: 2 }]) {
    const media = { ...source, video: { ...source.video, fastScales: [2], ...features } };
    assert.throws(() => m.plan(media, { resolution: '1080', upscale: 'ai' }), /普通放大/);
  }
});
test('Lanczos with hardware encoding enlarges in display orientation and supports cover', async () => {
  const output = await convert(source, { resolution: '1080', upscale: 'lanczos', coverPath: cover }, 'fullHD.mp4');
  const result = await m.probe(output.path);
  assert.deepEqual([result.video.width, result.video.height], [1920, 1080]);
  assert.match(output.route, /普通放大/);
  assert.equal(Number(await countFrames(output.path)), 63);
});
test('fast AI exports full HD, preserves frames, timestamps, audio and cover', async t => {
  if (!source.video.fastScales.length) return t.skip('low-latency scaler unavailable');
  const options = { resolution: '1080', upscale: 'ai', bitrate: '3' };
  const job = m.plan({ ...source, duration: 60 }, options, caps);
  assert.equal(job.fast.factor, 2);
  assert.equal(job.compareEngines, false);
  for (const addCover of [false, true]) {
    const out = await convert(source, { ...options, coverPath: addCover ? cover : undefined,
      engine: addCover ? 'software' : 'auto' }, `ai-${addCover}.mp4`);
    const result = await m.probe(out.path);
    assert.match(out.route, /AI 快速超分/);
    assert.deepEqual([result.video.width, result.video.height], [1920, 1080]);
    const pts = await timestamps(out.path);
    assert.equal(pts.length, addCover ? 63 : 60);
    assert.ok(pts.every((x, i) => Math.abs(x - i / 30) < 0.0001));
    assert.ok(Math.abs(result.audio.start - (addCover ? 0.1 : 0)) < 0.025);
    const pixels = execFileSync(m.binaries().ffmpeg, ['-v', 'error', '-i', out.path, '-vf', 'crop=4:4:960:540,scale=1:1',
      '-frames:v', '4', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    assert.ok(pixels[9] > 180 && pixels[10] < 50);
    if (addCover) assert.ok(pixels[1] > 180 && pixels[0] < 50);
  }
});
test('fast AI preserves sub-frame delay with audio starting first', async t => {
  if (!source.video.fastScales.length) return t.skip('low-latency scaler unavailable');
  const file = path.join(dir, 'delayed-source.mp4');
  await ff(['-itsoffset', '0.015', '-i', source.path, '-i', source.path, '-map', '0:v', '-map', '1:a', '-c', 'copy', file]);
  const media = await m.probe(file);
  const out = await convert(media, { resolution: '720', upscale: 'ai', engine: 'software' }, 'ai-delayed.mp4');
  const result = await m.probe(out.path);
  assert.ok(media.video.start > 0.01);
  assert.ok(Math.abs(result.video.start - result.audio.start - (media.video.start - media.audio.start)) < 0.001);
});
test('fast AI respects portrait and fractional fps and cancels without a partial file', async t => {
  if (!source.video.fastScales.length) return t.skip('low-latency scaler unavailable');
  const file = path.join(dir, 'ai-source-portrait.mp4');
  await ff(['-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=30000/1001', '-frames:v', '30', '-c:v', 'libx264', '-preset', 'ultrafast', file]);
  const media = await m.probe(file);
  const options = { resolution: '1080', upscale: 'ai', engine: 'software' };
  assert.equal(m.plan(media, options, caps).fast.factor, 1.5);
  const out = await convert(media, options, 'ai-portrait.mp4');
  const result = await m.probe(out.path);
  assert.deepEqual([result.video.width, result.video.height], [1080, 1920]);
  const pts = await timestamps(out.path);
  assert.equal(pts.length, 30);
  assert.ok(pts.every((x, i) => Math.abs(x - i * 1001 / 30000) < 0.0001));
  const controller = new AbortController(), output = path.join(dir, 'ai-cancel.mp4');
  await assert.rejects(m.exportFile({ media, options, capabilities: caps, output, expectedTarget: null,
    signal: controller.signal, onProgress: () => setTimeout(() => controller.abort(), 60) }), /已取消/);
  assert.equal(await m.fingerprint(output), null);
  assert.ok(!(await fs.readdir(dir)).some(name => name.startsWith('.quick-converter-')));
});
test('hardware H.264 and HEVC produce playable videos', async t => {
  for (const codec of ['h264', 'hevc']) {
    if (!caps[codec]) { t.diagnostic(`${codec} hardware unavailable on this machine`); continue; }
    const job = m.plan(source, { codec, bitrate: '2' }, caps);
    assert.equal(job.hardware, true);
    const output = await convert(source, { codec, bitrate: '2' }, `${codec}-hardware.mp4`);
    assert.equal(output.route, 'Mac 硬件加速');
    const probe = await m.probe(output.path);
    assert.equal(probe.video.codec, codec); assert.equal(Number(await countFrames(output.path)), 60);
  }
});
test('hardware scaling retains all frames at the requested resolution', async () => {
  const file = path.join(dir, 'hd.mp4');
  await ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=1', '-c:v', 'libx264', '-preset', 'ultrafast', file]);
  const output = await convert(await m.probe(file), { resolution: '480', bitrate: '2', engine: 'hardware' }, 'scaled.mp4');
  const result = await m.probe(output.path);
  assert.equal(result.video.height, 480); assert.equal(result.video.width, 854);
  assert.equal(Number(await countFrames(output.path)), 30);
  if (caps.h264) assert.equal(output.route, 'Mac 硬件加速');
});
test('long-video automatic mode compares engines, exports, and supports cancellation during sampling', async () => {
  const file = path.join(dir, 'long.mp4');
  await ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=16', '-c:v', 'libx264', '-preset', 'ultrafast', file]);
  const media = await m.probe(file), options = { bitrate: '1' }, events = [];
  const output = path.join(dir, 'auto-long.mp4');
  await m.exportFile({ media, options, capabilities: caps, output, expectedTarget: null, onProgress: p => events.push(p) });
  assert.equal(Number(await countFrames(output)), 480);
  if (caps.h264) {
    assert.ok(events.some(p => p.route === '正在比较转换速度…'));
    assert.ok(events.some(p => p.notice?.includes('测速完成')));
    const controller = new AbortController();
    await assert.rejects(m.exportFile({ media, options, capabilities: caps, output: path.join(dir, 'cancel-sample.mp4'), expectedTarget: null, signal: controller.signal, onProgress: p => { if (p.route === '正在比较转换速度…') controller.abort(); } }), /已取消/);
  }
});
test('cover inserts exactly three green frames, keeps original frames and delays audio', async () => {
  const job = m.plan(source, { coverPath: cover, bitrate: '2' }, caps);
  assert.equal(job.audio.copy, true, 'compatible AAC is copied, not re-encoded');
  const output = await convert(source, { coverPath: cover, bitrate: '2' }, 'cover.mp4');
  assert.equal(Number(await countFrames(output.path)), 63);
  const pts = await timestamps(output.path);
  assert.ok(Math.abs(pts[3] - 0.1) < 0.0001);
  const pixels = execFileSync(m.binaries().ffmpeg, ['-v', 'error', '-i', output.path, '-vf', 'crop=2:2:320:180,scale=1:1', '-frames:v', '4', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  for (let i = 0; i < 3; i++) assert.ok(pixels[i * 3 + 1] > 180 && pixels[i * 3] < 50, `cover frame ${i}`);
  assert.ok(pixels[9] > 180 && pixels[10] < 50, 'fourth frame is original red video');
  const packets = file => ff(['-i', file, '-map', '0:a:0', '-c', 'copy', '-f', 'hash', '-hash', 'sha256', '-']);
  assert.equal(await packets(output.path), await packets(source.path), 'audio packets are unchanged');
  // Decode on the presentation timeline, as players do, so the MP4 edit list delay is kept.
  const pcm = execFileSync(m.binaries().ffmpeg, ['-v', 'error', '-i', output.path, '-t', '0.2', '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '48000', '-f', 's16le', '-']);
  const energy = (start, end) => { let sum = 0; for (let i = start; i < end; i++) sum += pcm.readInt16LE(i * 2) ** 2; return Math.sqrt(sum / (end - start)); };
  assert.ok(energy(0, 4000) < 20, 'silence through most of cover');
  assert.ok(energy(6000, 9000) > 500, 'original audio after cover');
});
test('fractional frame rate cover preserves 30000/1001 timing', async () => {
  const file = path.join(dir, 'fractional.mp4');
  await ff(['-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=30000/1001', '-frames:v', '60', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  const input = await m.probe(file);
  const output = await convert(input, { coverPath: cover, engine: 'software' }, 'fractional-cover.mp4');
  assert.equal(Number(await countFrames(output.path)), 63);
  const pts = await timestamps(output.path);
  assert.ok(Math.abs(pts[3] - 0.1001) < 0.0001);
  assert.ok(Math.abs(pts[62] - (62 * 1001 / 30000)) < 0.0001);
});
test('VFR timestamps and irregular intervals survive transcoding and cover', async () => {
  const file = path.join(dir, 'vfr.mp4');
  await ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-vf', "select='not(eq(mod(n,3),2))'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  const input = await m.probe(file), original = await timestamps(file);
  assert.deepEqual(input.video.fastScales, []);
  if (source.video.fastScales.length) {
    const disguised = { ...input, video: { ...input.video, variableFrameRate: false, fastScales: [2] } };
    await assert.rejects(convert(disguised, { resolution: '480', upscale: 'ai' }, 'hidden-vfr.mp4'), /可变帧率/);
    assert.equal(await m.fingerprint(path.join(dir, 'hidden-vfr.mp4')), null);
  }
  const step = m.createFrameStepper(input);
  const signal = new AbortController().signal;
  assert.equal(await step(0, -1, signal), original[0]);
  assert.equal(await step(original[5] - 0.01, -1, signal), original[4]);
  assert.equal(await step(input.video.duration, 1, signal), original.at(-1));
  let current = original[2];
  for (let i = 3; i <= 8; i++) {
    current = await step(current, 1, signal);
    assert.equal(current, original[i]);
  }
  for (let i = 7; i >= 2; i--) {
    current = await step(current, -1, signal);
    assert.equal(current, original[i]);
  }
  const extracted = path.join(dir, 'exact-frame.png');
  const reference = path.join(dir, 'reference-frame.png');
  await m.captureFrame(input, current, { output: extracted });
  await ff(['-i', file, '-vf', "select='eq(n,2)',scale=320:180,setsar=1", '-frames:v', '1', '-update', '1', reference]);
  assert.deepEqual(await fs.readFile(extracted), await fs.readFile(reference));
  for (const withCover of [false, true]) {
    const output = await convert(input, { bitrate: '1', resolution: '480', upscale: 'lanczos', coverPath: withCover ? cover : undefined }, `vfr-${withCover}.mp4`);
    const pts = await timestamps(output.path);
    const offset = withCover ? 3 : 0;
    assert.equal(pts.length, original.length + offset);
    assert.ok(original.every((x, i) => Math.abs((pts[i + offset] - pts[offset]) - x) < 0.0002));
  }
});
test('MP3, M4A and WAV exports contain audio only', async () => {
  for (const format of ['mp3', 'm4a', 'wav']) {
    const output = await convert(source, { mode: 'audio', audioFormat: format }, `audio.${format}`);
    const p = await m.probe(output.path);
    assert.equal(p.video, null); assert.ok(p.audio); assert.ok(p.duration >= 1.9);
  }
});
test('re-encoding 128 kbps audio uses the source bitrate and sample rate', async () => {
  const file = path.join(dir, 'ac3-source.mp4');
  await ff(['-i', source.path, '-c:v', 'copy', '-c:a', 'ac3', '-b:a', '128k', file]);
  const media = await m.probe(file);
  assert.equal(media.audio.sourceBitrate, 128000);
  const output = await convert(media, { mode: 'audio', audioFormat: 'mp3' }, 'original-128.mp3');
  const audio = (await m.probe(output.path)).audio;
  assert.equal(audio.sourceBitrate, 128000);
  assert.equal(audio.sampleRate, 48000);

  for (const options of [{ mode: 'audio', audioFormat: 'm4a' }, { coverPath: cover, engine: 'software' }]) {
    const { args } = m.plan(media, options, caps);
    assert.equal(args[args.indexOf('-b:a') + 1], '128000');
  }
});
test('MP3 uses a compatible default bitrate when the source exceeds the limit', async () => {
  const file = path.join(dir, 'low-rate.wav');
  await ff(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=8000:duration=2', '-c:a', 'pcm_s16le', file]);
  const media = await m.probe(file);
  assert.equal(media.audio.sourceBitrate, 128000);
  const output = await convert(media, { mode: 'audio', audioFormat: 'mp3' }, 'low-rate.mp3');
  const audio = (await m.probe(output.path)).audio;
  assert.equal(audio.sampleRate, 8000);
  assert.equal(audio.sourceBitrate, 64000);
  const { args } = m.plan({ ...source, audio: { ...source.audio, sourceBitrate: 0 } }, { mode: 'audio' }, caps);
  assert.equal(args[args.indexOf('-b:a') + 1], '192k');
});
test('GIF exports selected segment and respects dimensions', async () => {
  const output = await convert(source, { mode: 'gif', gifStart: 0.5, gifDuration: 1, gifSize: '240' }, 'clip.gif');
  const p = await m.probe(output.path);
  assert.equal(p.video.codec, 'gif'); assert.equal(p.video.height, 240); assert.equal(p.audio, null);
  assert.ok(p.duration >= 0.9 && p.duration <= 1.2);
});
test('existing text subtitle track exports Chinese UTF-8 SRT', async () => {
  const srt = path.join(dir, '字幕.srt');
  await fs.writeFile(srt, '1\n00:00:00,200 --> 00:00:01,500\n你好，世界！\n');
  const file = path.join(dir, 'subtitled.mkv');
  await ff(['-i', source.path, '-i', srt, '-map', '0', '-map', '1', '-c', 'copy', file]);
  const input = await m.probe(file);
  const output = await convert(input, { mode: 'subtitle', subtitleIndex: input.subtitles[0].index }, 'extracted.srt');
  assert.match(await fs.readFile(output.path, 'utf8'), /你好，世界！/);
  assert.throws(() => m.plan(source, { mode: 'subtitle', subtitleIndex: 0 }), /文字字幕轨/);
});
test('rotated portrait video is scaled in display orientation', async () => {
  const file = path.join(dir, 'rotated.mp4');
  await ff(['-display_rotation', '90', '-i', source.path, '-c', 'copy', file]);
  const input = await m.probe(file);
  assert.equal(input.video.width, 360); assert.equal(input.video.height, 640);
  const output = await convert(input, { bitrate: '2', coverPath: cover }, 'portrait.mp4');
  const p = await m.probe(output.path);
  assert.equal(p.video.width, 360); assert.equal(p.video.height, 640);
  assert.equal(Number(await countFrames(output.path)), 63);
});
test('invalid requests, missing audio and HDR transcoding are rejected', () => {
  assert.throws(() => m.plan(source, { format: 'bad' }), /不受支持/);
  assert.throws(() => m.plan(source, { bitrate: '-1' }), /视频码率/);
  assert.throws(() => m.plan({ ...source, audio: null }, { mode: 'audio' }), /没有音轨/);
  assert.throws(() => m.plan({ ...source, video: { ...source.video, hdr: true } }, { bitrate: '2' }), /HDR/);
});
test('source cannot be overwritten; cancellation and failure leave no partial files', async () => {
  await assert.rejects(m.exportFile({ media: source, options: {}, capabilities: caps, output: source.path, expectedTarget: await m.fingerprint(source.path) }), /不能覆盖原文件/);
  const controller = new AbortController();
  const output = path.join(dir, 'cancel.mp4');
  await assert.rejects(m.exportFile({ media: source, options: { codec: 'hevc', engine: 'software', bitrate: '2' }, capabilities: caps, output, expectedTarget: null, signal: controller.signal, onProgress: () => setTimeout(() => controller.abort(), 30) }), /已取消/);
  await assert.rejects(fs.stat(output), { code: 'ENOENT' });
  const protectedFile = path.join(dir, 'existing.mp4');
  await fs.writeFile(protectedFile, 'do not replace');
  await assert.rejects(m.exportFile({ media: source, options: {}, capabilities: caps, output: protectedFile, expectedTarget: null }), /目标文件/);
  assert.equal(await fs.readFile(protectedFile, 'utf8'), 'do not replace');
  assert.equal((await fs.readdir(dir)).filter(n => n.startsWith('.quick-converter-')).length, 0);
});

test('video bitrate presets follow output size and never exceed the source', () => {
  const video = { index: 0, codec: 'h264', width: 3840, height: 2160, codedWidth: 3840, codedHeight: 2160, fps: 30, rate: '30/1',
    sourceBitrate: 45e6, hdr: false, sar: 1, rotation: 0, pixelFormat: 'yuv420p', duration: 10, start: 0 };
  const media = { path: '/tmp/source.mov', duration: 10, start: 0, video, audio: null, subtitles: [] };
  const fullHd = m.plan(media, { resolution: '1080', bitrate: 'recommended' }, {});
  assert.equal(fullHd.video.presets.recommended, 6.2e6);
  assert.ok(fullHd.args.includes('6200000'));
  assert.ok(m.plan(media, { resolution: '1080', codec: 'hevc', bitrate: 'recommended' }, {}).video.presets.recommended < 6.2e6);
  // Keeping the source density when scaling 4K to 1080p uses a quarter of the source bitrate.
  assert.equal(m.plan(media, { resolution: '1080' }, {}).video.bitrate, 11.3e6);
  const low = m.plan({ ...media, video: { ...video, width: 1920, height: 1080, codedWidth: 1920, codedHeight: 1080, sourceBitrate: 668e3 } }, { bitrate: 'high' }, {});
  assert.equal(low.video.bitrate, 0.7e6);
  assert.equal(low.video.presets.limitedBySource, true);
  assert.ok(m.plan(media, { bitrate: '3' }, {}).args.includes('3000000'));
});
test('estimated size follows target bitrates and duration', async () => {
  const near = (estimate, actual, tolerance) => assert.ok(Math.abs(estimate - actual) / actual < tolerance, `estimate ${estimate} vs actual ${actual}`);
  const copy = m.plan(source, { format: 'mov' }, caps);
  near(copy.estimatedSize, (await fs.stat(path.join(dir, 'copy.mov'))).size, 0.15);
  for (const [audioFormat, tolerance] of [['m4a', 0.15], ['wav', 0.02]]) {
    const job = m.plan(source, { mode: 'audio', audioFormat }, caps);
    near(job.estimatedSize, (await fs.stat(path.join(dir, `audio.${audioFormat}`))).size, tolerance);
  }
  const encoded = m.plan(source, { bitrate: '2', engine: 'software' }, caps);
  assert.equal(encoded.estimatedSize, Math.round((2e6 + encoded.audio.bitrate) * source.duration / 8 * 1.01));
  assert.equal(m.plan(source, { mode: 'gif' }, caps).estimatedSize, undefined);
});
