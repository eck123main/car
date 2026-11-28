import type { ViewBounds } from './camera';
import type { TrackProps } from './trackProps';

const CRUMB_COLORS = ['#f4f4f2', '#1d1d1f', '#ff7a1a'];

/**
 * The top-down view of the foam boards and blocks (trackProps.ts): standing boards are a white
 * label as always; a hit one tumbles away (spinning, bigger while it's in the air, with a shadow
 * under it), then lies where it stopped. Foam crumbs scatter round it.
 */
export function drawProps(ctx: CanvasRenderingContext2D, props: TrackProps, view?: ViewBounds): void {
  const off = (x: number, y: number) => !!view && (x < view.minX - 6 || x > view.maxX + 6 || y < view.minY - 6 || y > view.maxY + 6);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of props.props) {
    if (off(p.x, p.y)) continue;
    const air = Math.max(0, p.z - p.hy);
    const grow = 1 + Math.min(0.6, air * 0.18);
    ctx.save();
    if (air > 0.05) {
      // Shadow on the ground, offset as the sun would throw it.
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.save();
      ctx.translate(p.x + air * 0.35, p.y + air * 0.5);
      ctx.rotate(p.yaw + Math.PI / 2);
      ctx.fillRect(-p.hx * p.part * 1.4, -0.9, p.hx * p.part * 2.8, 1.8);
      ctx.restore();
    }
    ctx.translate(p.x, p.y);
    if (p.kind === 'block') {
      ctx.rotate(p.yaw + p.pitch * 0.3);
      ctx.scale(grow, grow);
      ctx.fillStyle = '#ff7a1a';
      ctx.fillRect(-0.55, -0.55, 1.1, 1.1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-0.55, -0.12, 1.1, 0.24);
      ctx.restore();
      continue;
    }
    if (p.state === 'up') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-1.6, -1.1, 3.2, 2.2);
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 1.6px system-ui, sans-serif';
      ctx.fillText(p.label, 0, 0.1);
      ctx.restore();
      continue;
    }
    // Knocked over: turned with its spin; edge-on it looks thin as it flips.
    ctx.rotate(p.yaw + Math.PI / 2);
    const flip = Math.max(0.15, Math.abs(Math.sin(p.pitch)));
    ctx.scale(grow * p.part, grow * flip);
    ctx.fillStyle = '#f2f2f0';
    ctx.fillRect(-1.6, -1.1, 3.2, 2.2);
    ctx.fillStyle = '#d22b2b';
    ctx.fillRect(-1.6, 0.75, 3.2, 0.35);
    if (Math.cos(p.pitch) * Math.cos(p.roll) < 0.3 && flip > 0.5) {
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 1.5px system-ui, sans-serif';
      ctx.fillText(p.label, 0, 0);
    }
    ctx.restore();
  }
  for (const c of props.crumbs) {
    if (off(c.x, c.y)) continue;
    ctx.globalAlpha = Math.min(1, c.life);
    ctx.fillStyle = CRUMB_COLORS[c.tone];
    const s = c.size * 1.6 * (1 + c.z * 0.1);
    ctx.fillRect(c.x - s / 2, c.y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}
