const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const m = require('../src/core/media.cjs');
(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-converter-bench-'));
  try {
    const source = path.join(temp, 'source.mp4');
    await m.run(m.binaries().ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=12', '-c:v', 'h264_videotoolbox', '-allow_sw', '0', '-b:v', '8M', '-an', source]);
    const media = await m.probe(source), capabilities = await m.detectHardware();
    const results = [];
    for (const [name, options] of [['直接封装', { format: 'mov' }], ['Mac 硬件加速', { resolution: '720', bitrate: '5' }], ['软件编码 veryfast', { resolution: '720', bitrate: '5', engine: 'software' }]]) {
      const output = path.join(temp, `${name}.${options.format || 'mp4'}`);
      const start = performance.now();
      const result = await m.exportFile({ media, options, capabilities, output, expectedTarget: null });
      const seconds = (performance.now() - start) / 1000;
      results.push({ name, seconds: +seconds.toFixed(3), playbackMultiple: +(12 / seconds).toFixed(1), size: result.size, route: result.route });
    }
    const report = { date: new Date().toISOString(), arch: process.arch, fixture: 'Synthetic testsrc2, 12 s, 1920×1080, 30 fps, H.264 ~8 Mbps, no audio. Transcode target: 1280×720, H.264 5 Mbps. One warm-machine run; not a general performance guarantee or quality comparison.', results };
    await fs.mkdir(path.join(__dirname, '../output'), { recursive: true });
    await fs.writeFile(path.join(__dirname, '../output/benchmark.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
