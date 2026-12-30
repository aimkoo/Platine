/** Passage d'une page à l'autre : une onde de pixels, et la pochette cliquée qui glisse à sa nouvelle place. */
import { calm } from "./fx.ts";

const NAME = "pochette";
let pointer = { x: innerWidth / 2, y: innerHeight / 2 };
let current: ViewTransition | undefined;
let interrupted = false;

// Pendant l'onde, la page ne reçoit pas la souris. Un clic y met fin, puis atteint ce qu'il visait.
addEventListener(
  "pointerdown",
  ({ clientX: x, clientY: y }) => {
    pointer = { x, y };
    interrupted = !!current;
    current?.skipTransition();
  },
  { capture: true },
);
addEventListener("click", ({ target, clientX, clientY }) => {
  if (!interrupted) return;
  interrupted = false;
  const aimed = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("a, button");
  if (!aimed?.contains(target as Node)) aimed?.click();
});

const visible = (cover: Element | null | undefined) => {
  const box = cover?.getBoundingClientRect();
  return box && box.width && box.bottom > 0 && box.top < innerHeight ? (cover as HTMLElement) : undefined;
};
const linkTo = (hash: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>("a:has(.cover)")].map((a) => (a.hash === hash ? visible(a.querySelector(".cover")) : undefined)).find(Boolean);
const hero = () => visible(document.querySelector("[data-hero] .cover"));

export function changePage(from: string, to: string, update: () => Promise<void>) {
  if (calm()) return void update();
  const { style } = document.documentElement;
  const page = document.querySelector("main")?.getBoundingClientRect();
  const [x, y] = [pointer.x - (page?.left ?? 0), pointer.y - (page?.top ?? 0)];
  style.setProperty("--x", `${x}px`);
  style.setProperty("--y", `${y}px`);
  style.setProperty("--reach", `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 180}px`);

  // Aller : du lien vers la grande pochette. Retour : l'inverse.
  const link = linkTo(to);
  const old = link ?? (/^#\/(album|artiste|playlist|lecture)/.test(from) ? hero() : undefined);
  if (old) old.style.viewTransitionName = NAME;
  let fresh: HTMLElement | undefined;
  const transition = (current = document.startViewTransition(async () => {
    await update();
    if (old) old.style.viewTransitionName = "";
    fresh = old && (link ? hero() : linkTo(from));
    if (fresh) fresh.style.viewTransitionName = NAME;
  }));
  transition.ready.catch(() => {}); // une autre page demandée entre-temps : la transition saute, pas la page
  transition.finished.finally(() => {
    if (fresh) fresh.style.viewTransitionName = "";
    if (current === transition) current = undefined;
  });
}
