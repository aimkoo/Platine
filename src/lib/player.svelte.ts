import { convertFileSrc } from "@tauri-apps/api/core";
import { library, type Track } from "./library.svelte.ts";
import { add, EMPTY, remove, setShuffle, start, step, type Entry, type Queue, type Repeat } from "./queue.ts";
import { notify } from "./toast.svelte.ts";

const NEXT_REPEAT: Record<Repeat, Repeat> = { off: "all", all: "one", one: "off" };

class Player {
  queue = $state.raw<Queue>(EMPTY);
  playing = $state(false);
  position = $state(0);
  duration = $state(0);
  repeat = $state((localStorage.repeat as Repeat) ?? "off");
  shuffle = $state(localStorage.shuffle === "true");
  volume = $state(Number(localStorage.volume ?? 0.8));
  muted = $state(false);

  current = $derived(library.byId.get(this.queue.entries[this.queue.index]?.id));
  #audio = new Audio();
  #counted = false;
  #version = 0;

  constructor() {
    const audio = this.#audio;
    audio.onplay = () => (this.playing = true);
    audio.onpause = () => (this.playing = false);
    audio.ontimeupdate = () => {
      this.position = audio.currentTime;
      this.#count();
    };
    audio.ondurationchange = () => {
      if (Number.isFinite(audio.duration)) this.duration = audio.duration;
    };
    audio.onended = () => (this.repeat === "one" ? this.#load() : this.next());
    // On s'arrête au lieu de passer au suivant : une file entière illisible bouclerait sans fin.
    audio.onerror = () => {
      this.playing = false;
      if (this.current) notify(`Lecture impossible : ${this.current.title}`);
    };
    this.#applyVolume();

    const { mediaSession } = navigator;
    mediaSession.setActionHandler("play", () => this.toggle());
    mediaSession.setActionHandler("pause", () => this.toggle());
    mediaSession.setActionHandler("nexttrack", () => this.next());
    mediaSession.setActionHandler("previoustrack", () => this.previous());
  }

  play(tracks: Track[], at: number) {
    this.queue = start(tracks.map((t) => t.id), at, this.shuffle);
    this.#load();
  }

  playShuffled(tracks: Track[]) {
    if (!this.shuffle) this.toggleShuffle();
    this.play(tracks, Math.floor(Math.random() * tracks.length));
  }

  jump(index: number) {
    this.queue = { ...this.queue, index };
    this.#load();
  }

  toggle() {
    if (!this.current) return;
    if (this.#audio.paused) this.#resume();
    else this.#audio.pause();
  }

  next() {
    const index = step(this.queue, 1, this.repeat);
    if (index !== null) return this.jump(index);
    this.#audio.pause();
    this.seek(0);
  }

  previous() {
    const index = this.position > 3 ? null : step(this.queue, -1, this.repeat);
    if (index === null) this.seek(0);
    else this.jump(index);
  }

  seek(seconds: number) {
    this.#audio.currentTime = seconds;
    this.position = seconds;
  }

  add(track: Track, where: "next" | "end") {
    const idle = !this.current;
    this.queue = add(this.queue, track.id, where);
    if (idle) this.#load();
    else notify(where === "next" ? `Ensuite : ${track.title}` : `Ajouté à la file : ${track.title}`);
  }

  drop(gone: (entry: Entry) => boolean) {
    const before = this.queue.entries[this.queue.index];
    const wasPlaying = this.playing;
    this.queue = remove(this.queue, gone);
    if (this.queue.entries[this.queue.index] === before) return;
    if (this.current) this.#load(wasPlaying);
    else this.#stop();
  }

  /** Le fichier de ce titre vient de changer : s'il est en cours, on le recharge au même endroit. */
  refresh(id: number) {
    if (this.current?.id !== id) return;
    const { position, playing } = this;
    const counted = this.#counted;
    this.#version++;
    this.#load(playing);
    this.#counted = counted;
    this.seek(position);
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    localStorage.shuffle = this.shuffle;
    this.queue = setShuffle(this.queue, this.shuffle);
  }

  cycleRepeat() {
    this.repeat = NEXT_REPEAT[this.repeat];
    localStorage.repeat = this.repeat;
  }

  setVolume(volume: number) {
    this.volume = volume;
    this.muted = false;
    localStorage.volume = volume;
    this.#applyVolume();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.#applyVolume();
  }

  // L'oreille perçoit le volume de façon non linéaire : au carré, le curseur paraît régulier.
  #applyVolume() {
    this.#audio.volume = this.muted ? 0 : this.volume ** 2;
  }

  /** Un titre entre dans l'historique après 30 s d'écoute réelle, ou la moitié s'il est court. */
  #count() {
    if (this.#counted || !this.current) return;
    const { played } = this.#audio;
    let heard = 0;
    for (let i = 0; i < played.length; i++) heard += played.end(i) - played.start(i);
    if (heard < Math.min(30, this.duration / 2)) return;
    this.#counted = true;
    library.recordPlay(this.current);
  }

  #load(autoplay = true) {
    const track = this.current;
    if (!track) return;
    this.position = 0;
    this.#counted = false;
    this.duration = track.durationMs / 1000;
    // Le numéro change l'adresse : le navigateur ne mélange pas l'ancien fichier et le nouveau.
    this.#audio.src = `${convertFileSrc(track.path)}?v=${this.#version}`;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: track.cover ? [{ src: convertFileSrc(track.cover) }] : [],
    });
    if (autoplay) this.#resume();
  }

  #resume() {
    // AbortError : un autre titre a été lancé avant la fin du chargement. Les vraies erreurs passent par onerror.
    this.#audio.play().catch(() => {});
  }

  #stop() {
    this.#audio.pause();
    this.#audio.removeAttribute("src");
    this.#audio.load();
    this.position = this.duration = 0;
    navigator.mediaSession.metadata = null;
  }
}

export const player = new Player();
