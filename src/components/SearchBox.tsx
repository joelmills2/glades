import { useMemo, useState } from 'react';
import { useApp } from '../state';

const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function SearchBox({ onPick }: { onPick: (id: string) => void }) {
  const { resorts } = useApp();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);

  const hits = useMemo(() => {
    const n = norm(q.trim());
    if (n.length < 2) return [];
    return resorts
      .filter((r) => norm(r.n).includes(n) || norm(r.rn).startsWith(n))
      .sort((a, b) => Number(norm(b.n).startsWith(n)) - Number(norm(a.n).startsWith(n)) || b.km - a.km)
      .slice(0, 8);
  }, [q, resorts]);

  const pick = (id: string) => { onPick(id); setQ(''); setOpen(false); };

  return (
    <div className="search">
      <input
        type="search" placeholder="Search ski areas…" value={q} aria-label="Search ski areas"
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { setHi((h) => Math.min(h + 1, hits.length - 1)); e.preventDefault(); }
          if (e.key === 'ArrowUp') { setHi((h) => Math.max(h - 1, 0)); e.preventDefault(); }
          if (e.key === 'Enter' && hits[hi]) pick(hits[hi].id);
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && hits.length > 0 && (
        <ul className="search-hits card">
          {hits.map((r, i) => (
            <li key={r.id}>
              <button className={i === hi ? 'hi' : ''} onMouseDown={() => pick(r.id)}>
                <span>{r.n}</span>
                <span className="muted small">{r.rn}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
