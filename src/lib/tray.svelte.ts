import { defaultWindowIcon } from "@tauri-apps/api/app";
import { Menu, MenuItem, PredefinedMenuItem } from "@tauri-apps/api/menu";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { player } from "./player.svelte.ts";
import { updater } from "./update.svelte.ts";

const app = getCurrentWindow();

async function reopen() {
  await app.show();
  await app.unminimize();
  await app.setFocus();
}

async function quit() {
  await updater.installBeforeExit();
  await app.destroy();
}

async function showIcon() {
  const item = (text: string, action: () => void) => MenuItem.new({ text, action });
  const toggle = await item("Lire", () => player.toggle());
  const next = await item("Suivant", () => player.next());
  const previous = await item("Précédent", () => player.previous());
  const separator = await PredefinedMenuItem.new({ item: "Separator" });
  const menu = await Menu.new({
    items: [toggle, next, previous, separator, await item("Ouvrir Platine", reopen), await item("Quitter", quit)],
  });
  await TrayIcon.removeById("platine").catch(() => {}); // reste d'un rechargement de la page
  const icon = await TrayIcon.new({
    id: "platine",
    icon: (await defaultWindowIcon()) ?? undefined,
    menu,
    showMenuOnLeftClick: false,
    action: (event) => {
      if (event.type === "Click" && event.button === "Left" && event.buttonState === "Up") reopen();
    },
  });

  $effect.root(() => {
    $effect(() => {
      toggle.setText(player.playing ? "Pause" : "Lire");
    });
    $effect(() => {
      const track = player.current;
      for (const entry of [toggle, next, previous]) entry.setEnabled(!!track);
      // Windows coupe l'info-bulle à 127 caractères.
      icon.setTooltip(track ? [track.title, track.artist].filter(Boolean).join(" · ").slice(0, 120) : "Platine");
    });
  });
}

/** Fermer la fenêtre pendant la lecture la cache près de l'horloge. Sinon, l'app se ferme vraiment. */
export function startTray() {
  let shown = false;
  showIcon().then(
    () => (shown = true),
    (e) => console.warn("Icône de notification :", e),
  );
  const unlisten = app.onCloseRequested(async (event) => {
    if (shown && player.playing) {
      event.preventDefault();
      await app.hide();
    } else await updater.installBeforeExit();
  });
  return () => void unlisten.then((stop) => stop());
}
