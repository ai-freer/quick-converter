export const size = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
const pad = (n: number) => Math.floor(n).toString().padStart(2, '0');
export const time = (n: number) => n >= 3600 ? `${Math.floor(n / 3600)}:${pad(n % 3600 / 60)}:${pad(n % 60)}` : `${pad(n / 60)}:${pad(n % 60)}`;
export const seconds = (n: number) => `${Number(n.toFixed(2)).toLocaleString('zh-CN')} 秒`;
export function timestamp(value: number) {
  const milliseconds = Math.round(value * 1000);
  const minutes = Math.floor(milliseconds / 60000);
  const remainder = milliseconds % 60000;
  return `${String(minutes).padStart(2, '0')}:${String(Math.floor(remainder / 1000)).padStart(2, '0')}.${String(remainder % 1000).padStart(3, '0')}`;
}
export const bitrateLabel = (bits: number) => bits >= 1e6
  ? `${(bits / 1e6).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} Mbps`
  : `${(bits / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 1 })} kbps`;
const codecNames: Record<string, string> = { h264: 'H.264', hevc: 'H.265 / HEVC', aac: 'AAC', mp3: 'MP3', pcm_s16le: 'PCM' };
export const codecName = (codec: string) => codecNames[codec] ?? codec.toUpperCase();
export const folderName = (directory: string) => directory.split('/').filter(Boolean).pop() || directory;
export const round = (n: number) => Math.round(n * 100) / 100;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
