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

/** Résultat d'une recherche. */
export interface Video {
  id: string;
  title: string;
  /** En secondes. */
  duration: number;
  channel: string | null;
  view_count: number | null;
}

export interface Job {
  url: string;
  title: string;
  state: "waiting" | "running" | "done" | "failed";
  detail: string;
  percent: number;
}

export const linkTo = (video: Video) => `https://www.youtube.com/watch?v=${video.id}`;
export const isLink = (text: string) => /^(https?:\/\/|([a-z]+\.)?youtu(\.be|be\.com)\/)/i.test(text.trim());

class Youtube {
  /** Texte du champ, gardé d'une visite à l'autre comme les résultats. */
  query = $state("");
  searching = $state("");
  found = $state.raw<{ query: string; videos: Video[] } | null>(null);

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

  async search(query: string) {
    this.query = this.searching = query;
    try {
      const videos = await invoke<Video[]>("youtube_search", { query });
      if (this.searching === query) this.found = { query, videos };
    } catch (e) {
      if (this.searching === query) notify(`Recherche impossible : ${e}`);
    } finally {
      if (this.searching === query) this.searching = "";
    }
  }

  add(url: string, title = url) {
    const pending = (j: Job) => j.state === "waiting" || j.state === "running";
    if (this.jobs.some((j) => j.url === url && pending(j))) return;
    this.jobs = this.jobs.filter((j) => j.url !== url);
    this.jobs.unshift({ url, title, state: "waiting", detail: "En attente", percent: 0 });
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
        if (e.percent >= 100) job.detail = `${place}Ajout à la bibliothèque…`;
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
