export type Mode = 'video' | 'audio' | 'gif' | 'subtitle';
export type Destination = { directory: string; followSource: boolean };
export type Media = {
  name: string; path: string; directory: string; followSource: boolean; url: string; size: number; duration: number; audioCount: number;
  video: null | { width: number; height: number; fps: number; codec: string; sourceBitrate: number; hdr: boolean; frames: number | null; duration: number };
  audio: null | { codec: string; channels: number; sampleRate: number; sourceBitrate: number };
  subtitles: { index: number; codec: string; language: string; title: string; supported: boolean }[];
};
export type Cover = { path: string; name: string; url: string; time?: number };
export type CoverThumbnail = { seconds: number; url: string | null };
export type Options = {
  mode: Mode; format: string; resolution: string; codec: string; bitrate: string;
  audioBitrate: string; sampleRate: string; audioFormat: string; gifSize: string;
  gifStart: number; gifDuration: number; subtitleIndex: number; useCover: boolean; engine: string;
};
export type BitratePresets = { source: number; low: number; recommended: number; high: number; limitedBySource: boolean };
export type AudioTarget = { codec: string; bitrate: number; sampleRate: number; copy: boolean };
export type Plan = {
  route: string; extension: string; duration: number; hardware: boolean; dimensions?: { width: number; height: number }; coverDuration?: number;
  video?: { copy: boolean; codec: string; bitrate: number; presets: BitratePresets };
  audio?: AudioTarget | null;
  estimatedSize?: number | null;
};
export type Progress = { seconds?: number; speed?: string; route: string; duration: number; notice?: string };
export type Output = { path: string; size: number; route: string };
type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export async function unwrap<T>(result: Promise<Result<T>>): Promise<T> {
  const r = await result;
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
declare global {
  interface Window {
    converter: {
      environment(): Promise<Result<Destination & { capabilities: { h264: boolean; hevc: boolean }; version: string }>>;
      chooseSource(): Promise<Result<Media | null>>;
      importFile(file: File): Promise<Result<Media>>;
      chooseCover(): Promise<Result<Cover | null>>;
      previewFrame(seconds: number): Promise<Result<string>>;
      stepCoverFrame(seconds: number, direction: -1 | 1): Promise<Result<number>>;
      coverFilmstrip(): Promise<Result<CoverThumbnail[]>>;
      chooseFrameCover(seconds: number): Promise<Result<Cover>>;
      clearCover(): Promise<Result<null>>;
      chooseDirectory(): Promise<Result<Destination | null>>;
      useSourceDirectory(): Promise<Result<Destination>>;
      plan(options: Options): Promise<Result<Plan | null>>;
      export(options: Options): Promise<Result<Output | null>>;
      cancel(): Promise<Result<void>>;
      reveal(): Promise<Result<void>>;
      revealSource(): Promise<Result<void>>;
      onProgress(callback: (p: Progress) => void): () => void;
    };
  }
}
