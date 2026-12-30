/** Passage d'une page à l'autre : une onde de points soulève le contenu, et la pochette cliquée glisse à sa nouvelle place. */
import { calm, ripple } from "./fx.ts";

const NAME = "pochette";
let pointer: [number, number] = [innerWidth / 2, innerHeight / 2];
let current: ViewTransition | undefined;
let interrupted = false;

// Pendant que la pochette glisse, la page ne reçoit pas la souris. Un clic y met fin, puis atteint ce qu'il visait.
addEventListener(
  "pointerdown",
  ({ clientX, clientY }) => {
    pointer = [clientX, clientY];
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

/** Chaque élément de la nouvelle page monte à sa place quand l'onde l'atteint. */
function rise() {
  const main = document.querySelector("main") ?? document.querySelector(".full");
  if (!main) return;
  const delay = ripple(main, pointer);
  if (main.className === "full") return;
  const parts = [...main.querySelectorAll<HTMLElement>("h1, h2, .tile, .row, li, .disc, .choices, .prompt, .settings > *, section > p, section > .actions")];
  // Lire toutes les places avant d'animer : sinon le navigateur recalcule la page à chaque élément.
  const places = parts.map((part) => part.getBoundingClientRect());
  parts.forEach((part, i) => {
    const place = places[i];
    if (place.bottom < 0 || place.top > innerHeight || part.closest("[data-hero]")) return;
    part.animate(
      [{ opacity: 0, transform: "perspective(900px) translate3d(0, 26px, 0) rotateX(-14deg)" }, { opacity: 1, transform: "none" }],
      { duration: 380, delay: delay(place), easing: "cubic-bezier(0.2, 0.9, 0.25, 1)", fill: "backwards" },
    );
  });
}

export async function changePage(from: string, to: string, update: () => Promise<void>) {
  if (calm()) return void update();
  // Aller : du lien vers la grande pochette. Retour : l'inverse.
  const link = linkTo(to);
  const old = link ?? (/^#\/(album|artiste|playlist|lecture|youtube\/OLAK)/.test(from) ? hero() : undefined);
  if (!old) {
    await update();
    return rise();
  }
  old.style.viewTransitionName = NAME;
  let fresh: HTMLElement | undefined;
  const transition = (current = document.startViewTransition(async () => {
    await update();
    old.style.viewTransitionName = "";
    fresh = link ? hero() : linkTo(from);
    if (fresh) fresh.style.viewTransitionName = NAME;
    rise();
  }));
  transition.ready.catch(() => {}); // une autre page demandée entre-temps : la transition saute, pas la page
  transition.finished.finally(() => {
    if (fresh) fresh.style.viewTransitionName = "";
    if (current === transition) current = undefined;
  });
}
