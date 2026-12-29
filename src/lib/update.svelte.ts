import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { notify } from "./toast.svelte.ts";

const SIX_HOURS = 6 * 60 * 60 * 1000;

class Updater {
  current = $state("");
  /** Version téléchargée et vérifiée, prête à installer. */
  ready = $state("");
  busy = $state(false);
  #update: Update | null = null;

  start() {
    getVersion().then((version) => (this.current = version));
    this.check();
    const timer = setInterval(() => this.check(), SIX_HOURS);
    // Bouton ignoré : la mise à jour s'installe à la fermeture, sans relancer l'app.
    const unlisten = getCurrentWindow().onCloseRequested(async () => {
      if (this.ready) await this.install(false);
    });
    return () => {
      clearInterval(timer);
      unlisten.then((stop) => stop());
    };
  }

  /** Cherche puis télécharge en arrière-plan. Hors connexion, seule une demande manuelle affiche l'erreur. */
  async check(manual = false) {
    if (this.busy || this.ready) return;
    this.busy = true;
    try {
      this.#update = await check();
      if (this.#update) {
        if (manual) notify(`Version ${this.#update.version} trouvée, téléchargement…`);
        await this.#update.download();
        this.ready = this.#update.version;
      } else if (manual) notify("Platine est à jour.");
    } catch (e) {
      console.warn("Mise à jour :", e);
      if (manual) notify(`Vérification impossible : ${e}`);
    } finally {
      this.busy = false;
    }
  }

  /** Sous Windows, l'app se ferme et l'installateur la remplace. Ne revient qu'en cas d'échec. */
  async install(restartAfterInstall = true) {
    this.busy = true;
    try {
      await this.#update?.install({ restartAfterInstall });
    } catch (e) {
      notify(`Mise à jour impossible : ${e}`);
      this.busy = false;
    }
  }
}

export const updater = new Updater();
