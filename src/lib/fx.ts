/** Effets en pixels, dessinés sur une seule toile au-dessus de la page. La boucle ne tourne que pendant un effet. */
import { clamp, GATHERED, land, LANDED, leave, slice, slowIn, slowOut, spring } from "./motion.ts";

const SPARKS = ["#faf9f5", "#ebcece", "#e89a7e", "#d97757"];
/** PLATINE en pixels, 35 × 5 cases. */
export const LOGO = "M0 0h4v1h-4zM0 1h1v1h-1zM3 1h1v1h-1zM0 2h4v1h-4zM0 3h1v1h-1zM0 4h1v1h-1zM5 0h1v1h-1zM5 1h1v1h-1zM5 2h1v1h-1zM5 3h1v1h-1zM5 4h4v1h-4zM11 0h2v1h-2zM10 1h1v1h-1zM13 1h1v1h-1zM10 2h4v1h-4zM10 3h1v1h-1zM13 3h1v1h-1zM10 4h1v1h-1zM13 4h1v1h-1zM15 0h5v1h-5zM17 1h1v1h-1zM17 2h1v1h-1zM17 3h1v1h-1zM17 4h1v1h-1zM21 0h3v1h-3zM22 1h1v1h-1zM22 2h1v1h-1zM22 3h1v1h-1zM21 4h3v1h-3zM25 0h1v1h-1zM29 0h1v1h-1zM25 1h2v1h-2zM29 1h1v1h-1zM25 2h1v1h-1zM27 2h1v1h-1zM29 2h1v1h-1zM25 3h1v1h-1zM28 3h2v1h-2zM25 4h1v1h-1zM29 4h1v1h-1zM31 0h4v1h-4zM31 1h1v1h-1zM31 2h3v1h-3zM31 3h1v1h-1zM31 4h4v1h-4z";
const HEART = [".##...##.", "####.####", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."];

const still = matchMedia("(prefers-reduced-motion: reduce)");
let asleep = false;
/** Pas d'effet si Windows demande moins d'animations, ni fenêtre cachée. */
export const calm = () => still.matches || document.hidden || asleep;

type Draw = (g: CanvasRenderingContext2D, seconds: number) => boolean;
const running = new Map<Draw, number>();
/** Les étoiles tournent pendant des heures : 60 images par seconde leur suffisent. */
const slow = new Set<Draw>();
const canvas = document.createElement("canvas");
canvas.className = "effects";
const g = canvas.getContext("2d")!;
let looping = false;

function loop() {
  if (looping || asleep || !running.size) return;
  looping = true;
  document.body.append(canvas);
  requestAnimationFrame(frame);
}

/** Cachée près de l'horloge, la page se croit encore visible et continuerait à dessiner. */
export function sleep(on: boolean) {
  asleep = on;
  loop();
}

function frame(now: number) {
  if (asleep || !running.size) {
    looping = false;
    return canvas.remove();
  }
  // Un écran à 240 Hz n'a pas besoin de 240 dessins par seconde : 120 suffisent.
  setTimeout(requestAnimationFrame, [...running.keys()].every((draw) => slow.has(draw)) ? 11 : 4, frame);
  const scale = devicePixelRatio;
  const [width, height] = [Math.round(innerWidth * scale), Math.round(innerHeight * scale)];
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, innerWidth, innerHeight);
  for (const [draw, start] of running) {
    g.save();
    if (!draw(g, Math.max(0, now - start) / 1000)) running.delete(draw);
    g.restore();
  }
}

/** Dessine jusqu'à ce que `draw` rende `false`. Rend de quoi arrêter avant. */
function show(draw: Draw): () => void {
  running.set(draw, performance.now());
  loop();
  return () => void running.delete(draw);
}

const center = (box: DOMRect) => [box.left + box.width / 2, box.top + box.height / 2] as const;
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

function glow(x: number, y: number, radius: number, strength: number) {
  if (radius <= 0 || strength <= 0) return;
  const light = g.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, `rgb(250 249 245 / ${strength})`);
  light.addColorStop(0.25, `rgb(232 154 126 / ${strength * 0.7})`);
  light.addColorStop(1, "rgb(217 119 87 / 0)");
  g.fillStyle = light;
  g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

/** Traînées d'étoiles et anneau de pixels. `reach` : distance atteinte. */
function rays(count: number, reach: number) {
  const stars = Array.from({ length: count }, () => ({ angle: Math.random() * 2 * Math.PI, speed: 0.35 + Math.random() * 0.65, color: pick(SPARKS), size: pick([2, 3, 3, 4]) }));
  return (x: number, y: number, p: number) => {
    if (p <= 0 || p >= 1) return;
    g.globalAlpha = 1 - slowIn(p);
    for (const { angle, speed, color, size } of stars) {
      const head = reach * speed * slowOut(p);
      const tail = Math.max(0, head - reach * 0.3 * speed * (1 - p) - size);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      g.strokeStyle = color;
      g.lineWidth = size;
      g.beginPath();
      g.moveTo(x + cos * tail, y + sin * tail);
      g.lineTo(x + cos * head, y + sin * head);
      g.stroke();
    }
    g.fillStyle = SPARKS[1];
    const ring = reach * 0.75 * slowOut(p);
    for (let i = 0; i < 72; i++) {
      const angle = (i / 72) * 2 * Math.PI;
      g.fillRect(x + Math.cos(angle) * ring, y + Math.sin(angle) * ring, 5 * (1 - p), 5 * (1 - p));
    }
    g.globalAlpha = 1;
  };
}

/** Onde de choc depuis un élément. */
export function shock(from: Element) {
  if (calm()) return;
  const [x, y] = center(from.getBoundingClientRect());
  const burst = rays(110, Math.max(innerWidth, innerHeight) * 0.55);
  show((_, t) => {
    glow(x, y, 160 * slowOut(clamp(t / 0.12)), 0.8 * (1 - clamp(t / 0.35)));
    burst(x, y, t / 0.9);
    return t < 0.9;
  });
}

/** Des particules jaillissent, forment un cœur qui bat une fois, puis s'envolent. */
export function heart(from: Element) {
  if (calm()) return;
  const [x, y] = center(from.getBoundingClientRect());
  const top = Math.max(48, y - 60);
  const left = Math.max(48, Math.min(innerWidth - 48, x));
  const bits = HEART.flatMap((line, row) =>
    [...line].flatMap((c, column) => (c === "#" ? [{ dx: (column - 4) * 6, dy: (row - 3.5) * 6, angle: Math.random() * 2 * Math.PI, far: 34 + Math.random() * 50, chance: Math.random(), color: pick(SPARKS) }] : [])),
  );
  show((_, t) => {
    const beat = 1 + 0.28 * Math.sin(Math.PI * clamp((t - 0.62) / 0.2));
    for (const { dx, dy, angle, far, chance, color } of bits) {
      const out = slowOut(clamp(t / 0.22));
      const join = clamp((t - 0.2 - 0.1 * chance) / 0.3);
      const k = join * join * (3 - 2 * join);
      const gone = clamp((t - 0.9 - 0.15 * chance) / 0.35);
      const px = (x + Math.cos(angle) * far * out) * (1 - k) + (left + dx * beat) * k + Math.cos(angle) * 26 * slowIn(gone);
      const py = (y + Math.sin(angle) * far * out) * (1 - k) + (top + dy * beat) * k - 30 * slowIn(gone);
      const size = (3 + 3.2 * k) * beat * (1 - 0.6 * gone);
      g.globalAlpha = 1 - gone;
      g.fillStyle = join < 1 ? color : "#d97757";
      g.fillRect(px - size / 2, py - size / 2, size, size);
    }
    return t < 1.4;
  });
}

/** `url` recadrée comme `object-fit: cover`, à la taille de l'écran. */
async function sheet(url: string, width: number, height: number) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = url;
  await image.decode();
  const scale = devicePixelRatio;
  const sheet = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const zoom = Math.max(sheet.width / image.naturalWidth, sheet.height / image.naturalHeight);
  const [w, h] = [image.naturalWidth * zoom, image.naturalHeight * zoom];
  const pen = sheet.getContext("2d")!;
  pen.imageSmoothingEnabled = image.naturalWidth > 64; // une pochette en pixels reste nette
  pen.imageSmoothingQuality = "high";
  pen.drawImage(image, (sheet.width - w) / 2, (sheet.height - h) / 2, w, h);
  return sheet;
}

/** Une pochette se défait en pixels, est aspirée au centre, puis explose en la suivante. */
export function swapCover(box: HTMLElement, from: string, to: string, on: { start(): void; middle(): void; end(): void }): () => void {
  let stop = () => {};
  let cancelled = false;
  const { width, height } = box.getBoundingClientRect();
  Promise.all([sheet(from, width, height), sheet(to, width, height)]).then(
    ([before, after]) => {
      if (cancelled) return;
      const { w, h, cells } = slice(width, height, 1300);
      const [sw, sh] = [(w / width) * before.width, (h / height) * before.height];
      const burst = rays(80, Math.min(Math.hypot(width, height), 900) * 0.9);
      let turned = false;
      on.start();
      stop = show((_, t) => {
        const [x, y] = center(box.getBoundingClientRect());
        const landing = t - GATHERED;
        const image = landing < 0 ? before : after;
        for (const cell of cells) {
          const place = landing < 0 ? leave(cell, t) : land(cell, landing);
          // Un demi-pixel de plus : pas de couture entre deux morceaux posés.
          const [cw, ch] = [w * place.size + 0.5, h * place.size + 0.5];
          g.drawImage(image, cell.column * sw, cell.row * sh, sw, sh, x + place.x - cw / 2, y + place.y - ch / 2, cw, ch);
        }
        const size = Math.min(width, height, 700);
        if (landing < 0) glow(x, y, size * 0.32 * slowIn(clamp(t / GATHERED)), clamp((t - 0.2) / 0.3));
        else glow(x, y, size * (0.32 + 0.4 * slowOut(clamp(landing / 0.15))), 1 - clamp(landing / 0.3));
        burst(x, y, landing / 0.75);
        if (landing >= 0 && !turned) {
          turned = true;
          on.middle();
        }
        if (landing < LANDED + 0.1) return true;
        on.end();
        return false;
      });
    },
    () => !cancelled && (on.middle(), on.end()), // image illisible : on change sans effet
  );
  return () => {
    cancelled = true;
    stop();
  };
}

/** Ouverture : des étoiles jaillissent, se rassemblent en logo, qui va se ranger à sa place. */
export function intro(logo: Element) {
  if (calm()) return;
  const bits = [...LOGO.matchAll(/M(\d+) (\d+)h(\d+)/g)].flatMap(([, x, y, length]) =>
    Array.from({ length: Number(length) * 4 }, (_, i) => ({
      column: Number(x) + (i >> 2) + (i & 1) / 2, row: Number(y) + ((i >> 1) & 1) / 2,
      angle: Math.random() * 2 * Math.PI, far: 0.3 + Math.random() * 0.7, chance: Math.random(), color: pick(SPARKS),
    })),
  );
  const burst = rays(160, Math.hypot(innerWidth, innerHeight) * 0.6);
  const stop = show((_, t) => {
    const [x, y] = [innerWidth / 2, innerHeight / 2];
    const cell = Math.min(16, innerWidth / 60);
    const goal = logo.getBoundingClientRect();
    g.globalAlpha = 1 - clamp((t - 1.05) / 0.4);
    g.fillStyle = "#141413";
    g.fillRect(0, 0, innerWidth, innerHeight);
    g.globalAlpha = 1;
    glow(x, y, 260 * slowOut(clamp(t / 0.15)), 0.9 * (1 - clamp(t / 0.45)));
    burst(x, y, t / 1);
    for (const { column, row, angle, far, chance, color } of bits) {
      const out = Math.min(innerWidth, innerHeight) * 0.75 * far * slowOut(clamp(t / 0.35));
      const join = spring(clamp((t - 0.25 - 0.15 * chance) / 0.45));
      const move = clamp((t - 1.05 - (0.12 * column) / 35) / 0.36);
      const k = move * move * (3 - 2 * move);
      const size = (cell * (1 - k) + (goal.width / 35) * k) / 2;
      const middle = [x + (column - 17.5) * cell, y + (row - 2.5) * cell];
      const px = (x + Math.cos(angle) * out) * (1 - join) + middle[0] * join;
      const py = (y + Math.sin(angle) * out) * (1 - join) + middle[1] * join;
      g.fillStyle = t < 0.7 ? color : "#faf9f5";
      g.fillRect(px * (1 - k) + (goal.left + (column * goal.width) / 35) * k, py * (1 - k) + (goal.top + (row * goal.height) / 5) * k, size + 0.4, size + 0.4);
    }
    return t < 1.6;
  });
  // Un clic ou une touche passe l'ouverture.
  for (const event of ["pointerdown", "keydown"]) addEventListener(event, stop, { once: true, capture: true });
}

/** Étoiles qui filent vers l'écran, au rythme de `beat` (de 0 à 1). Tourne jusqu'à l'arrêt. */
export function starfield(beat: () => number): () => void {
  if (calm()) return () => {};
  const born = (depth = 1) => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, depth, color: pick(SPARKS) });
  const stars = Array.from({ length: 340 }, () => born(0.05 + Math.random()));
  let before = 0;
  const draw: Draw = (_, t) => {
    const step = Math.min(0.05, t - before);
    before = t;
    const speed = 0.22 + 1.6 * beat();
    const reach = Math.max(innerWidth, innerHeight) / 2;
    g.lineCap = "butt";
    stars.forEach((star, i) => {
      const from = star.depth;
      star.depth -= step * speed;
      const place = (depth: number) => [innerWidth / 2 + (star.x / depth) * reach * 0.4, innerHeight / 2 + (star.y / depth) * reach * 0.4];
      const [x, y] = place(Math.max(star.depth, 0.02));
      if (star.depth <= 0.03 || x < -50 || y < -50 || x > innerWidth + 50 || y > innerHeight + 50) return void (stars[i] = born());
      const [tx, ty] = place(from + speed * 0.045);
      g.globalAlpha = clamp((1.05 - star.depth) * 2);
      g.strokeStyle = star.color;
      g.lineWidth = Math.min(8, 1.5 + 1.6 / (star.depth + 0.15));
      g.beginPath();
      g.moveTo(tx, ty);
      g.lineTo(x + 1, y + 1);
      g.stroke();
    });
    return true;
  };
  slow.add(draw);
  const stop = show(draw);
  return () => {
    stop();
    slow.delete(draw);
  };
}

const SCREEN: Keyframe[] = [
  { transform: "none", filter: "none", easing: "cubic-bezier(0.7, 0, 0.9, 0.5)" },
  { transform: "scale(1, 0.005)", filter: "brightness(5)", offset: 0.55, easing: "cubic-bezier(0.5, 0, 0.8, 0.4)" },
  { transform: "scale(0, 0.005)", filter: "brightness(9)" },
];

/**
 * L'image s'écrase en une ligne puis un point, comme un vieux téléviseur. `on` : la même chose à l'envers.
 * Éteinte, elle le reste : appeler la fonction rendue pour la remettre.
 */
export async function screen(on: boolean): Promise<() => void> {
  if (calm()) return () => {};
  const animations = [document.getElementById("app")!, canvas].map((part) =>
    part.animate(SCREEN, { duration: on ? 380 : 440, direction: on ? "reverse" : "normal", fill: "forwards" }),
  );
  // Une fenêtre réduite n'anime plus : la fermeture ne doit jamais attendre plus que ça.
  await Promise.race([animations[0].finished, new Promise((done) => setTimeout(done, 600))]);
  const restore = () => animations.forEach((animation) => animation.cancel());
  if (on) restore();
  return restore;
}
