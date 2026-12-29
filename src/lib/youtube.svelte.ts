import { Channel, invoke } from "@tauri-apps/api/core";
import { library, plural } from "./library.svelte.ts";
import { notify } from "./toast.svelte.ts";

type YoutubeEvent =
  | { type: "tools"; done: number; total: number }
  | { type: "title"; title: string; index: number; count: number }
  | { type: "percent"; percent: number }
  | { type: "added" };

interface Report {
  added: number;
  failed: string[];
  cancelled: boolean;
}

export interface Job {
  url: string;
  title: string;
  state: "waiting" | "running" | "done" | "failed";
  detail: string;
  percent: number;
}

class Youtube {
  /** Outils installés ? `undefined` tant que la réponse n'est pas arrivée. */
  ready = $state<boolean>();
  installing = $state<{ done: number; total: number } | null>(null);
  /** Du plus récent au plus ancien. */
  jobs = $state<Job[]>([]);

  async load() {
    this.ready ??= await invoke<boolean>("youtube_ready");
  }

  async install() {
    this.installing = { done: 0, total: 1 };
    try {
      const events = new Channel<YoutubeEvent>();
      events.onmessage = (e) => {
        if (e.type === "tools" && this.installing) this.installing = e;
      };
      await invoke("youtube_install", { events });
      this.ready = true;
    } catch (e) {
      notify(`Installation impossible : ${e}`);
    } finally {
      this.installing = null;
    }
  }

  add(url: string) {
    this.jobs.unshift({ url, title: url, state: "waiting", detail: "En attente", percent: 0 });
    this.#next();
  }

  cancel(job: Job) {
    if (job.state === "running") invoke("youtube_cancel");
    else this.jobs = this.jobs.filter((j) => j !== job);
  }

  async #next() {
    if (this.jobs.some((j) => j.state === "running")) return;
    const job = this.jobs.findLast((j) => j.state === "waiting");
    if (!job) return;
    job.state = "running";
    job.detail = "Recherche de la vidéo…";
    let place = "";
    const events = new Channel<YoutubeEvent>();
    events.onmessage = (e) => {
      if (job.state !== "running") return;
      if (e.type === "tools") job.detail = "Mise à jour de yt-dlp…";
      else if (e.type === "added") library.load();
      else if (e.type === "title") {
        place = e.count > 1 ? `${e.index} / ${e.count} · ` : "";
        job.title = e.title;
        job.detail = `${place}Téléchargement…`;
        job.percent = 0;
      } else {
        job.percent = e.percent;
        if (e.percent >= 100) job.detail = `${place}Conversion en MP3…`;
      }
    };
    try {
      const { added, failed, cancelled } = await invoke<Report>("youtube_import", { url: job.url, events });
      const count = added && `${plural(added, "titre")} ajouté${added > 1 ? "s" : ""}`;
      const problem = failed.length > 1 ? `${failed.length} échecs, dont : ${failed[0]}` : failed[0];
      job.state = failed.length && !added ? "failed" : "done";
      job.detail =
        [cancelled && "Annulé", count, problem].filter(Boolean).join(" · ") || "Rien de nouveau : déjà dans ta bibliothèque.";
    } catch (e) {
      job.state = "failed";
      job.detail = `Échec : ${e}`;
    }
    this.#next();
  }
}

export const youtube = new Youtube();
