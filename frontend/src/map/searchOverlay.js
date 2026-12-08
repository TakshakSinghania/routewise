import * as maplibregl from 'maplibre-gl';
import { frontierAt } from '../lib/playback';

// Draws a search replay (settled nodes, their search tree, the frontier) on a 2D canvas laid over
// the map. Node positions are kept in Web Mercator; since the map never rotates or tilts, screen
// position is a scale and offset of that, derived from two projected reference points per frame.
export class SearchOverlay {
  constructor(map) {
    this.map = map;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'rw-search-overlay';
    map.getCanvasContainer().appendChild(this.canvas); // before markers, so they stay on top
    this.ctx = this.canvas.getContext('2d');
    this.state = null;
    this.redraw = () => this.draw();
    map.on('move', this.redraw);
    map.on('resize', this.redraw);
  }

  setNodes(flatLatLng) {
    const n = flatLatLng.length / 2;
    this.merc = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      const m = maplibregl.MercatorCoordinate.fromLngLat([flatLatLng[i * 2 + 1], flatLatLng[i * 2]]);
      this.merc[i * 2] = m.x;
      this.merc[i * 2 + 1] = m.y;
    }
  }

  // state: { timeline, frame, color } or null to clear.
  update(state) {
    this.state = state;
    this.draw();
  }

  draw() {
    const { canvas, ctx, map } = this;
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const s = this.state;
    if (!s || !this.merc) return;

    const a = maplibregl.MercatorCoordinate.fromLngLat([0, 0]);
    const b = maplibregl.MercatorCoordinate.fromLngLat([1, 1]);
    const pa = map.project([0, 0]);
    const pb = map.project([1, 1]);
    const sx = (pb.x - pa.x) / (b.x - a.x);
    const sy = (pb.y - pa.y) / (b.y - a.y);
    const merc = this.merc;
    const X = (i) => pa.x + (merc[i * 2] - a.x) * sx;
    const Y = (i) => pa.y + (merc[i * 2 + 1] - a.y) * sy;
    const zoom = map.getZoom();
    const dot = zoom >= 16 ? 2.6 : zoom >= 15 ? 2 : 1.5;

    const { timeline, frame, color } = s;
    timeline.parts.forEach((part, li) => {
      const steps = frame.steps[li];
      if (steps === 0) return;
      const current = li === frame.active && !frame.done;
      const faded = !current && li !== frame.active;

      // Search tree: each settled node joined to the node it was reached from.
      ctx.globalAlpha = faded ? 0.18 : 0.38;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 1; k < steps; k++) {
        const node = part.order[k];
        const parent = part.parents[k];
        if (parent < 0) continue;
        ctx.moveTo(X(node), Y(node));
        ctx.lineTo(X(parent), Y(parent));
      }
      ctx.stroke();

      ctx.globalAlpha = faded ? 0.25 : 0.55;
      ctx.fillStyle = color;
      for (let k = 0; k < steps; k++) {
        const node = part.order[k];
        ctx.fillRect(X(node) - dot / 2, Y(node) - dot / 2, dot, dot);
      }

      if (current) {
        // Frontier: discovered, waiting in the priority queue.
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = '#ffffff';
        ctx.fillStyle = color;
        const r = dot + 1.2;
        ctx.beginPath();
        for (const node of frontierAt(part, steps)) {
          ctx.moveTo(X(node) + r, Y(node));
          ctx.arc(X(node), Y(node), r, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();

        // The node settled most recently.
        const last = part.order[steps - 1];
        ctx.beginPath();
        ctx.arc(X(last), Y(last), r + 4, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;
  }

  destroy() {
    this.map.off('move', this.redraw);
    this.map.off('resize', this.redraw);
    this.canvas.remove();
  }
}
