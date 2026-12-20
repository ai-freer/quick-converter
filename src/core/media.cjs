const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const binaries = () => {
  const base = process.env.QUICK_CONVERTER_ENGINE || (__dirname.includes('app.asar')
    ? path.join(process.resourcesPath, 'engine') : path.join(__dirname, '../../vendor/darwin-arm64'));
  return { ffmpeg: path.join(base, 'ffmpeg'), ffprobe: path.join(base, 'ffprobe'), fast: path.join(base, 'fast-upscale') };
};

function run(file, args, { signal, onProgress, timeout = 0, binary = false, stdin, output, timestamps } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('已取消'));
    const child = spawn(file, args, { stdio: [stdin ? 'pipe' : 'ignore', 'pipe', 'pipe', ...(timestamps ? ['pipe'] : [])], windowsHide: true });
    if (stdin) {
      // The downstream process may close first on cancellation or encoder failure.
      child.stdin.on('error', error => { if (error.code !== 'EPIPE') stop(); });
      stdin.pipe(child.stdin);
    }
    if (timestamps) timestamps(child.stdio[3]);
    const chunks = [];
    let stdout = '', stderr = '', pending = '', forced, timer;
    const stop = () => {
      child.kill('SIGTERM');
      forced = setTimeout(() => child.kill('SIGKILL'), 2000);
      forced.unref();
    };
    signal?.addEventListener('abort', stop, { once: true });
    if (timeout) timer = setTimeout(stop, timeout);
    if (output) output(child.stdout);
    else child.stdout.on('data', chunk => {
      if (binary) { chunks.push(chunk); return; }
      const text = chunk.toString();
      stdout = (stdout + text).slice(-8_000_000);
      if (!onProgress) return;
      pending += text;
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) {
        const [key, value] = line.trim().split('=');
        if (key === 'out_time_us') onProgress?.({ seconds: Math.max(0, Number(value) / 1e6) });
        if (key === 'speed' && value !== 'N/A') onProgress?.({ speed: value });
      }
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-12000); });
    const cleanup = () => { clearTimeout(timer); clearTimeout(forced); signal?.removeEventListener('abort', stop); };
    child.on('error', error => { cleanup(); reject(error); });
    child.on('close', code => {
      cleanup();
      if (signal?.aborted) return reject(new Error('已取消'));
      if (code !== 0) return reject(new Error(stderr.trim() || `转换进程退出（${code}）`));
      resolve(binary ? Buffer.concat(chunks) : stdout);
    });
  });
}

// Keep raw frames in bounded pipes. Only the encoder emits progress or writes a file.
async function runExport(job, temporary, signal, onProgress) {
  const { ffmpeg, fast: helper } = binaries();
  const args = [...job.args, temporary];
  if (!job.fast) return run(ffmpeg, args, { signal, onProgress });
  if (signal?.aborted) throw new Error('已取消');
  const { width, height, factor, fps, timeBase, decode } = job.fast;
  const controller = new AbortController();
  const shared = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  let input, scaled, failure;
  function fail(error) {
    failure ??= error;
    controller.abort();
  }
  // Rawvideo carries no PTS. Check the decoded timeline too, since container
  // averages alone cannot reliably distinguish CFR from variable frame rate.
  let first, count = 0;
  function timestamps(stream) {
    const lines = require('node:readline').createInterface({ input: stream });
    lines.on('line', line => {
      const pts = Number(line) / 90000;
      first ??= pts;
      if (!Number.isFinite(pts) || Math.abs(pts - first - count++ / fps) > Math.max(0.0011, timeBase + 0.00002)) {
        fail(new Error('检测到可变帧率，请改用普通放大以保留音画同步'));
      }
    });
  }
  const decoder = run(ffmpeg, decode, { signal: shared, timestamps, output: stream => { input = stream; } });
  const scaler = run(helper, ['run', String(width), String(height), String(factor)], {
    signal: shared, stdin: input, output: stream => { scaled = stream; },
  }).catch(error => { throw new Error(`AI 快速超分失败，请改用普通放大。\n${error.message}`); });
  const encoder = run(ffmpeg, args, { signal: shared, stdin: scaled, onProgress });
  await Promise.all([decoder, scaler, encoder].map(task => task.catch(fail)));
  if (signal?.aborted) throw new Error('已取消');
  if (failure) throw failure;
  if (!count) throw new Error('未读取到可放大的视频帧');
}

const ratio = value => {
  const [a, b = 1] = String(value || '0').split(/[/:]/).map(Number);
  return b && Number.isFinite(a / b) ? a / b : 0;
};
const TEXT_SUBTITLES = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text', 'microdvd', 'subviewer']);

function readStreamBitrate(stream) {
  const bitrate = Number(stream.bit_rate);
  if (Number.isFinite(bitrate) && bitrate > 0) return bitrate;

  // Some Matroska files store the average bitrate in a track statistics tag.
  for (const [key, value] of Object.entries(stream.tags ?? {})) {
    if (!/^bps(?:-[a-z]{3})?$/i.test(key)) continue;
    const taggedBitrate = Number(value);
    if (Number.isFinite(taggedBitrate) && taggedBitrate > 0) return taggedBitrate;
  }
  return 0;
}

function isStillImage(format, stream) {
  const name = format.format_name;
  if (stream.disposition?.still_image || name.endsWith('_pipe') ||
      ['image2', 'image2pipe', 'ico', 'jpeg_mpf', 'alias_pix', 'brender_pix'].includes(name)) return true;
  if (name === 'gif') return Number(stream.nb_frames) === 1;
  // HEIF and AVIF share the MOV demuxer with timed video.
  const brand = format.tags?.major_brand;
  return ['heic', 'heix', 'mif1', 'avif'].includes(brand) && Number(stream.nb_frames ?? 1) <= 1;
}

async function probe(file, { requireMedia = false } = {}) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('请选择本机文件');
  const stat = await fs.stat(file);
  if (!stat.isFile()) throw new Error('请选择一个文件，而不是文件夹');
  const raw = JSON.parse(await run(binaries().ffprobe, [
    '-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_format', '-show_streams', '-of', 'json', file,
  ], { timeout: 30000 }));
  const v = raw.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = raw.streams.find(s => s.codec_type === 'audio');
  if (requireMedia && !a) {
    if (!v) throw new Error('这个文件不包含可处理的视频或音频');
    if (isStillImage(raw.format, v)) throw new Error('不能将静态图片作为源文件，请选择视频或音频');
  }
  const angle = Number(v?.side_data_list?.find(s => s.rotation !== undefined)?.rotation || v?.tags?.rotate || 0);
  const rotated = Math.abs(angle % 180) === 90;
  const sar = ratio(v?.sample_aspect_ratio) || 1;
  const displayWidth = Math.round((v?.width || 0) * sar);
  const duration = Number(raw.format.duration) || Number(v?.duration) || Number(a?.duration) || 0;
  const media = {
    path: file, name: path.basename(file), size: stat.size, duration, start: Number(raw.format.start_time) || 0,
    video: v ? {
      index: v.index, codec: v.codec_name, width: rotated ? v.height : displayWidth,
      height: rotated ? displayWidth : v.height, codedWidth: v.width, codedHeight: v.height,
      fps: ratio(v.avg_frame_rate) || ratio(v.r_frame_rate),
      rate: ratio(v.avg_frame_rate) ? v.avg_frame_rate : v.r_frame_rate,
      variableFrameRate: Math.abs(ratio(v.avg_frame_rate) - ratio(v.r_frame_rate)) > 0.01,
      timeBase: v.time_base, frames: Number(v.nb_frames) || null,
      sourceBitrate: readStreamBitrate(v), start: Number(v.start_time) || 0, duration: Number(v.duration) || duration,
      hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer),
      rotation: angle, sar, pixelFormat: v.pix_fmt, fastScales: [],
      colorSpace: v.color_space, primaries: v.color_primaries, transfer: v.color_transfer,
    } : null,
    audio: a ? {
      index: a.index, codec: a.codec_name, sampleRate: Number(a.sample_rate),
      sourceBitrate: readStreamBitrate(a), channels: a.channels, start: Number(a.start_time) || 0,
    } : null,
    audioCount: raw.streams.filter(s => s.codec_type === 'audio').length,
    subtitles: raw.streams.filter(s => s.codec_type === 'subtitle').map(s => ({
      index: s.index, codec: s.codec_name, language: s.tags?.language || 'und',
      title: s.tags?.title || '', supported: TEXT_SUBTITLES.has(s.codec_name),
    })),
  };
  const video = media.video;
  if (video && canUseFast(video)) {
    try {
      const scales = JSON.parse(await run(binaries().fast, ['probe', String(video.width), String(video.height)], { timeout: 3000 }));
      video.fastScales = scales.filter(f => [1.5, 2, 4].includes(f)).sort((a, b) => a - b);
    } catch { /* Optional on older Macs and FFmpeg-only builds. */ }
  }
  return media;
}

function canUseFast(v) {
  return process.platform === 'darwin' && !v.hdr && !v.variableFrameRate && v.fps > 0 && v.sar === 1 &&
    v.rotation % 90 === 0 && !(v.width % 2 || v.height % 2) &&
    Math.min(v.width, v.height) < 1080 && Math.max(v.width, v.height) <= 1280;
}

async function detectHardware() {
  const caps = { h264: false, hevc: false, scaleVT: false };
  if (process.platform !== 'darwin') return caps;
  for (const codec of ['h264', 'hevc']) {
    try {
      await run(binaries().ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
        'color=size=320x180:rate=30', '-frames:v', '1', '-an', '-c:v', `${codec}_videotoolbox`,
        '-allow_sw', '0', '-b:v', '1M', '-f', 'null', '-'], { timeout: 10000 });
      caps[codec] = true;
    } catch { /* Hardware availability is optional and may differ by codec. */ }
  }
  try { caps.scaleVT = /\bscale_vt\b/.test(await run(binaries().ffmpeg, ['-hide_banner', '-filters'], { timeout: 5000 })); } catch {}
  return caps;
}

function dimensions(video, resolution, allowUpscale = false) {
  const short = Math.min(video.width, video.height), long = Math.max(video.width, video.height);
  const target = resolution === 'source' ? short : Number(resolution);
  const limit = allowUpscale && target <= 1080 ? Math.max(1, 1920 / long) : 1;
  const factor = Math.min(limit, target / short);
  return { width: Math.max(2, Math.round(video.width * factor / 2) * 2), height: Math.max(2, Math.round(video.height * factor / 2) * 2) };
}
function choice(value, allowed, label) {
  if (!allowed.includes(value)) throw new Error(`${label}不受支持`);
  return value;
}
function number(value, min, max, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${label}应在 ${min}–${max} 之间`);
  return n;
}
// Relative bits per pixel for the same visual quality; unknown codecs are not used as a ceiling.
const CODEC_EFFICIENCY = { h264: 1, hevc: 0.6, vp9: 0.6, av1: 0.5 };
// Presets follow the output size, frame rate and codec, and never exceed what the
// source can carry at that size: extra bits above the source do not add detail.
function bitratePresets(video, size, codec) {
  const pixels = size.width * size.height;
  const target = CODEC_EFFICIENCY[codec] ?? 1;
  const base = pixels * Math.min(video.fps || 30, 60) * 0.1 * target;
  const sourceEfficiency = CODEC_EFFICIENCY[video.codec];
  const ceiling = video.sourceBitrate > 0 && sourceEfficiency
    ? video.sourceBitrate * pixels / (video.width * video.height) * target / sourceEfficiency : Infinity;
  const round = bits => Math.max(250e3, Math.round(bits / 1e5) * 1e5);
  const recommended = round(Math.min(base, ceiling));
  return {
    source: Number.isFinite(ceiling) ? round(ceiling) : round(base),
    low: round(recommended * 0.6), recommended,
    high: Math.max(recommended, round(Math.min(base * 1.6, ceiling))),
    limitedBySource: base > ceiling,
  };
}
function videoBitrate(value, presets) {
  if (value === 'source') return presets.source;
  if (['low', 'recommended', 'high'].includes(value)) return presets[value];
  return number(value, 0.25, 200, '视频码率') * 1e6;
}
const argValue = (args, flag) => { const i = args.lastIndexOf(flag); return i < 0 ? undefined : args[i + 1]; };
const bitsValue = value => value === undefined ? 0 : String(value).endsWith('k') ? Number.parseFloat(value) * 1000 : Number(value);
function audioTarget(args, audio, copy) {
  if (!audio) return null;
  if (copy) return { codec: audio.codec, bitrate: audio.sourceBitrate, sampleRate: audio.sampleRate, copy: true };
  const codec = { libmp3lame: 'mp3' }[argValue(args, '-c:a')] ?? argValue(args, '-c:a');
  const sampleRate = Number(argValue(args, '-ar')) || audio.sampleRate;
  const channels = Number(argValue(args, '-ac')) || audio.channels || 2;
  const bitrate = codec === 'pcm_s16le' ? sampleRate * channels * 16 : bitsValue(argValue(args, '-b:a'));
  return { codec, bitrate, sampleRate, copy: false };
}
// Target bitrates times duration, plus about 1% for the container. Re-encoded
// video often lands below the target when the picture is simple.
function estimateSize(duration, ...bitrates) {
  if (!(duration > 0) || bitrates.some(bits => !(bits > 0))) return null;
  return Math.round(bitrates.reduce((sum, bits) => sum + bits, 0) * duration / 8 * 1.01);
}

const MP3_RATES = [
  { sampleRates: [32000, 44100, 48000], kbps: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] },
  { sampleRates: [16000, 22050, 24000], kbps: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] },
  { sampleRates: [8000, 11025, 12000], kbps: [8, 16, 24, 32, 40, 48, 56, 64] },
];
const AAC_SAMPLE_RATES = [7350, 8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000];
const DEFAULT_SAMPLE_RATE = 44100;
const DEFAULT_AUDIO_BITRATE = 192000;

function audioEncoderArgs(audio, options, codec) {
  const sampleRate = options.sampleRate === 'source'
    ? audio.sampleRate || DEFAULT_SAMPLE_RATE
    : Number(choice(String(options.sampleRate), ['44100', '48000'], '采样率'));

  if (codec === 'pcm_s16le') return ['-c:a', codec, '-ar', String(sampleRate)];
  const useSourceBitrate = options.audioBitrate === 'source';
  const requested = useSourceBitrate ? audio.sourceBitrate : number(options.audioBitrate, 64, 320, '音频码率') * 1000;
  if (codec === 'aac') {
    const rate = AAC_SAMPLE_RATES.includes(sampleRate) ? sampleRate : DEFAULT_SAMPLE_RATE;
    const maxBitrate = 6 * rate * (audio.channels || 1);
    const bitrate = requested > 0 && requested <= maxBitrate ? requested : Math.min(DEFAULT_AUDIO_BITRATE, maxBitrate);
    return ['-c:a', codec, '-ar', String(rate), '-b:a', String(Math.round(bitrate))];
  }

  let rate = sampleRate;
  let profile = MP3_RATES.find(entry => entry.sampleRates.includes(rate));
  if (!profile || (!useSourceBitrate && requested > profile.kbps.at(-1) * 1000)) {
    rate = DEFAULT_SAMPLE_RATE;
    profile = MP3_RATES[0];
  }
  const minKbps = profile.kbps[0];
  const maxKbps = profile.kbps.at(-1);
  const requestedKbps = Math.round(requested / 1000);
  const kbps = requestedKbps >= minKbps && requestedKbps <= maxKbps
    ? requestedKbps : Math.min(DEFAULT_AUDIO_BITRATE / 1000, maxKbps);
  const args = ['-c:a', codec, '-ar', String(rate), '-b:a', `${kbps}k`, '-ac', '2'];
  if (!profile.kbps.includes(kbps)) args.push('-abr', '1');
  return args;
}

// FFmpeg rounds seek arguments to microseconds. Seek a microsecond early
// so an exact frame timestamp is not rounded past the intended frame.
const coverSeekTime = seconds => Math.max(0, Number((seconds - 0.000001).toFixed(6)));

async function captureFrame(media, seconds, { signal, output, thumbnail = false } = {}) {
  const video = media?.video;
  if (!video) throw new Error('请先导入视频');
  const timestamp = number(seconds, 0, Math.max(video.duration, video.start - media.start + video.duration), '封面时间');
  const seekTime = coverSeekTime(timestamp);
  const maxEdge = thumbnail ? 192 : 960;
  const factor = output ? 1 : Math.min(1, maxEdge / Math.max(video.width, video.height));
  const width = Math.max(1, Math.round(video.width * factor));
  const height = Math.max(1, Math.round(video.height * factor));
  const frame = await run(binaries().ffmpeg, [
    '-v', 'error', '-nostdin', '-ss', seekTime.toFixed(6), '-protocol_whitelist', 'file,pipe',
    ...(thumbnail ? ['-threads', '2', '-filter_threads', '1'] : []),
    '-i', media.path,
    '-map', `0:${video.index}`, '-an', '-frames:v', '1', '-vf', `scale=${width}:${height},setsar=1`,
    ...(output ? ['-c:v', 'png', '-f', 'image2', '-update', '1', output] : ['-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', 'pipe:1']),
  ], { binary: !output, timeout: 15000, signal });
  if (output ? !await fs.stat(output).catch(() => null) : !frame.length) throw new Error('这一位置没有视频画面，请往前移动一点');
  return frame;
}

function createFrameStepper(media) {
  const { video, start } = media;
  const end = Math.max(video.duration, video.start - start + video.duration);
  let cached;

  function neighbor(window, target, direction) {
    const { times, fromStart, toEnd, lastSafeTime } = window;
    if (!times.length || (target < times[0] && !fromStart)) return null;
    let index = times.findIndex(time => time >= target);
    if (index < 0) {
      if (!toEnd) return null;
      index = times.length - 1;
    }
    const next = times[index + direction];
    if (next !== undefined) return Math.max(times[index], next) <= lastSafeTime ? next : null;
    if (direction < 0 ? fromStart : toEnd) return times[index];
    return null;
  }

  return async (seconds, direction, signal) => {
    const target = coverSeekTime(number(seconds, 0, end, '封面时间'));
    choice(direction, [-1, 1], '移动方向');
    if (cached) {
      const next = neighbor(cached, target, direction);
      if (next !== null) return next;
    }

    // Read a short window of decoded frames in presentation order. Seek
    // backward beyond the current frame so the decoder can find the intra frame.
    for (const span of [1, 4, 16, 64]) {
      const fromStart = target <= span;
      const toEnd = target + span >= end;
      const begin = fromStart ? '' : (start + target - span).toFixed(6);
      const limit = toEnd ? '' : (start + target + span).toFixed(6);
      const raw = await run(binaries().ffprobe, [
        '-v', 'error', '-protocol_whitelist', 'file,pipe', '-select_streams', String(video.index),
        '-read_intervals', `${begin}%${limit}`, '-show_frames',
        '-show_entries', 'frame=best_effort_timestamp_time:frame_side_data=',
        '-of', 'default=noprint_wrappers=1:nokey=1', media.path,
      ], { signal, timeout: 15000 });
      const times = [...new Set(raw.split(/\r?\n/).filter(line => /^-?\d+\.\d+$/.test(line))
        .map(line => Number((Number(line) - start).toFixed(6))).filter(time => time >= 0 && time <= end))]
        .sort((a, b) => a - b);
      // The read limit is applied to packets, which can arrive out of display
      // order. Cache neighbors away from that edge, or through the actual EOF.
      cached = { times, fromStart, toEnd, lastSafeTime: toEnd ? Infinity : target + span - 0.25 };
      const next = neighbor(cached, target, direction);
      if (next !== null) return next;
      if (fromStart && toEnd) break;
    }
    throw new Error('无法读取相邻视频帧');
  };
}

async function captureFilmstrip(media, signal) {
  const { duration, fps } = media.video;
  const lastPosition = Math.max(0, duration - 1 / (fps || 30));
  const count = Math.max(1, Math.min(12, Math.ceil(duration * (fps || 30))));
  const frames = [];
  for (let i = 0; i < count; i++) {
    const seconds = Math.floor(lastPosition * (i + 0.5) / count * 1000) / 1000;
    let url = null;
    try {
      const jpeg = await captureFrame(media, seconds, { signal, thumbnail: true });
      url = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    } catch (error) {
      if (signal.aborted) throw error;
    }
    frames.push({ seconds, url });
  }
  return frames;
}
const videoCompatible = (codec, format) => ({
  mp4: ['h264', 'hevc', 'mpeg4', 'av1'],
  mov: ['h264', 'hevc', 'mpeg4', 'prores', 'mjpeg'],
  mkv: ['h264', 'hevc', 'mpeg4', 'av1', 'vp8', 'vp9', 'prores', 'ffv1', 'mpeg2video', 'mjpeg'],
}[format]?.includes(codec));
const audioCompatible = (codec, format) => format === 'mkv' || ['aac', 'mp3', 'alac'].includes(codec) || (format === 'mov' && codec?.startsWith('pcm_'));

function plan(media, options, capabilities = {}) {
  const o = { mode: 'video', format: 'mp4', resolution: 'source', codec: 'source', bitrate: 'source',
    audioBitrate: 'source', sampleRate: 'source', audioFormat: 'mp3', gifSize: '480', gifStart: 0,
    gifDuration: Math.min(10, media.duration), engine: 'auto', ...options };
  choice(o.mode, ['video', 'audio', 'gif', 'subtitle'], '导出类型');
  const prefix = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-n', '-progress', 'pipe:1', '-nostats'];
  const input = ['-protocol_whitelist', 'file,pipe', '-i', media.path];
  if (o.mode === 'subtitle') {
    const sub = media.subtitles.find(s => s.index === Number(o.subtitleIndex));
    if (!sub?.supported) throw new Error('请选择已有的文字字幕轨；图片字幕暂不支持');
    return { args: [...prefix, ...input, '-map', `0:${sub.index}`, '-c:s', 'srt'], extension: 'srt',
      duration: media.duration, route: '提取字幕轨', hardware: false };
  }
  if (o.mode === 'audio') {
    if (!media.audio) throw new Error('这个文件没有音轨');
    choice(o.audioFormat, ['mp3', 'm4a', 'wav'], '音频格式');
    const args = [...prefix, ...input, '-map', `0:${media.audio.index}`, '-vn'];
    const canCopy = o.audioBitrate === 'source' && o.sampleRate === 'source' &&
      ((o.audioFormat === 'mp3' && media.audio.codec === 'mp3') || (o.audioFormat === 'm4a' && ['aac', 'alac'].includes(media.audio.codec)));
    if (canCopy) args.push('-c:a', 'copy');
    else args.push(...audioEncoderArgs(media.audio, o, { mp3: 'libmp3lame', m4a: 'aac', wav: 'pcm_s16le' }[o.audioFormat]));
    const audio = audioTarget(args, media.audio, canCopy);
    return { args, extension: o.audioFormat, duration: media.duration, route: canCopy ? '直接提取音频 · 无损' : '音频转换', hardware: false,
      audio, estimatedSize: estimateSize(media.duration, audio.bitrate) };
  }
  if (!media.video) throw new Error('这个文件没有视频画面');
  if (o.mode === 'gif') {
    if (media.video.hdr) throw new Error('第一版暂不支持 HDR 转 GIF，请先使用 SDR 视频');
    const start = number(o.gifStart, 0, Math.max(0, media.duration - 0.01), '开始时间');
    const duration = number(o.gifDuration, 0.1, Math.max(0.1, media.duration - start), '片段长度');
    const size = choice(String(o.gifSize), ['240', '360', '480', '720'], 'GIF 尺寸');
    const d = dimensions(media.video, size);
    return { args: [...prefix, '-ss', String(start), ...input, '-t', String(duration), '-filter_complex',
      `[0:${media.video.index}]scale=${d.width}:${d.height}:flags=bilinear,setsar=1,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3[v]`,
      '-map', '[v]', '-an', '-loop', '0', '-fps_mode', 'passthrough'],
    extension: 'gif', duration, route: 'GIF 转换 · 保留帧序列', hardware: false, dimensions: d };
  }
  choice(o.format, ['mp4', 'mov', 'mkv'], '视频格式');
  choice(o.codec, ['source', 'h264', 'hevc'], '编码');
  choice(o.resolution, ['source', '480', '720', '1080', '1440', '2160'], '分辨率');
  choice(o.engine, ['auto', 'hardware', 'software'], '转换引擎');
  // Clients without the new control still use the resolution as a ceiling.
  const v = media.video, a = media.audio, d = dimensions(v, o.resolution, o.upscale !== undefined);
  const enlarge = Number(o.resolution) > Math.min(v.width, v.height) && (d.width > v.width || d.height > v.height);
  const upscale = enlarge ? choice(o.upscale, ['lanczos', 'ai'], '放大方式') : null;
  let fast;
  if (upscale === 'ai') {
    if (!canUseFast(v) || !v.fastScales?.length) throw new Error('当前视频或设备不支持 AI 快速超分，请选择普通放大');
    const factor = v.fastScales.find(f => v.width * f >= d.width && v.height * f >= d.height) ?? v.fastScales.at(-1);
    fast = { width: v.width, height: v.height, factor, fps: v.fps, timeBase: ratio(v.timeBase),
      decode: ['-nostdin', '-v', 'error', '-xerror', ...input, '-map', `0:${v.index}`, '-an',
        '-vf', `scale=${v.width}:${v.height}:out_range=tv,format=nv12`, '-fps_mode', 'passthrough',
        '-enc_time_base', '1:90000', '-stats_mux_pre', 'pipe:3', '-stats_mux_pre_fmt', '{pts}', '-f', 'rawvideo', 'pipe:1'] };
  }
  const copyVideo = !o.coverPath && o.resolution === 'source' && o.bitrate === 'source' &&
    (o.codec === 'source' || o.codec === v.codec) && videoCompatible(v.codec, o.format);
  // With a cover, copied audio is shifted by the cover length through -itsoffset.
  // Audio that starts before the video still needs the trim filter, so it is re-encoded.
  const coverAudioOffset = o.coverPath && a ? 3 / v.fps + media.start - v.start : 0;
  const copyAudio = a && o.audioBitrate === 'source' && o.sampleRate === 'source' && audioCompatible(a.codec, o.format) &&
    (!o.coverPath || (a.start >= v.start && coverAudioOffset >= 0));
  if (!copyVideo && v.hdr) throw new Error('第一版暂不支持 HDR 重编码。保持原格式参数可无损导出，或改用 SDR 视频');
  const codec = o.codec === 'source' ? (['h264', 'hevc'].includes(v.codec) ? v.codec : 'h264') : o.codec;
  const presets = bitratePresets(v, d, codec);
  const bits = copyVideo ? v.sourceBitrate : videoBitrate(o.bitrate, presets);
  // The tested VideoToolbox build can lose the final VFR frame after concat.
  // Keep this case on the software path instead of silently dropping a frame.
  const hardware = !copyVideo && o.engine !== 'software' && !!capabilities[codec] && !(o.coverPath && v.variableFrameRate);
  const hardwareFrames = hardware && !enlarge && capabilities.scaleVT && !o.coverPath && !v.rotation && v.sar === 1 &&
    ['h264', 'hevc'].includes(v.codec) && ['yuv420p', 'nv12'].includes(v.pixelFormat);
  const args = [...prefix];
  if (hardwareFrames) args.push('-hwaccel', 'videotoolbox', '-hwaccel_output_format', 'videotoolbox_vld');
  args.push(...input);
  const coverDuration = o.coverPath ? 3 / v.fps : 0;
  if (o.coverPath && (!Number.isFinite(coverDuration) || v.fps <= 0)) throw new Error('无法确定源视频帧率，不能插入 3 帧封面');
  const filters = [];
  let videoInput = `0:${v.index}`;
  if (fast) {
    // Input 0 supplies the original audio. Input 1 is already oriented by the decoder.
    videoInput = '1:v';
    args.push('-f', 'rawvideo', '-pixel_format', 'nv12',
      '-video_size', `${v.width * fast.factor}x${v.height * fast.factor}`, '-framerate', v.rate,
      '-protocol_whitelist', 'pipe', '-i', 'pipe:0');
  }
  const resize = `scale=${d.width}:${d.height}:flags=${enlarge ? 'lanczos' : 'bilinear'},setsar=1`;
  if (o.coverPath) {
    args.push('-loop', '1', '-framerate', v.rate, '-protocol_whitelist', 'file,pipe', '-i', o.coverPath);
    filters.push(`[${fast ? 2 : 1}:v]trim=end_frame=3,setpts=PTS-STARTPTS,scale=${d.width}:${d.height}:force_original_aspect_ratio=decrease,pad=${d.width}:${d.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[c]`);
    filters.push(`[${videoInput}]setpts=PTS-STARTPTS,${resize},format=yuv420p[main]`);
    filters.push('[c][main]concat=n=2:v=1:a=0[v]');
    if (a && copyAudio) args.push('-itsoffset', coverAudioOffset.toFixed(6), '-protocol_whitelist', 'file,pipe', '-i', media.path);
    else if (a) {
      const offset = a.start - v.start;
      const trim = offset < 0 ? `atrim=start=${-offset},` : '';
      const delaySeconds = coverDuration + Math.max(0, offset);
      const delay = a.sampleRate ? `${Math.round(delaySeconds * a.sampleRate)}S` : `${delaySeconds * 1000}`;
      filters.push(`[0:${a.index}]${trim}asetpts=PTS-STARTPTS,adelay=${delay}:all=1[a]`);
    }
    args.push('-filter_complex', filters.join(';'), '-map', '[v]');
    if (a) args.push('-map', copyAudio ? `${fast ? 3 : 2}:${a.index}` : '[a]');
  } else {
    args.push('-map', videoInput);
    if (a) args.push('-map', `0:${a.index}`);
    if (!copyVideo && (d.width !== v.codedWidth || d.height !== v.codedHeight || v.sar !== 1 || v.rotation)) {
      // Raw input has a one-frame time base. Restore sub-frame A/V offsets after rescaling PTS.
      const offset = fast ? Math.round((v.start - media.start) * 90000) : 0;
      const timing = offset ? `settb=1/90000,setpts=PTS+(${offset}),` : '';
      args.push('-vf', hardwareFrames ? `scale_vt=w=${d.width}:h=${d.height},setsar=1` : timing + resize);
    }
  }
  if (copyVideo) args.push('-c:v', 'copy');
  else {
    args.push('-c:v', hardware ? `${codec}_videotoolbox` : codec === 'hevc' ? 'libx265' : 'libx264');
    if (!hardwareFrames) args.push('-pix_fmt', 'yuv420p');
    if (fast) {
      args.push('-color_range', 'tv');
      for (const [key, value] of [['-colorspace', v.colorSpace], ['-color_primaries', v.primaries], ['-color_trc', v.transfer]]) {
        if (value && value !== 'unknown' && value !== 'gbr') args.push(key, value);
      }
    }
    if (hardware) args.push('-allow_sw', '0', '-prio_speed', '1');
    else args.push('-preset', 'veryfast');
    args.push('-b:v', String(Math.round(bits)));
    // Preserve frame count and VFR timestamps; do not force an output frame rate.
    args.push('-fps_mode', 'passthrough', '-enc_time_base', '1:90000');
    if (codec === 'hevc' && o.format !== 'mkv') args.push('-tag:v', 'hvc1');
  }
  if (a) {
    if (copyAudio) args.push('-c:a', 'copy');
    else args.push(...audioEncoderArgs(a, o, 'aac'));
  }
  if (o.format !== 'mkv') args.push('-movflags', '+faststart');
  if (!copyVideo) args.push('-metadata:s:v:0', 'rotate=0');
  const audioPlan = audioTarget(args, a, copyAudio);
  const method = fast ? 'AI 快速超分 · ' : enlarge ? '普通放大 · ' : '';
  return { args, fast, extension: o.format, duration: media.duration + coverDuration, coverDuration, hardware,
    compareEngines: !fast && o.engine === 'auto' && hardware && media.duration >= 15,
    route: copyVideo ? (a && !copyAudio ? '视频无损复制 · 音频转换' : '直接封装 · 无损极速') : method + (hardware ? 'Mac 硬件加速' : '软件编码'),
    dimensions: copyVideo ? { width: v.width, height: v.height } : d,
    video: { copy: copyVideo, codec: copyVideo ? v.codec : codec, bitrate: bits, presets },
    audio: audioPlan,
    estimatedSize: estimateSize(media.duration + coverDuration, bits, ...(audioPlan ? [audioPlan.bitrate] : []))
      ?? (copyVideo && (!a || copyAudio) ? media.size : null),
  };
}

async function fingerprint(file) {
  try { const s = await fs.stat(file); return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`; }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

async function exportFile({ media, options, capabilities, output, expectedTarget, signal, onProgress }) {
  const sourceReal = await fs.realpath(media.path);
  const outputReal = await fs.realpath(output).catch(() => path.resolve(output));
  if (sourceReal === outputReal) throw new Error('不能覆盖原文件，请换一个文件名');
  if (options.coverPath && await fs.realpath(options.coverPath) === outputReal) throw new Error('不能覆盖封面原图');
  let job = plan(media, options, capabilities);
  const parent = path.dirname(output);
  await fs.access(parent, require('node:fs').constants.W_OK);
  const temporary = path.join(parent, `.quick-converter-${randomUUID()}.${job.extension}`);
  const notify = p => onProgress?.({ ...p, route: job.route, duration: job.duration });
  try {
    if (job.compareEngines) {
      onProgress?.({ seconds: 0, duration: job.duration, route: '正在比较转换速度…' });
      const candidates = [job, plan(media, { ...options, engine: 'software' }, capabilities)];
      const scores = [];
      for (const candidate of candidates) {
        if (signal?.aborted) throw new Error('已取消');
        const start = performance.now();
        try {
          // Same source, filters and target bitrate; no persistent sample output.
          await run(binaries().ffmpeg, [...candidate.args, '-t', '2', '-an', '-f', 'null', '-'], { signal, timeout: 8000 });
          scores.push(performance.now() - start);
        } catch { scores.push(Infinity); }
      }
      if (signal?.aborted) throw new Error('已取消');
      if (scores[1] < scores[0]) job = candidates[1];
      onProgress?.({ seconds: 0, duration: job.duration, route: job.route,
        notice: Number.isFinite(Math.min(...scores)) ? `短片段测速完成，使用${job.hardware ? '硬件加速' : '软件编码'}。实际速度会随视频内容变化。` : '测速未完成，将尝试默认转换路径。' });
    }
    notify({ seconds: 0 });
    try { await runExport(job, temporary, signal, notify); }
    catch (e) {
      if (signal?.aborted || !job.hardware || !/videotoolbox|hardware|compression session|hwaccel/i.test(e.message)) throw e;
      await fs.rm(temporary, { force: true });
      job = plan(media, { ...options, engine: 'software' }, capabilities);
      notify({ seconds: 0, notice: '硬件未能处理这个文件，已切换软件编码' });
      await runExport(job, temporary, signal, notify);
    }
    if (signal?.aborted) throw new Error('已取消');
    const stat = await fs.stat(temporary);
    if (!stat.size) throw new Error('导出文件为空，请检查源文件');
    if (await fingerprint(output) !== expectedTarget) throw new Error('目标文件在导出期间发生变化，为避免覆盖，已停止保存；请选择新文件名重试');
    if (signal?.aborted) throw new Error('已取消');
    await fs.rename(temporary, output);
    return { path: output, size: stat.size, route: job.route };
  } finally { await fs.rm(temporary, { force: true }); }
}

module.exports = { binaries, run, ratio, probe, detectHardware, dimensions, plan, captureFrame, captureFilmstrip, createFrameStepper, fingerprint, exportFile };
