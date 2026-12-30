import { Channel, invoke } from "@tauri-apps/api/core";
import { library, plural } from "./library.svelte.ts";
import { notify } from "./toast.svelte.ts";
import { onePerArtist } from "./varied.ts";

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

/** Musiques proches : on en cherche d'autres sous `ENOUGH`, on en montre `MOST`. */
const ENOUGH = 24;
const MOST = 48;

class Youtube {
  /** Texte du champ, gardé d'une visite à l'autre comme les résultats. */
  query = $state("");
  searching = $state("");
  found = $state.raw<{ query: string; videos: Video[] } | null>(null);
  /** Suites possibles du texte tapé. */
  ideas = $state.raw<string[]>([]);
  #typed = "";
  /** Musiques proches de la vidéo `id`. `videos` est `null` tant qu'elles n'ont pas répondu. */
  similar = $state.raw<{ id: string; title: string; videos: Video[] | null } | null>(null);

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

  /** Rien n'est envoyé avant l'installation des outils YouTube, ni pour un lien. */
  async suggest(text: string) {
    this.#typed = text = text.trim();
    if (!this.ready || text.length < 2 || isLink(text)) {
      this.ideas = [];
      return;
    }
    await new Promise((done) => setTimeout(done, 120));
    if (text !== this.#typed) return;
    // Sans réseau, la recherche marche comme avant, sans idées.
    const ideas = await invoke<string[]>("youtube_suggest", { query: text }).catch(() => []);
    if (text === this.#typed) this.ideas = [...new Set(ideas)].filter((idea) => idea !== text.toLowerCase()).slice(0, 8);
  }

  /** Avant toute recherche : des musiques proches des derniers titres écoutés, ou à défaut ajoutés. */
  welcome() {
    if (!this.ready || this.found || this.searching || this.similar) return;
    const recent = [...new Set([...library.history, ...library.tracks])].filter((t) => t.youtubeId);
    this.#propose(recent.map((t) => ({ id: t.youtubeId!, title: `Parce que tu as ${t.lastPlayedAt ? "écouté" : "ajouté"} « ${t.title} »` })));
  }

  /** Un titre par artiste. YouTube n'a pas de musiques proches pour toutes les vidéos : trois essais, dans l'ordre. */
  async #propose(seeds: { id: string; title: string }[]) {
    const mix = (id: string, limit: number) => invoke<Video[]>("youtube_similar", { id, limit }).catch(() => []);
    for (const { id, title } of seeds.slice(0, 3)) {
      this.similar = { id, title, videos: null };
      // Un mix répète beaucoup le même artiste : il en faut une longue liste. La courte arrive deux fois plus vite.
      const long = mix(id, 100);
      let songs = await mix(id, 25);
      if (!songs.length) songs = await long;
      if (this.similar?.id !== id) return;
      // Ni doublon, ni titre déjà là. Trié une seule fois : une vidéo téléchargée ensuite garde sa place.
      const known = new Set([id, ...library.tracks.map((t) => t.youtubeId), ...(this.found?.videos ?? []).map((v) => v.id)]);
      const pick = onePerArtist(songs.find((song) => song.id === id), known);
      const videos = pick(songs);
      if (videos.length) this.similar = { id, title, videos: [...videos] };

      videos.push(...pick(await long));
      if (this.similar?.id !== id) return;
      if (videos.length && videos.length < ENOUGH) {
        // Trop peu d'artistes, même ainsi : on rebondit sur quatre voisins.
        this.similar = { id, title, videos: [...videos] };
        const more = await Promise.all(videos.slice(0, 4).map((video) => mix(video.id, 50)));
        if (this.similar?.id !== id) return;
        videos.push(...more.flatMap(pick));
      }
      this.similar = { id, title, videos: videos.slice(0, MOST) };
      if (videos.length) return;
    }
  }

  async search(query: string) {
    this.query = this.searching = query;
    this.#typed = "";
    this.ideas = [];
    this.similar = null;
    try {
      const videos = await invoke<Video[]>("youtube_search", { query });
      if (this.searching !== query) return;
      this.found = { query, videos };
      this.#propose(videos.map(({ id }) => ({ id, title: "Dans le même style" })));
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
