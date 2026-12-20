import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { unwrap } from './api';
import type { Cover, CoverThumbnail, Media } from './api';
import { clamp, round, timestamp } from './format';
import { Icon } from './icons';
import './timeline.css';

export type Frame = { position: number; url: string };
type Props = {
  media: Media;
  mode: 'cover' | 'gif';
  disabled: boolean;
  position: number;
  onPosition: (seconds: number) => void;
  onFrame: (frame: Frame | null) => void;
  cover: Cover | null;
  saving: boolean;
  onSetCover: (seconds: number) => void;
  gifStart: number;
  gifDuration: number;
  onGifRange: (start: number, duration: number) => void;
};

const MIN_GIF = 0.1;

export function Timeline({ media, mode, disabled, position, onPosition, onFrame, cover, saving, onSetCover, gifStart, gifDuration, onGifRange }: Props) {
  const [preview, setPreview] = useState<Frame | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [thumbnails, setThumbnails] = useState<CoverThumbnail[] | null>(null);
  const [stepping, setStepping] = useState(false);
  const positionRef = useRef(position);
  const stepQueue = useRef<{ tail: Promise<void> } | null>(null);
  const requestPreview = useRef<((seconds: number) => void) | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const video = media.video!;
  const frameInterval = 1 / (video.fps || 30);
  const lastPosition = Math.max(0, Math.floor(((video.duration || media.duration) - frameInterval) * 1000) / 1000);
  const scale = lastPosition || 1;
  const ready = !stepping && preview?.position === position && !previewError;
  const canScrub = !disabled && !saving && lastPosition > 0;
  const percent = (seconds: number) => `${clamp(seconds / scale, 0, 1) * 100}%`;
  const gifEnd = Math.min(media.duration, gifStart + gifDuration);
  positionRef.current = position;

  useEffect(() => {
    if (disabled || thumbnails) return;
    let current = true;
    unwrap(window.converter.coverFilmstrip())
      .then(frames => { if (current) setThumbnails(frames); })
      .catch(error => { if (current && error.message !== '已取消') setThumbnails([]); });
    return () => { current = false; };
  }, [disabled, thumbnails]);

  useEffect(() => {
    if (disabled) return;
    let disposed = false;
    let inFlight = false;
    let pending: number | null = null;
    let timer: number | undefined;
    let nextStart = 0;

    // Decode one frame at a time and keep only the latest requested time.
    function schedule() {
      if (disposed || inFlight || timer !== undefined || pending === null) return;
      timer = window.setTimeout(decode, Math.max(0, nextStart - performance.now()));
    }
    async function decode() {
      timer = undefined;
      if (disposed || pending === null) return;
      const seconds = pending;
      pending = null;
      inFlight = true;
      nextStart = performance.now() + 50;
      try {
        const url = await unwrap(window.converter.previewFrame(seconds));
        if (!disposed) {
          setPreview({ position: seconds, url });
          onFrame({ position: seconds, url });
          setPreviewError('');
        }
      } catch (error) {
        if (!disposed && pending === null && (error as Error).message !== '已取消') setPreviewError((error as Error).message);
      } finally {
        inFlight = false;
        schedule();
      }
    }
    requestPreview.current = seconds => { pending = seconds; schedule(); };
    return () => {
      disposed = true;
      requestPreview.current = null;
      window.clearTimeout(timer);
    };
  }, [disabled]);

  useEffect(() => { requestPreview.current?.(position); }, [disabled, position]);
  useEffect(() => {
    setStepping(false);
    return () => { stepQueue.current = null; };
  }, [disabled]);

  function setFramePosition(seconds: number) {
    positionRef.current = seconds;
    onPosition(seconds);
    setPreviewError('');
  }
  function seek(seconds: number) {
    if (stepQueue.current) { stepQueue.current = null; setStepping(false); }
    setFramePosition(clamp(Math.round(seconds * 1000) / 1000, 0, lastPosition));
  }
  function step(direction: -1 | 1) {
    if (disabled || saving) return;
    const queue = stepQueue.current ?? { tail: Promise.resolve() };
    stepQueue.current = queue;
    setStepping(true);
    const task = queue.tail.then(async () => {
      if (stepQueue.current !== queue) return;
      try {
        const next = await unwrap(window.converter.stepCoverFrame(positionRef.current, direction));
        if (stepQueue.current === queue) setFramePosition(next);
      } catch (error) {
        if (stepQueue.current === queue) setPreviewError((error as Error).message);
      }
    });
    queue.tail = task;
    void task.then(() => {
      if (stepQueue.current === queue && queue.tail === task) { stepQueue.current = null; setStepping(false); }
    });
  }
  const timeAt = (clientX: number) => {
    const bounds = track.current?.getBoundingClientRect();
    return bounds && bounds.width > 0 ? lastPosition * (clientX - bounds.left) / bounds.width : positionRef.current;
  };

  function startDrag(event: PointerEvent<HTMLElement>, onMove: (seconds: number) => void) {
    if (!canScrub || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    onMove(timeAt(event.clientX));
  }
  function continueDrag(event: PointerEvent<HTMLElement>, onMove: (seconds: number) => void) {
    if (canScrub && event.currentTarget.hasPointerCapture(event.pointerId)) onMove(timeAt(event.clientX));
  }

  function setGifEdge(edge: 'start' | 'end', seconds: number) {
    if (edge === 'start') {
      const start = round(clamp(seconds, 0, Math.max(0, gifEnd - MIN_GIF)));
      onGifRange(start, round(gifEnd - start));
      seek(start);
    } else {
      const end = round(clamp(seconds, gifStart + MIN_GIF, media.duration));
      onGifRange(gifStart, round(end - gifStart));
      seek(end);
    }
  }
  function gifKeys(edge: 'start' | 'end', event: KeyboardEvent<HTMLElement>) {
    const delta = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (!delta || !canScrub) return;
    event.preventDefault();
    setGifEdge(edge, (edge === 'start' ? gifStart : gifEnd) + delta * (event.shiftKey ? 1 : 0.1));
  }

  const label = mode === 'cover' ? '封面时间' : '预览时间';
  return (
    <section className="timeline" aria-label="时间轴">
      <div className="timeline-bar">
        <span className="timecode">{timestamp(position)}<small> / {timestamp(video.duration || media.duration)}</small></span>
        <div className="frame-step">
          <button type="button" className="step-button" onClick={() => step(-1)} disabled={disabled || saving || position <= 0}><Icon name="stepBack" size={14}/>上一帧</button>
          <button type="button" className="step-button" onClick={() => step(1)} disabled={disabled || saving || position >= lastPosition}>下一帧<Icon name="stepForward" size={14}/></button>
        </div>
        <span className="timeline-hint" role="status">
          {previewError ? '这一位置无法预览，请移动指示线重试'
            : mode === 'gif' ? '拖动黄色边框选择 GIF 片段，左右方向键微调 0.1 秒'
            : '拖动白线预览画面，聚焦后用 ← → 逐帧移动'}
        </span>
        {mode === 'cover' && <button type="button" className="primary-button small" onClick={() => onSetCover(position)} disabled={!ready || saving || disabled}>{saving ? '正在保存…' : '设为封面'}</button>}
      </div>
      <div className="film">
        <div ref={track} className="film-strip" role="slider" tabIndex={canScrub ? 0 : -1}
          aria-label={label} aria-valuemin={0} aria-valuemax={lastPosition}
          aria-valuenow={position} aria-valuetext={timestamp(position)} aria-disabled={!canScrub}
          onPointerDown={event => startDrag(event, seek)}
          onPointerMove={event => continueDrag(event, seek)}
          onPointerUp={event => continueDrag(event, seek)}
          onKeyDown={event => {
            if (!canScrub) return;
            switch (event.key) {
              case 'ArrowLeft': case 'ArrowDown': step(-1); break;
              case 'ArrowRight': case 'ArrowUp': step(1); break;
              case 'Home': seek(0); break;
              case 'End': seek(lastPosition); break;
              default: return;
            }
            event.preventDefault();
          }}>
          {thumbnails?.length ? thumbnails.map(({ seconds, url }, index) => (
            <span className="film-frame" key={index} title={timestamp(seconds)} aria-hidden="true">
              {url ? <img src={url} alt="" draggable={false} /> : null}
            </span>
          )) : Array.from({ length: 12 }, (_, index) => <span key={index} className="film-frame placeholder" aria-hidden="true" />)}
          {mode === 'gif' && <>
            <span className="gif-shade" style={{ left: 0, width: percent(gifStart) }} aria-hidden="true" />
            <span className="gif-shade" style={{ left: percent(gifEnd), right: 0 }} aria-hidden="true" />
            <span className="gif-range" style={{ left: percent(gifStart), width: `calc(${percent(gifEnd)} - ${percent(gifStart)})` }} aria-hidden="true" />
          </>}
          {mode === 'cover' && cover?.time !== undefined && <span className="cover-marker" style={{ left: percent(cover.time) }} aria-hidden="true" />}
          <span className="playhead" style={{ left: percent(position) }} aria-hidden="true" />
        </div>
        {mode === 'gif' && (['start', 'end'] as const).map(edge => {
          const value = edge === 'start' ? gifStart : gifEnd;
          return <span key={edge} className={`gif-handle ${edge}`} style={{ left: percent(value) }}
            role="slider" tabIndex={canScrub ? 0 : -1} aria-label={edge === 'start' ? 'GIF 开始' : 'GIF 结束'}
            aria-valuemin={edge === 'start' ? 0 : gifStart + MIN_GIF} aria-valuemax={edge === 'start' ? gifEnd - MIN_GIF : media.duration}
            aria-valuenow={value} aria-valuetext={timestamp(value)} aria-disabled={!canScrub}
            onPointerDown={event => startDrag(event, seconds => setGifEdge(edge, seconds))}
            onPointerMove={event => continueDrag(event, seconds => setGifEdge(edge, seconds))}
            onKeyDown={event => gifKeys(edge, event)} />;
        })}
        {mode === 'cover' && cover?.time !== undefined && <span className="cover-flag" style={{ left: percent(cover.time) }}>封面</span>}
      </div>
    </section>
  );
}
