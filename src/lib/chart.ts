import {
  Chart, BarController, BarElement, LineController, LineElement, PointElement,
  CategoryScale, LinearScale, Filler, Tooltip, Legend, type Plugin,
} from 'chart.js';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Filler, Tooltip, Legend);

export function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function applyChartDefaults() {
  Chart.defaults.font.family = cssVar('--font-body') || 'system-ui';
  Chart.defaults.font.size = 11;
  Chart.defaults.color = cssVar('--muted');
  Chart.defaults.borderColor = cssVar('--grid');
  Chart.defaults.plugins.tooltip.backgroundColor = cssVar('--tooltip-bg');
  Chart.defaults.plugins.tooltip.titleColor = cssVar('--tooltip-fg');
  Chart.defaults.plugins.tooltip.bodyColor = cssVar('--tooltip-fg');
  Chart.defaults.plugins.tooltip.padding = 8;
  Chart.defaults.plugins.tooltip.cornerRadius = 8;
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.maintainAspectRatio = false;
  if (Chart.defaults.animation) Chart.defaults.animation.duration = 300;
}

/** Draws a dashed "now" divider before category index `nowIndex` and shades the past. */
export const nowLine: Plugin<'bar' | 'line'> = {
  id: 'nowLine',
  beforeDatasetsDraw(chart, _args, opts: any) {
    const idx = opts?.index;
    if (idx == null || idx < 0) return;
    const x = chart.scales.x;
    const { top, bottom, left } = chart.chartArea;
    const px = idx === 0 ? x.getPixelForValue(0) - (x.getPixelForValue(1) - x.getPixelForValue(0)) / 2 : (x.getPixelForValue(idx - 1) + x.getPixelForValue(idx)) / 2;
    const ctx = chart.ctx;
    ctx.save();
    ctx.fillStyle = cssVar('--past-shade');
    ctx.fillRect(left, top, px - left, bottom - top);
    ctx.strokeStyle = cssVar('--accent');
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = cssVar('--accent');
    ctx.font = `600 10px ${cssVar('--font-body')}`;
    ctx.fillText('now', px + 4, top + 10);
    ctx.fillStyle = cssVar('--muted');
    ctx.fillText('past (modeled)', left + 4, top + 10);
    ctx.restore();
  },
};

export { Chart };
