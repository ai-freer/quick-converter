import React, { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { unwrap } from './api';
import type { Cover, Destination, Media, Mode, Options, Output, Plan, Progress } from './api';
import { bitrateLabel, clamp, codecName, folderName, round, seconds, size, time, timestamp } from './format';
import { Icon } from './icons';
import { Timeline } from './Timeline';
import type { Frame } from './Timeline';
import './style.css';

const defaults: Options = { mode: 'video', format: 'mp4', resolution: 'source', codec: 'source', bitrate: 'source', audioBitrate: 'source', sampleRate: 'source', audioFormat: 'mp3', gifSize: '480', gifStart: 0, gifDuration: 10, subtitleIndex: -1, useCover: false, engine: 'auto' };
const modes: [Mode, string][] = [['video', '视频'], ['audio', '音频'], ['gif', 'GIF'], ['subtitle', '字幕']];
const bitratePresetKeys = ['source', 'low', 'recommended', 'high'];
const parse = (text: string) => text.trim() === '' ? NaN : Number(text);
const container = (name: string) => name.includes('.') ? name.split('.').pop()!.toUpperCase() : '未知';
const differs = (a: number | undefined, b: number | undefined) => !!a && !!b && Math.abs(a - b) / a > 0.05;

function unavailable(mode: Mode, media: Media | null) {
  if (!media) return '';
  if ((mode === 'video' || mode === 'gif') && !media.video) return '这个文件没有视频画面';
  if (mode === 'audio' && !media.audio) return '这个文件没有音轨';
  if (mode === 'subtitle' && !media.subtitles.length) return '这个文件没有字幕轨';
  return '';
}

function Select({ label, value, options, onChange, disabled = false }: { label: string; value: string; options: [string, string][]; onChange: (s: string) => void; disabled?: boolean }) {
  return <select className="popup" aria-label={label} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>;
}

type RowProps = { label: string; source: ReactNode; children: ReactNode; changed?: boolean; tag?: string };
function Row({ label, source, children, changed = false, tag }: RowProps) {
  return <div className="row" role="row">
    <span className="row-label" role="rowheader">{label}</span>
    <span className="row-source" role="cell">{source}</span>
    <span className="row-arrow" aria-hidden="true"><Icon name="next" size={14}/></span>
    <div className={`row-target${changed ? ' changed' : ''}`} role="cell">{children}</div>
    <span className={`row-tag${tag === '重新编码' ? ' encode' : ''}`} role="cell">{tag}</span>
  </div>;
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div className="group" role="table" aria-label={title}><h3>{title}</h3>{children}</div>;
}

function App() {
  const [media, setMedia] = useState<Media | null>(null);
  const [cover, setCover] = useState<Cover | null>(null);
  const [options, setOptions] = useState<Options>(defaults);
  const [destination, setDestination] = useState<Destination>({ directory: '', followSource: true });
  const [hardware, setHardware] = useState<boolean | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planError, setPlanError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [coverSaving, setCoverSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [output, setOutput] = useState<Output | null>(null);
  const [dragging, setDragging] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [gifDraft, setGifDraft] = useState({ start: '0', duration: '10' });
  const [position, setPosition] = useState(0);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [showFrame, setShowFrame] = useState(false);
  const dragDepth = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const disabled = busy || loading || coverSaving;
  const update = <K extends keyof Options>(key: K, value: Options[K]) => { setOptions(o => ({ ...o, [key]: value })); setOutput(null); setError(''); setNotice(''); };

  useEffect(() => {
    unwrap(window.converter.environment()).then(e => { setDestination({ directory: e.directory, followSource: e.followSource }); setHardware(e.capabilities.h264 || e.capabilities.hevc); }).catch(e => setError(e.message));
    return window.converter.onProgress(p => {
      setProgress(old => ({ ...old, ...p }));
      if (p.notice) setNotice(p.notice);
    });
  }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 500);
    return () => clearInterval(timer);
  }, [busy, startedAt]);
  useEffect(() => {
    let disposed = false;
    if (!media) return;
    const timer = setTimeout(() => unwrap(window.converter.plan(options))
      .then(p => { if (!disposed) { setPlan(p); setPlanError(''); } })
      .catch(e => { if (!disposed) { setPlan(null); setPlanError(e.message); } }), 70);
    return () => { disposed = true; clearTimeout(timer); };
  }, [media, options, cover]);

  async function load(file?: File) {
    if (disabled) return;
    setLoading(true); setError(''); setNotice('');
    try {
      const m = await unwrap(file ? window.converter.importFile(file) : window.converter.chooseSource());
      if (m) {
        setMedia(m); setOutput(null); setPreviewFailed(false); setProgress(null); setPlan(null); setPlanError('');
        setPosition(0); setFrame(null); setShowFrame(false);
        setDestination({ directory: m.directory, followSource: m.followSource });
        setGifDraft({ start: '0', duration: String(round(Math.min(10, m.duration))) });
        const resetFrameCover = cover?.time !== undefined;
        if (resetFrameCover) setCover(null);
        setOptions(o => ({ ...o, useCover: resetFrameCover ? false : o.useCover, mode: m.video ? 'video' : 'audio', gifStart: 0, gifDuration: round(Math.min(10, m.duration)), subtitleIndex: m.subtitles.find(s => s.supported)?.index ?? -1 }));
      }
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }
  async function exportMedia() {
    if (!media || !plan || disabled) return;
    videoRef.current?.pause();
    setBusy(true); setCancelling(false); setProgress(null); setOutput(null); setError(''); setNotice(''); setStartedAt(Date.now()); setElapsed(0);
    try { const result = await unwrap(window.converter.export(options)); if (result) setOutput(result); }
    catch (e) { const message = (e as Error).message; if (message === '已取消') setNotice('已取消导出，临时文件已清理'); else setError(message); }
    finally { setBusy(false); setCancelling(false); }
  }
  async function chooseDirectory(source = false) {
    try {
      const next = await unwrap(source ? window.converter.useSourceDirectory() : window.converter.chooseDirectory());
      if (next) setDestination(next);
    } catch (e) { setError((e as Error).message); }
  }
  async function saveCover(action: () => Promise<Cover | null>, clearing = false) {
    setCoverSaving(true);
    try {
      const selection = await action();
      if (selection || clearing) { setCover(selection); update('useCover', !!selection); }
    } catch (e) { setError((e as Error).message); }
    finally { setCoverSaving(false); }
  }
  const frameCover = (at: number) => void saveCover(() => unwrap(window.converter.chooseFrameCover(at)));
  const imageCover = () => void saveCover(() => unwrap(window.converter.chooseCover()));
  function movePlayhead(at: number) {
    setPosition(at);
    setShowFrame(true);
    videoRef.current?.pause();
  }

  const video = media?.video;
  const audio = media?.audio;
  const percent = progress ? Math.min(99, Math.max(0, (progress.seconds || 0) / (progress.duration || 1) * 100)) : 0;
  const supportedSubtitles = media?.subtitles.filter(s => s.supported) ?? [];
  const unsupportedSubtitles = media?.subtitles.filter(s => !s.supported) ?? [];
  const timelineMode = video && options.mode === 'video' ? 'cover' : video && options.mode === 'gif' ? 'gif' : null;
  const stageFrame = timelineMode && frame && (showFrame || previewFailed) ? frame : null;

  const gifStart = parse(gifDraft.start);
  const gifLength = parse(gifDraft.duration);
  const maxGifStart = media ? round(Math.max(0, media.duration - 0.01)) : Infinity;
  const maxGifLength = media ? round(Math.max(0.1, media.duration - (Number.isFinite(gifStart) ? clamp(gifStart, 0, maxGifStart) : 0))) : Infinity;
  const gifStartError = !Number.isFinite(gifStart) ? '请输入开始时间' : gifStart < 0 || gifStart > maxGifStart ? `开始时间需在 0–${maxGifStart} 秒之间` : '';
  const gifLengthError = !Number.isFinite(gifLength) ? '请输入片段长度' : gifLength < 0.1 || gifLength > maxGifLength ? `从这个开始时间起，片段长度需在 0.1–${maxGifLength} 秒之间` : '';
  const gifError = options.mode === 'gif' && media ? gifStartError || gifLengthError : '';
  function editGif(key: 'start' | 'duration', text: string) {
    setGifDraft(d => ({ ...d, [key]: text }));
    update(key === 'start' ? 'gifStart' : 'gifDuration', parse(text));
  }
  function setGifRange(start: number, duration: number) {
    setGifDraft({ start: String(start), duration: String(duration) });
    setOptions(o => ({ ...o, gifStart: start, gifDuration: duration })); setOutput(null);
  }
  function settleGif() {
    if (!media) return;
    const start = round(clamp(Number.isFinite(gifStart) ? gifStart : 0, 0, maxGifStart));
    const remaining = round(Math.max(0.1, media.duration - start));
    const length = round(clamp(Number.isFinite(gifLength) ? gifLength : Math.min(10, remaining), 0.1, remaining));
    setGifDraft({ start: String(start), duration: String(length) });
    if (start !== options.gifStart || length !== options.gifDuration) setGifRange(start, length);
  }

  const presets = plan?.video?.presets;
  const sourceVideoBitrate = video?.sourceBitrate
    ? `原始 · ${bitrateLabel(plan?.video && !plan.video.copy ? presets!.source : video.sourceBitrate)}`
    : '原始（源未知）';
  const bitrateChoice = bitratePresetKeys.includes(options.bitrate) ? options.bitrate : 'custom';
  const bitrateOptions: [string, string][] = [
    ['source', sourceVideoBitrate],
    ['low', presets ? `更低 · ${bitrateLabel(presets.low)}` : '更低'],
    ['recommended', presets ? `推荐 · ${bitrateLabel(presets.recommended)}` : '推荐'],
    ...(!presets || presets.high > presets.recommended || options.bitrate === 'high' ? [['high', presets ? `更高 · ${bitrateLabel(presets.high)}` : '更高'] as [string, string]] : []),
    ['custom', '自定义…'],
  ];
  const sourceAudioBitrate = audio?.sourceBitrate ? `原始 · ${bitrateLabel(audio.sourceBitrate)}` : audio ? '原始（源未知）' : '无音轨';
  const sourceSampleRate = audio?.sampleRate ? `原始 · ${audio.sampleRate.toLocaleString('zh-CN')} Hz` : audio ? '保持原采样率（未知）' : '无音轨';
  const audioSource = audio ? `${codecName(audio.codec)}${audio.channels ? `，${audio.channels} 声道` : ''}` : '无';
  const audioRows = (allowBitrate: boolean) => audio && <>
    <Row label="音频编码" source={audioSource} changed={!!plan?.audio && plan.audio.codec !== audio.codec} tag={plan?.audio ? (plan.audio.copy ? '直接复制' : '重新编码') : undefined}>
      <span className="static">{plan?.audio ? codecName(plan.audio.codec) : '—'}</span>
    </Row>
    <Row label="音频码率" source={audio.sourceBitrate ? bitrateLabel(audio.sourceBitrate) : '未知'} changed={!!plan?.audio?.bitrate && differs(audio.sourceBitrate, plan.audio.bitrate)}>
      <Select label="音频码率" value={options.audioBitrate} onChange={v => update('audioBitrate', v)} disabled={!allowBitrate} options={[['source', sourceAudioBitrate], ['128', '128 kbps'], ['192', '192 kbps'], ['256', '256 kbps'], ['320', '320 kbps']]}/>
    </Row>
    <Row label="采样率" source={audio.sampleRate ? `${audio.sampleRate.toLocaleString('zh-CN')} Hz` : '未知'} changed={!!plan?.audio && plan.audio.sampleRate !== audio.sampleRate}>
      <Select label="采样率" value={options.sampleRate} onChange={v => update('sampleRate', v)} options={[['source', sourceSampleRate], ['44100', '44,100 Hz'], ['48000', '48,000 Hz']]}/>
    </Row>
  </>;
  const targetSize = plan?.dimensions;
  const sizeChanged = !!video && !!targetSize && (targetSize.width !== video.width || targetSize.height !== video.height);
  const coverChecked = options.useCover && !!cover;
  const planWarning = !!(gifError || planError);
  const planText = gifError ? '请先修正 GIF 片段时间' : planError || (plan ? plan.route : media ? '正在计算导出方式…' : '导入文件后显示导出方式');
  const reason = unavailable(options.mode, media);

  return <div className="app" onDragEnter={e => { e.preventDefault(); if (e.dataTransfer.types.includes('Files') && !disabled) { dragDepth.current++; setDragging(true); } }} onDragOver={e => e.preventDefault()} onDragLeave={e => { e.preventDefault(); if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } }} onDrop={e => {
    e.preventDefault(); dragDepth.current = 0; setDragging(false);
    if (e.dataTransfer.files.length > 1) { setError('一次只能处理一个文件，请只拖入一个视频或音频'); return; }
    const file = e.dataTransfer.files[0]; if (file) void load(file);
  }}>
    <header className="toolbar">
      <h1 className="window-title">Quick Converter</h1>
      <div className="mode-tabs" role="tablist" aria-label="导出类型">{modes.map(([mode, name]) => {
        const why = unavailable(mode, media);
        return <button key={mode} role="tab" aria-selected={options.mode === mode} disabled={disabled} aria-disabled={!!why || undefined} title={why ? `${why}，无法导出${name}` : undefined} onClick={() => { if (!why) update('mode', mode); }}><Icon name={mode} size={15}/><span>{name}</span></button>;
      })}</div>
      <span className="engine-status"><Icon name="bolt" size={13}/>{hardware === null ? '正在检测转换引擎' : hardware ? 'Mac 硬件加速已就绪' : '本地转换引擎已就绪'}</span>
    </header>

    <input className="sr-only" type="file" aria-label="导入本机文件" tabIndex={-1} onChange={e => { if (e.target.files?.[0]) void load(e.target.files[0]); e.target.value = ''; }}/>
    {!media ? <main className="empty">
      <button className="drop-target" onClick={() => void load()} disabled={disabled}>
        <span className="drop-icon"><Icon name="arrow" size={28}/></span>
        <strong>{loading ? '正在读取文件…' : '拖入视频或音频'}</strong>
        <span>或点击选择文件，支持 MP4、MOV、MKV、WebM、MP3 等</span>
        <small>在本机转换，原文件不会被修改。</small>
      </button>
    </main> : <main className="workspace">
      <aside className="sidebar" aria-label="源文件">
        <div className="stage">
          {video && !previewFailed
            ? <video key={media.url} ref={videoRef} src={media.url} controls preload="metadata" onPlay={() => setShowFrame(false)} onError={() => setPreviewFailed(true)} aria-label="源视频预览"/>
            : !stageFrame && <div className="stage-fallback">
                <Icon name={video ? 'video' : 'audio'} size={32}/>
                <span>{video ? '这个编码无法在窗口内播放，不影响转换' : '音频文件'}</span>
                {!video && <audio src={media.url} controls preload="metadata"/>}
              </div>}
          {stageFrame && <img className="stage-frame" src={stageFrame.url} alt="时间轴所在画面"/>}
          {loading && <div className="stage-loading" role="status">正在分析文件…</div>}
        </div>
        <div className="source-name">
          <strong title={media.path}>{media.name}</strong>
          <span>{size(media.size)}<span className="gap"/>{time(media.duration)}</span>
          <span className="tracks">{media.audioCount} 条音轨，{media.subtitles.length} 条字幕轨</span>
        </div>
        <div className="source-actions">
          <button className="capsule" title={media.path} onClick={() => void unwrap(window.converter.revealSource()).catch(e => setError(e.message))}>显示源文件</button>
          <button className="capsule" onClick={() => void load()} disabled={disabled}>更换文件</button>
        </div>
      </aside>

      <section className="content" aria-labelledby="content-title">
        <div className="content-head">
          <h2 id="content-title">这次会改变什么</h2>
          <div className="column-heads" aria-hidden="true"><span>源文件</span><span>导出后</span></div>
        </div>
        {reason && <p className="mode-unavailable">{reason}，请换一种导出类型。</p>}
        <fieldset disabled={disabled} className="settings-fields">
          {options.mode === 'video' && video && <>
            <Group title="画面">
              <Row label="格式" source={container(media.name)} changed={container(media.name) !== options.format.toUpperCase()}>
                <Select label="视频格式" value={options.format} onChange={v => update('format', v)} options={[['mp4', 'MP4'], ['mov', 'MOV'], ['mkv', 'MKV']]}/>
              </Row>
              <Row label="视频编码" source={codecName(video.codec)} changed={!!plan?.video && plan.video.codec !== video.codec} tag={plan?.video ? (plan.video.copy ? '直接复制' : '重新编码') : undefined}>
                <Select label="视频编码" value={options.codec} onChange={v => update('codec', v)} options={[['source', `原始 · ${codecName(video.codec)}`], ['h264', 'H.264 · 兼容优先'], ['hevc', 'H.265 / HEVC']]}/>
              </Row>
              <Row label="分辨率" source={`${video.width} × ${video.height}`} changed={sizeChanged}>
                <Select label="分辨率" value={options.resolution} onChange={v => update('resolution', v)} options={[['source', `原始 · ${video.width} × ${video.height}`], ['480', '480p'], ['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '2160p / 4K']]}/>
                {sizeChanged && <span className="detail">{targetSize!.width} × {targetSize!.height}</span>}
              </Row>
              <Row label="视频码率" source={video.sourceBitrate ? bitrateLabel(video.sourceBitrate) : '未知'} changed={!!plan?.video && !plan.video.copy && differs(video.sourceBitrate, plan.video.bitrate)}>
                <Select label="视频码率" value={bitrateChoice} options={bitrateOptions} onChange={v => update('bitrate', v === 'custom' ? String(round((plan?.video?.bitrate || presets?.recommended || 5e6) / 1e6)) : v)}/>
                {bitrateChoice === 'custom' && <label className="custom-bitrate"><input type="number" aria-label="自定义视频码率（Mbps）" min="0.25" max="200" step="0.1" value={options.bitrate} onChange={e => update('bitrate', e.target.value)}/><span>Mbps</span></label>}
              </Row>
              <Row label="帧率" source={`${Number(video.fps.toFixed(3))} fps`} tag="保持">
                <span className="static">{Number(video.fps.toFixed(3))} fps</span>
              </Row>
              <Row label="片头封面" source="无" changed={coverChecked}>
                <label className="switch"><input type="checkbox" role="switch" aria-label="片头封面" checked={coverChecked} onChange={e => {
                  if (e.target.checked && !cover) frameCover(position);
                  else update('useCover', e.target.checked);
                }}/><span aria-hidden="true"/></label>
                {cover && <img className={`cover-thumb${coverChecked ? '' : ' muted'}`} src={cover.url} alt="已选片头封面"/>}
                {cover ? <span className="cover-name"><strong>{cover.name}</strong>{cover.time !== undefined && <span>{timestamp(cover.time)}</span>}</span> : <span className="static muted-text">打开即用时间轴上的画面</span>}
                <span className="row-actions">
                  <button type="button" className="text-button" onClick={imageCover}>选择本地图片</button>
                  {cover && <button type="button" className="text-button quiet" onClick={() => void saveCover(() => unwrap(window.converter.clearCover()), true)}>移除封面</button>}
                </span>
              </Row>
            </Group>
            {audio && <Group title="声音">{audioRows(true)}</Group>}
            <Group title="处理">
              <Row label="转换引擎" source="—">
                <Select label="转换引擎" value={options.engine} onChange={v => update('engine', v)} options={[['auto', '自动 · 速度优先'], ['hardware', '优先 Mac 硬件加速'], ['software', '软件编码']]}/>
              </Row>
            </Group>
            <div className="notes">
              {presets?.limitedBySource && <p>源文件码率较低，更高的码率不会让画面更清晰，预设已按源文件封顶。</p>}
              <p>码率预设随分辨率、帧率和编码变化。分辨率按短边限制，不会放大画面；帧率保持源文件，可变帧率保留原始时间间隔。</p>
              <p>封面在片头插入 3 帧并完整适配画面，声音同步后移。只导出第一条音轨。自动引擎会对 15 秒以上的视频先比较短片段速度。</p>
            </div>
          </>}
          {options.mode === 'audio' && audio && <>
            <Group title="声音">
              <Row label="格式" source={container(media.name)} changed={container(media.name) !== options.audioFormat.toUpperCase()}>
                <Select label="音频格式" value={options.audioFormat} onChange={v => update('audioFormat', v)} options={[['mp3', 'MP3'], ['m4a', 'M4A / AAC'], ['wav', 'WAV / PCM']]}/>
              </Row>
              {audioRows(options.audioFormat !== 'wav')}
            </Group>
            <div className="notes"><p>只保存声音，使用第一条音轨。原编码与所选格式兼容时直接提取，否则重新编码。WAV 的码率由采样率决定。</p></div>
          </>}
          {options.mode === 'gif' && video && <>
            <Group title="动图">
              <Row label="尺寸" source={`${video.width} × ${video.height}`} changed>
                <Select label="GIF 尺寸" value={options.gifSize} onChange={v => update('gifSize', v)} options={[['240', '240p'], ['360', '360p'], ['480', '480p'], ['720', '720p']]}/>
                {targetSize && <span className="detail">{targetSize.width} × {targetSize.height}</span>}
              </Row>
              <Row label="开始时间" source="00:00" changed={gifStart > 0}>
                <label className="number-field"><input type="number" aria-label="开始时间（秒）" min="0" max={maxGifStart} step="0.1" value={gifDraft.start} aria-invalid={!!gifStartError} onChange={e => editGif('start', e.target.value)} onBlur={settleGif}/><span>秒</span></label>
              </Row>
              <Row label="片段长度" source={seconds(media.duration)} changed={gifLength !== media.duration}>
                <label className="number-field"><input type="number" aria-label="片段长度（秒）" min="0.1" max={maxGifLength} step="0.1" value={gifDraft.duration} aria-invalid={!!gifLengthError} onChange={e => editGif('duration', e.target.value)} onBlur={settleGif}/><span>秒</span></label>
              </Row>
              <Row label="声音" source={audio ? '有' : '无'} changed={!!audio}><span className="static">无</span></Row>
            </Group>
            <div className="notes">
              {gifError ? <p className="invalid" role="status">{gifError}。离开输入框后会自动调整到可用范围。</p>
                : <p className="range">截取 {seconds(gifStart)} 到 {seconds(gifStart + gifLength)}，源文件共 {seconds(media.duration)}</p>}
              <p>GIF 循环播放，不加片头封面。时间精度为 0.01 秒，无法精确表示所有源帧率；片段越长，文件越大。</p>
            </div>
          </>}
          {options.mode === 'subtitle' && media.subtitles.length > 0 && <>
            <Group title="字幕">
              <Row label="字幕轨" source={`${media.subtitles.length} 条`}>
                <Select label="字幕轨" value={String(options.subtitleIndex)} onChange={v => update('subtitleIndex', Number(v))} options={supportedSubtitles.length ? supportedSubtitles.map(s => [String(s.index), `${s.title || s.language} · ${s.codec} · 轨道 ${s.index}`]) : [['-1', '没有可提取的文字字幕轨']]}/>
              </Row>
              <Row label="格式" source={supportedSubtitles.find(s => s.index === options.subtitleIndex)?.codec.toUpperCase() ?? '—'} changed><span className="static">SRT（UTF-8）</span></Row>
              <Row label="样式" source="保留" changed><span className="static">纯文本</span></Row>
            </Group>
            <div className="notes">
              <p>保留源视频时间轴，不加封面偏移。画面上的硬字幕、图片字幕和语音不做识别。</p>
              {unsupportedSubtitles.length > 0 && <p>检测到不支持的字幕轨：{unsupportedSubtitles.map(s => s.codec).join('、')}。</p>}
            </div>
          </>}
        </fieldset>
      </section>
    </main>}

    {media && timelineMode && <Timeline key={media.path} media={media} mode={timelineMode} disabled={disabled}
      position={position} onPosition={movePlayhead} onFrame={setFrame}
      cover={cover} saving={coverSaving} onSetCover={frameCover}
      gifStart={Number.isFinite(gifStart) ? gifStart : 0} gifDuration={Number.isFinite(gifLength) ? gifLength : 0.1} onGifRange={setGifRange}/>}

    {(error || notice) && <div className={`message ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}><Icon name={error ? 'alert' : 'check'} size={15}/><span>{error || notice}</span><button className="icon-button" aria-label="关闭提示" onClick={() => { setError(''); setNotice(''); }}><Icon name="close" size={13}/></button></div>}

    <footer className="export-bar">
      {busy ? <>
        <div className="progress-info">
          <div><strong>{cancelling ? '正在取消…' : progress ? progress.route : '选择保存位置…'}</strong><span>{progress ? `${Math.floor(percent)}%` : ''}</span></div>
          <progress max="100" value={percent} aria-label="导出进度"/>
          <small>已用 {time(elapsed)}{progress?.speed ? `，${progress.speed} 播放速度` : ''}</small>
        </div>
        <button className="capsule" disabled={cancelling} onClick={async () => { setCancelling(true); await unwrap(window.converter.cancel()).catch(e => setError(e.message)); }}>取消导出</button>
      </> : output ? <>
        <div className="output-success">
          <span className="success-icon"><Icon name="check" size={15}/></span>
          <div><strong>导出完成<span>{size(output.size)}</span></strong><p title={output.path}>{output.path}</p></div>
        </div>
        <button className="capsule" onClick={() => void exportMedia()} disabled={!plan}>再次导出</button>
        <button className="primary-button" onClick={() => void unwrap(window.converter.reveal()).catch(e => setError(e.message))}>在 Finder 中显示</button>
      </> : <>
        <div className="destination-group">
          <button className="destination" disabled={disabled} title={destination.directory} onClick={() => void chooseDirectory()}>
            <Icon name="folder" size={17}/>
            <span><small>{destination.followSource ? '保存位置 · 跟随源文件' : '保存位置'}</small><strong>{destination.directory ? folderName(destination.directory) : '正在读取…'}</strong></span>
            <Icon name="chevron" size={13}/>
          </button>
          {media && <button className="capsule source-folder" disabled={disabled || destination.followSource} aria-pressed={destination.followSource}
            title={destination.followSource ? '每次导入都存到源文件所在的文件夹' : `改为存到源文件所在的文件夹：${media.path.slice(0, media.path.lastIndexOf('/'))}`}
            onClick={() => void chooseDirectory(true)}>{destination.followSource && <Icon name="check" size={12}/>}与源文件相同</button>}
        </div>
        <div className={`plan-summary ${planWarning ? 'warning' : ''}`}>
          <Icon name={planWarning ? 'alert' : 'bolt'} size={14}/>
          <span>{planText}</span>
          {!planWarning && media && plan && <small title="按目标码率和时长估算，画面简单时实际文件通常更小">{plan.estimatedSize ? `约 ${size(plan.estimatedSize)}` : '大小无法预估'}<span className="size-source">原 {size(media.size)}</span></small>}
        </div>
        <button className="primary-button" disabled={disabled || !media || !plan || planWarning} onClick={() => void exportMedia()}><Icon name="arrow" size={15}/>{loading ? '正在读取…' : '导出文件'}</button>
      </>}
    </footer>

    {dragging && <div className="drop-overlay"><Icon name="arrow" size={36}/><strong>松开，放入文件</strong><span>一次处理一个视频或音频</span></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App/>);
