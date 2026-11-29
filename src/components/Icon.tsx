// Small line icons (24px grid, stroke = currentColor) so the UI doesn't lean on emoji.
const P: Record<string, string> = {
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14',
  board: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  plan: 'M4 6h16v14H4zM4 10h16M9 3v5m6-5v5',
  snow: 'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2',
  star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z',
  rain: 'M6 14a5 5 0 1 1 9.6-2H17a3.5 3.5 0 0 1 0 7H7M8 21l1-2m4 2 1-2',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 1v3m0 16v3M4.2 4.2l2.1 2.1m11.4 11.4 2.1 2.1M1 12h3m16 0h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  plane: 'M10 21v-2l2-1 2 1v2l-2-.7L10 21ZM12 18v-5l9 3v-2l-9-6V3.5a1 1 0 0 0-2 0V8l-9 6v2l9-3v5',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  locate: 'M12 2v3m0 14v3M2 12h3m14 0h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  close: 'M6 6l12 12M18 6 6 18',
  share: 'M12 3v13M7 8l5-5 5 5M5 14v7h14v-7',
};

export function Icon({ name, size = 16, fill = false }: { name: keyof typeof P; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="icon">
      <path d={P[name]} />
    </svg>
  );
}
