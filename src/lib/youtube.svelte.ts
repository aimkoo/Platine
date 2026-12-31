import { Channel, invoke } from "@tauri-apps/api/core";
import { library, plural, type Track } from "./library.svelte.ts";
import { notify } from "./toast.svelte.ts";
import { interleave, onePerArtist, topArtist } from "./varied.ts";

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
  /** Place dans l'album, à partir de 1. */
  playlist_index: number | null;
}

/** Album officiel. `id` est celui de la playlist de ses titres. */
export interface Album {
  id: string;
  title: string;
  artist: string;
  /** « Album », « EP » ou « Single ». */
  kind: string;
  year: string;
  cover: string;
  /** Titres gratuits, sur `total`. */
  tracks: Video[];
  total: number;
  /** L'album entier est gratuit. Sinon, `tracks` ne contient que des clips officiels, à prendre un par un. */
  whole: boolean;
}

export interface Job {
  url: string;
  title: string;
  state: "waiting" | "running" | "done" | "failed";
  detail: string;
  percent: number;
  /** Album que rejoignent les titres téléchargés. `trackNo` : pour un titre seul. */
  album?: Pick<Album, "title" | "artist" | "cover"> & { trackNo?: number | null };
  /** Titre en cours, à partir de 1, dans un album ou une playlist. */
  index?: number;
}

export const isBusy = (job: Job) => job.state === "waiting" || job.state === "running";
export const albumLink = (id: string) => `https://www.youtube.com/playlist?list=${id}`;
export const linkTo = (video: Video) => `https://www.youtube.com/watch?v=${video.id}`;
export const isLink = (text: string) => /^(https?:\/\/|([a-z]+\.)?youtu(\.be|be\.com)\/)/i.test(text.trim());

const mix = (id: string, limit: number) => invoke<Video[]>("youtube_similar", { id, limit }).catch(() => []);

/** Suggestions. `videos` est `null` tant qu'elles n'ont pas répondu. */
export interface Shelf {
  title: string;
  videos: Video[] | null;
}

/** Musiques proches : on en cherche d'autres sous `ENOUGH`, on en montre `MOST`. */
const ENOUGH = 24;
const MOST = 48;

class Youtube {
  /** Texte du champ, gardé d'une visite à l'autre comme les résultats. */
  query = $state("");
  searching = $state("");
  found = $state.raw<{ query: string; videos: Video[] } | null>(null);
  /** Dernière recherche lancée, de titres ou d'albums : l'autre onglet la reprend. */
  asked = "";
  seeking = $state("");
  /** `paid` : albums sans aucun titre gratuit, écartés. `left` : pas encore vérifiés. */
  albums = $state.raw<{ query: string; list: Album[]; paid: number; left: number } | null>(null);
  /** Suites possibles du texte tapé. */
  ideas = $state.raw<string[]>([]);
  #typed = "";
  #checked = 12;
  /** Musiques proches de la vidéo `id`. */
  similar = $state.raw<(Shelf & { id: string }) | null>(null);
  /** Suggestions qui ne suivent ni la recherche ni le dernier titre. Cherchées une fois par lancement. */
  shelves = $state.raw<Shelf[]>([]);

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
    this.#propose(recent.map((t) => ({ seed: { id: t.youtubeId!, title: t.title, channel: t.albumArtist }, title: `Parce que tu as ${t.lastPlayedAt ? "écouté" : "ajouté"} « ${t.title} »` })));
  }

  /** Ce qu'on écoute le plus, ce qu'on aime, et ce qui marche en France. */
  async explore() {
    if (!this.ready || this.shelves.length) return;
    const last = (library.history[0] ?? library.tracks[0])?.albumArtist;
    const top = topArtist(library.tracks, last);
    const name = top[0]?.albumArtist;
    // D'autres artistes que ceux des deux rangées du dessus, tirés au sort : la rangée change à chaque lancement.
    const other = (t: Track) => t.youtubeId && t.albumArtist !== last && t.albumArtist !== name;
    const loved = library.favorites.filter(other);
    const base = (loved.length ? loved : library.tracks.filter(other)).toSorted(() => Math.random() - 0.5);
    // Trois départs par rangée : YouTube n'a pas de musiques proches pour toutes les vidéos.
    const near = (tracks: Track[]) => () => Promise.all(tracks.slice(0, 3).map((t) => mix(t.youtubeId!, 50)));
    const charts = invoke<Video[]>("youtube_charts").catch(() => []);
    const shelves = [
      { title: `Parce que tu ${top[0]?.playCount ? "écoutes souvent" : "as des titres de"} ${name}`, seeds: top, load: near(top) },
      { title: loved.length ? "D'après tes favoris" : "D'après ta bibliothèque", seeds: base, load: near(base) },
      { title: "En ce moment en France", seeds: [null], load: async () => [await charts] },
    ].filter(({ seeds }) => seeds.length);
    this.shelves = shelves.map(({ title }) => ({ title, videos: null }));
    // L'une après l'autre : l'ordinateur reste disponible pour une recherche.
    for (const [i, { load }] of shelves.entries()) {
      const songs = interleave(await load());
      const pick = onePerArtist(i === 0 && name ? { id: "", title: "", channel: name } : undefined, new Set(library.tracks.map((t) => t.youtubeId)));
      this.shelves = this.shelves.with(i, { ...this.shelves[i], videos: pick(songs).slice(0, MOST) });
    }
  }

  /** Un titre par artiste. YouTube n'a pas de musiques proches pour toutes les vidéos : trois essais, dans l'ordre. */
  async #propose(seeds: { seed: Pick<Video, "id" | "title" | "channel">; title: string }[], query?: string) {
    for (const { seed, title } of seeds.slice(0, 3)) {
      const { id } = seed;
      this.similar = { id, title, videos: null };
      // Un mix répète beaucoup le même artiste : il en faut une longue liste. La courte arrive deux fois plus vite.
      const long = mix(id, 100);
      let songs = await mix(id, 25);
      if (!songs.length) songs = await long;
      if (this.similar?.id !== id) return;
      // Ni doublon, ni titre déjà là. Trié une seule fois : une vidéo téléchargée ensuite garde sa place.
      const known = new Set([id, ...library.tracks.map((t) => t.youtubeId), ...(this.found?.videos ?? []).map((v) => v.id)]);
      const pick = onePerArtist(songs.find((song) => song.id === id) ?? seed, known, query);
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

  /** `more` : douze albums de plus pour la même recherche. Ceux déjà vérifiés ne sont pas redemandés à YouTube. */
  async searchAlbums(query: string, more = false) {
    this.#checked = more ? this.#checked + 12 : 12;
    this.query = this.asked = this.seeking = query;
    this.#typed = "";
    this.ideas = [];
    try {
      const answer = await invoke<{ list: Album[]; paid: number; left: number }>("youtube_albums", { query, count: this.#checked });
      if (this.seeking === query) this.albums = { query, ...answer };
    } catch (e) {
      if (this.seeking === query) notify(`Recherche impossible : ${e}`);
    } finally {
      if (this.seeking === query) this.seeking = "";
    }
  }

  async search(query: string) {
    this.query = this.asked = this.searching = query;
    this.#typed = "";
    this.ideas = [];
    this.similar = null;
    try {
      const videos = await invoke<Video[]>("youtube_search", { query });
      if (this.searching !== query) return;
      this.found = { query, videos };
      this.#propose(videos.map((seed) => ({ seed, title: "Dans le même style" })), query);
    } catch (e) {
      if (this.searching === query) notify(`Recherche impossible : ${e}`);
    } finally {
      if (this.searching === query) this.searching = "";
    }
  }

  /** Télécharge un titre d'album, à sa place dans l'album. */
  addTrack({ title, artist, cover }: Album, track: Video) {
    this.add(linkTo(track), track.title, { title, artist, cover, trackNo: track.playlist_index });
  }

  addAlbum(album: Album) {
    if (album.whole) return this.add(albumLink(album.id), album.title, album);
    const owned = new Set(library.tracks.map((t) => t.youtubeId));
    for (const track of album.tracks) if (!owned.has(track.id)) this.addTrack(album, track);
  }

  add(url: string, title = url, album?: Job["album"]) {
    if (this.jobs.some((j) => j.url === url && isBusy(j))) return;
    this.jobs = this.jobs.filter((j) => j.url !== url);
    this.jobs.unshift({ url, title, album, state: "waiting", detail: "En attente", percent: 0 });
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
    let [place, count] = ["", 1];
    // Un album avance d'un bloc : la barre ne repart pas de zéro à chaque titre.
    const overall = (percent: number) => (((job.index ?? 1) - 1) * 100 + percent) / count;
    const events = new Channel<YoutubeEvent>();
    events.onmessage = (e) => {
      if (job.state !== "running") return;
      if (e.type === "tools") job.detail = "Mise à jour de yt-dlp…";
      else if (e.type === "added") library.load();
      else if (e.type === "title") {
        count = e.count;
        place = count > 1 ? `${e.index} / ${count} · ` : "";
        job.index = e.index;
        if (!job.album) job.title = e.title;
        job.detail = `${place}Téléchargement…`;
        job.percent = overall(0);
      } else {
        job.percent = overall(e.percent);
        if (e.percent >= 100) job.detail = `${place}Ajout à la bibliothèque…`;
      }
    };
    try {
      const { added, failed, cancelled } = await invoke<Report>("youtube_import", { url: job.url, album: job.album ?? null, events });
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
