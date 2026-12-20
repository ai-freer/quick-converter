import type { ReactNode } from 'react';

const paths: Record<string, ReactNode> = {
  video: <><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3Z"/></>,
  audio: <><path d="M9 18V5l11-2v13M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="17" cy="16" rx="3" ry="3"/></>,
  gif: <><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m5 16 5-5 4 4 3-3 4 4"/><circle cx="16" cy="8" r="1"/></>,
  subtitle: <><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M6 11h5m3 0h4M6 15h3m3 0h6"/></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m4 17 5-5 4 4 2-2 5 5"/><circle cx="15.5" cy="9" r="1.5"/></>,
  folder: <path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11H3V7Zm0 2h18"/>,
  arrow: <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>,
  next: <path d="M5 12h14m-5-5 5 5-5 5"/>,
  stepBack: <path d="m15 6-6 6 6 6"/>,
  stepForward: <path d="m9 6 6 6-6 6"/>,
  reveal: <><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></>,
  chevron: <path d="m7 10 5 5 5-5"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  bolt: <path d="m13 2-9 12h7l-1 8 10-13h-7Z"/>,
  alert: <><path d="M12 3 2.5 20h19Z"/><path d="M12 10v4m0 3v.01"/></>,
  close: <path d="m6 6 12 12M6 18 18 6"/>,
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
