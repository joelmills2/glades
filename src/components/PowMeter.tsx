import { snowColor } from '../lib/colors';

/** Semicircle gauge for the 0-100 Pow Meter. Colors follow the snow scale (100 ≈ 80 cm). */
export function PowGauge({ value, tier, size = 116 }: { value: number; tier: string; size?: number }) {
  const r = 46, cx = 60, cy = 56;
  const ang = (v: number) => Math.PI * (1 - v / 100);
  const pt = (v: number, rr = r) => [cx + rr * Math.cos(ang(v)), cy - rr * Math.sin(ang(v))];
  const arc = (a: number, b: number) => {
    const [x1, y1] = pt(a), [x2, y2] = pt(b);
    return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`;
  };
  const segs = Array.from({ length: 20 }, (_, k) => k * 5);
  return (
    <div className="pow" style={{ width: size }} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={`Pow Meter ${value} of 100: ${tier}`}>
      <svg viewBox="0 0 120 66" width={size}>
        <path d={arc(0, 100)} stroke="var(--surface-2)" strokeWidth="10" fill="none" strokeLinecap="round" />
        {segs.filter((s) => s < value).map((s) => (
          <path key={s} d={arc(s, Math.min(s + 5.4, value))} stroke={snowColor(Math.max(1, (s + 2.5) * 0.8))} strokeWidth="10" fill="none" />
        ))}
      </svg>
      <div className="pow-v">{value}</div>
      <div className="pow-tier">{tier}</div>
    </div>
  );
}

/** Small horizontal pow bar for cards and lists. */
export function PowBar({ value }: { value: number }) {
  return (
    <div className="powbar" title={`Pow Meter ${value}/100`}>
      <div style={{ width: `${Math.max(3, value)}%`, background: snowColor(Math.max(1, value * 0.8)) }} />
    </div>
  );
}
