import type { CampaignChapterId } from '../shared/campaign-contracts.ts';
import layout from './story-atlas-layout.json';

const WIDTH = 1280;
const HEIGHT = 720;

function pixels([x, y]: readonly number[]) {
  return { x: x * WIDTH / 100, y: y * HEIGHT / 100 };
}

function makeStream(points: readonly number[][], color: string, speed: number, count: number) {
  const path = points.map(pixels);
  let length = 0;
  const segments = path.slice(1).map((end, i) => {
    const start = path[i]!;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const size = Math.hypot(dx, dy);
    length += size;
    return { start, dx, dy, size, end: length };
  }).filter((segment) => segment.size > 0);
  return { segments, length, color, speed, count };
}

/** Water highlights and local atmospheric motion on the same coordinates as the painting. */
export function createAtlasEffects(canvas: HTMLCanvasElement) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  const { falls, lava, river, ...landmarks } = layout.effects;
  const streams = [
    ...falls.map((points) => makeStream(points, '#d9f4e4', 34, 12)),
    ...lava.map((points) => makeStream(points, '#ffd398', 7, 4)),
    ...river.map((points) => makeStream(points, '#d6ead3', 12, 3)),
  ];
  // A chapter may have several sections when travel continues underground or by air.
  const routes = new Map<number, Path2D>();
  for (const [chapter, sections] of Object.entries(layout.routes)) {
    const path = new Path2D();
    for (const section of sections) {
      section.map(pixels).forEach((point, index) => {
        if (index === 0) path.moveTo(point.x, point.y);
        else path.lineTo(point.x, point.y);
      });
    }
    routes.set(Number(chapter), path);
  }
  const tree = pixels(landmarks.tree);
  const crater = pixels(landmarks.crater);
  const well = pixels(landmarks.well);
  const survey = pixels(landmarks.survey);
  const mist = pixels(landmarks.island);

  function veil(x: number, y: number, width: number, height: number, color: string, opacity: number) {
    if (!ctx) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width, height);
    const brush = ctx.createRadialGradient(0, 0, .02, 0, 0, 1);
    brush.addColorStop(0, color);
    brush.addColorStop(1, color + '00');
    ctx.globalAlpha = opacity;
    ctx.fillStyle = brush;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  return (time: number, reducedMotion: boolean, chapterRoute: CampaignChapterId | null) => {
    if (!ctx) return;
    const t = reducedMotion ? 0 : time;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.lineCap = 'round';
    const route = chapterRoute === null ? undefined : routes.get(chapterRoute);
    if (route) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.setLineDash([2.1, 3.4]);
      ctx.strokeStyle = 'rgba(61, 42, 24, .78)';
      ctx.lineWidth = 2.15;
      ctx.stroke(route);
      ctx.strokeStyle = '#ffde91';
      ctx.lineWidth = 1;
      ctx.stroke(route);
      ctx.restore();
    }
    for (const stream of streams) {
      ctx.strokeStyle = stream.color;
      for (let i = 0; i < stream.count; i += 1) {
        const at = (t * stream.speed + (i + .31) * stream.length / stream.count) % stream.length;
        const edge = stream.segments.find((item) => item.end > at);
        if (!edge) continue;
        const u = 1 - (edge.end - at) / edge.size;
        const x = edge.start.x + u * edge.dx;
        const y = edge.start.y + u * edge.dy;
        const streak = Math.min(edge.end - at, 1.6 + i % 3);
        ctx.globalAlpha = (.31 + .12 * Math.sin(i * 2.3 + t)) * Math.sin(Math.PI * at / stream.length);
        ctx.lineWidth = .62 + .17 * (i % 3);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + edge.dx * streak / edge.size, y + edge.dy * streak / edge.size);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 22; i += 1) {
      const angle = i * 2.39996;
      const leaf = i < 15;
      const center = leaf ? tree : crater;
      const life = (t * (leaf ? .11 : .27) + i * .618) % 1;
      ctx.globalAlpha = Math.sin(life * Math.PI) * (leaf ? .75 : .60);
      ctx.fillStyle = leaf ? '#e0dda2' : '#ffc995';
      ctx.beginPath();
      ctx.ellipse(center.x + Math.cos(angle) * (leaf ? 41 : 7) + 2.7 * Math.sin(t + i),
        center.y + Math.sin(angle) * (leaf ? 11 : 2) - life * (leaf ? 36 : 20),
        leaf ? 1.12 : .83, .54, angle + t * .4, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 4; i += 1) {
      veil(mist.x + (i - 1.5) * 29 + Math.sin(t * .17 + i) * 9, mist.y + 8 * Math.sin(i),
        26 + i * 2.7, 3.8, '#c9e0d6', .13);
      const wave = (t * .3 + i / 4) % 1;
      veil(well.x + (i - 1.5) * 2.2 + wave * 2, well.y - wave * 4,
        5 + wave * 9, 2 + wave * 2, '#e5a5f1', .22 * Math.sin(wave * Math.PI));
    }
    veil(survey.x, survey.y - 3, 7, 4, '#b5f6df', .19 + Math.sin(t * 1.7) * .11);
  };
}
