/** Effets en pixels, au-dessus de la page. Ici, les ordres ; le dessin se fait sur la carte graphique, dans fx.worker.ts. */
import type { News, Order } from "./fx.worker.ts";

/** PLATINE en pixels, 35 × 5 cases. */
export const LOGO = "M0 0h4v1h-4zM0 1h1v1h-1zM3 1h1v1h-1zM0 2h4v1h-4zM0 3h1v1h-1zM0 4h1v1h-1zM5 0h1v1h-1zM5 1h1v1h-1zM5 2h1v1h-1zM5 3h1v1h-1zM5 4h4v1h-4zM11 0h2v1h-2zM10 1h1v1h-1zM13 1h1v1h-1zM10 2h4v1h-4zM10 3h1v1h-1zM13 3h1v1h-1zM10 4h1v1h-1zM13 4h1v1h-1zM15 0h5v1h-5zM17 1h1v1h-1zM17 2h1v1h-1zM17 3h1v1h-1zM17 4h1v1h-1zM21 0h3v1h-3zM22 1h1v1h-1zM22 2h1v1h-1zM22 3h1v1h-1zM21 4h3v1h-3zM25 0h1v1h-1zM29 0h1v1h-1zM25 1h2v1h-2zM29 1h1v1h-1zM25 2h1v1h-1zM27 2h1v1h-1zM29 2h1v1h-1zM25 3h1v1h-1zM28 3h2v1h-2zM25 4h1v1h-1zM29 4h1v1h-1zM31 0h4v1h-4zM31 1h1v1h-1zM31 2h3v1h-3zM31 3h1v1h-1zM31 4h4v1h-4z";
const HEART = [".##...##.", "####.####", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."];

const still = matchMedia("(prefers-reduced-motion: reduce)");
let asleep = false;
/** Carte graphique absente ou perdue : l'app marche, sans effets. */
let lost = false;
/** Pas d'effet si Windows demande moins d'animations, ni fenêtre cachée. */
export const calm = () => still.matches || document.hidden || asleep || lost;

type Moments = Partial<Record<"start" | "middle" | "end", () => void>>;
const waiting = new Map<number, Moments>();
let count = 0;
/** Dernier effet demandé au-dessus de la page. */
let latest = 0;

const worker = new Worker(new URL("./fx.worker.ts", import.meta.url), { type: "module" });
const send = (order: Order, transfer: Transferable[] = []) => worker.postMessage(order, transfer);

function giveUp() {
  lost = true;
  canvas.hidden = true;
  // La page ne doit rien attendre d'un effet qui ne viendra plus.
  for (const { middle, end } of waiting.values()) {
    middle?.();
    end?.();
  }
  waiting.clear();
}
worker.onerror = (event) => {
  console.error("Effets :", event.message);
  giveUp();
};
worker.onmessage = ({ data: news }: MessageEvent<News>) => {
  if ("lost" in news) giveUp();
  else if ("back" in news) lost = false;
  // Un effet demandé entre-temps ? La toile reste.
  else if ("idle" in news) canvas.hidden ||= news.last === latest;
  else {
    waiting.get(news.id)?.[news.at]?.();
    if (news.at === "end") waiting.delete(news.id);
  }
};

const measure = (surface: string) => send({ do: "size", surface, width: innerWidth, height: innerHeight, scale: devicePixelRatio });
function surface(name: string, canvas: HTMLCanvasElement) {
  const paper = canvas.transferControlToOffscreen();
  send({ do: "surface", surface: name, canvas: paper }, [paper]);
  measure(name);
}

const canvas = document.createElement("canvas");
canvas.className = "effects";
canvas.hidden = true;
document.body.append(canvas);
surface("top", canvas);
addEventListener("resize", () => measure("top"));

/** Lance un effet. Rend de quoi l'arrêter avant sa fin. */
function run(effect: Extract<Order, { do: "run" }>["effect"], data: Record<string, unknown>, moments: Moments = {}, on = "top") {
  const id = ++count;
  if (moments.start || moments.end) waiting.set(id, moments);
  if (on === "top") {
    latest = id;
    canvas.hidden = false;
  }
  send({ do: "run", surface: on, id, effect, data }, Object.values(data).flat().filter((value) => value instanceof ImageBitmap));
  return {
    set: (data: Record<string, unknown>) => send({ do: "set", id, data }, Object.values(data).filter((value) => value instanceof ImageBitmap)),
    stop() {
      waiting.delete(id);
      send({ do: "stop", id });
    },
  };
}

/** Cachée près de l'horloge, la page se croit encore visible et continuerait à dessiner. */
export function sleep(on: boolean) {
  asleep = on;
  send({ do: "sleep", on });
}

const boxOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left + width / 2, top + height / 2, width, height];
};
/** Morceaux presque carrés, d'environ `side` pixels. */
const gridOf = (box: number[], side: number) => [Math.max(1, Math.round(box[2] / side)), Math.max(1, Math.round(box[3] / side))];

/** `url` recadrée comme `object-fit: cover`. Décodée hors du fil de la page. */
async function picture(url: string, width: number, height: number): Promise<ImageBitmap> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = url;
  await image.decode();
  const { naturalWidth, naturalHeight } = image;
  const zoom = Math.max(width / naturalWidth, height / naturalHeight);
  const [w, h] = [width / zoom, height / zoom];
  return createImageBitmap(image, (naturalWidth - w) / 2, (naturalHeight - h) / 2, w, h, {
    resizeWidth: Math.max(1, Math.round(width)),
    resizeHeight: Math.max(1, Math.round(height)),
    resizeQuality: naturalWidth > 64 ? "high" : "pixelated", // une pochette en pixels reste nette
  });
}

/** Onde de choc depuis un élément. */
export function shock(from: Element) {
  if (!calm()) run("shock", { box: boxOf(from), reach: Math.max(innerWidth, innerHeight) * 0.5 });
}

const HEART_CELLS = Uint8Array.from(HEART.join(""), (c) => (c === "#" ? 255 : 0));
/** Des particules jaillissent, forment un cœur qui bat deux fois, puis s'éteint comme un vieux téléviseur. */
export function heart(from: Element) {
  if (calm()) return;
  const [x, y] = boxOf(from);
  const [width, height] = [117, 104];
  const center = [Math.max(130, Math.min(innerWidth - 130, x)), Math.max(130, y - 140)];
  run("heart", { box: [...center, width, height], origin: [x, y], cells: HEART_CELLS, width: HEART[0].length });
}

/** Pochettes que le prochain changement de titre doit aspirer. */
let summoned: { covers: string[]; at: number } | undefined;
/** Ces pochettes vont tourner autour de la grande, puis s'y engouffrer : à appeler juste avant de lancer une file. */
export function summon(covers: string[]) {
  summoned = { covers: [...new Set(covers)].slice(0, 7), at: performance.now() };
}

/** Une pochette ondule, se défait en spirale, puis explose en la suivante. */
export function swapCover(box: HTMLElement, from: string, to: string, on: Required<Moments>): () => void {
  let stop = () => {};
  let cancelled = false;
  const place = boxOf(box);
  const scale = devicePixelRatio;
  const covers = summoned && performance.now() - summoned.at < 1000 ? summoned.covers : [];
  summoned = undefined;
  const [width, height] = [place[2] * scale, place[3] * scale];
  Promise.all([picture(from, width, height), picture(to, width, height), Promise.all(covers.map((cover) => picture(cover, 256, 256).catch(() => null)))]).then(
    ([before, after, cards]) => {
      if (cancelled) return;
      const effect = run("swap", { before, after, cards: cards.filter(Boolean), box: boxOf(box), grid: gridOf(place, 7) }, on);
      const follow = () => effect.set({ box: boxOf(box) });
      addEventListener("scroll", follow, { capture: true, passive: true });
      addEventListener("resize", follow);
      stop = () => {
        effect.stop();
        removeEventListener("scroll", follow, { capture: true });
        removeEventListener("resize", follow);
      };
    },
    () => !cancelled && (on.middle(), on.end()), // image illisible : on change sans effet
  );
  return () => {
    cancelled = true;
    stop();
  };
}

/** L'image d'un élément se défait et file jusqu'à un autre. */
export async function absorb(from: Element, url: string, to: Element) {
  if (calm()) return;
  const [box, end] = [boxOf(from), boxOf(to)];
  if (box[1] < 0 || box[1] > innerHeight || !box[2]) return;
  const image = await picture(url, box[2], box[3]);
  run("absorb", { image, box, grid: gridOf(box, 6), goal: [end[0] - box[0], end[1] - box[1]] });
}

/** Onde de points sur `area`, depuis un point de la page. Rend le temps qu'elle met à atteindre un élément, en millisecondes. */
export function ripple(area: Element, [x, y]: [number, number]): (to: DOMRect) => number {
  const box = boxOf(area);
  const [w, h] = [box[2] / 2, box[3] / 2];
  const reach = Math.hypot(Math.abs(x - box[0]) + w, Math.abs(y - box[1]) + h);
  run("wave", { box, origin: [x, y], reach });
  return (to) => (Math.hypot(to.left + to.width / 2 - x, to.top + to.height / 2 - y) / reach) * 130;
}

/** Ouverture : tout explose du centre, se rassemble en logo, qui va se ranger à sa place. */
export function intro(logo: Element) {
  if (calm()) return;
  const cells = new Uint8Array(35 * 5);
  for (const [, x, y, length] of LOGO.matchAll(/M(\d+) (\d+)h(\d+)/g)) cells.fill(255, Number(y) * 35 + Number(x), Number(y) * 35 + Number(x) + Number(length));
  // La page ne doit pas apparaître avant la première image, ni le lecteur avant la fin.
  Object.assign(canvas.style, { background: "var(--bg)", zIndex: 3 });
  const show = () => (canvas.style.background = "");
  const end = () => Object.assign(canvas.style, { background: "", zIndex: "" });
  const { stop } = run("intro", { cells, width: 35, goal: boxOf(logo) }, { start: show, end });
  // Un clic ou une touche passe l'ouverture.
  for (const event of ["pointerdown", "keydown"]) addEventListener(event, () => (stop(), end()), { once: true, capture: true });
}

/** Une seule toile de fond pour toute la vie de l'app : au-delà de quelques-unes, le navigateur éteint la plus ancienne. */
let back: HTMLCanvasElement | undefined;
/** Décor du plein écran : la pochette en nappe de points, des étoiles et des anneaux autour de `card`. */
export function backdrop(view: HTMLElement, card: HTMLElement, playing: boolean) {
  if (back) measure("back");
  else {
    back = document.createElement("canvas");
    back.className = "backdrop";
    surface("back", back);
  }
  view.prepend(back);
  let field: ReturnType<typeof run> | undefined;
  let orbit: ReturnType<typeof run> | undefined;
  let gone = false;
  const place = () => {
    measure("back");
    field?.set({ box: boxOf(card) });
  };
  addEventListener("resize", place);
  let playingNow = playing;
  return {
    /** Une petite image suffit : chaque point n'en lit qu'une couleur. */
    async show(url: string) {
      const image = await picture(url, innerWidth / 6, innerHeight / 6).catch(() => null);
      if (gone || !image) return;
      if (field) return field.set({ image });
      const data = { box: boxOf(card), playing: playingNow };
      field = run("field", { ...data, image }, {}, "back");
      orbit = run("orbit", data);
    },
    play(playing: boolean) {
      playingNow = playing;
      field?.set({ playing });
      orbit?.set({ playing });
    },
    beat: (beat: number) => field?.set({ beat }),
    stop() {
      gone = true;
      removeEventListener("resize", place);
      field?.stop();
      orbit?.set({ leaving: true });
    },
  };
}

// Les pochettes se penchent vers la souris.
addEventListener("pointermove", ({ target, clientX, clientY }) => {
  const cover = (target as Element).closest?.("a, .tile")?.querySelector<HTMLElement>(":scope > .cover");
  if (!cover) return;
  const [x, y, width, height] = boxOf(cover.parentElement!);
  cover.style.setProperty("--ry", `${(((clientX - x) / width) * 22).toFixed(1)}deg`);
  cover.style.setProperty("--rx", `${(((y - clientY) / height) * 18).toFixed(1)}deg`);
}, { passive: true });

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
