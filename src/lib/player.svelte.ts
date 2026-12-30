import { convertFileSrc } from "@tauri-apps/api/core";
import { Deck } from "./deck.ts";
import { library, type Track } from "./library.svelte.ts";
import { pickMix } from "./mix.ts";
import { add, EMPTY, remove, setShuffle, start, step, type Entry, type Queue, type Repeat } from "./queue.ts";
import { BANDS, levelOf, PRESETS } from "./sound.ts";
import { notify } from "./toast.svelte.ts";

const NEXT_REPEAT: Record<Repeat, Repeat> = { off: "all", all: "one", one: "off" };
/** Le mix garde toujours autant de titres d'avance. */
const AHEAD = 10;
/** La minuterie baisse le son pendant ses dernières secondes. */
const DOZE = 15;
/** De 20 Hz à 20 kHz, dix points par décade. */
const FREQUENCIES = Float32Array.from({ length: 31 }, (_, i) => 20 * 10 ** (i / 10));

class Player {
  queue = $state.raw<Queue>(EMPTY);
  playing = $state(false);
  position = $state(0);
  duration = $state(0);
  repeat = $state((localStorage.repeat as Repeat) ?? "off");
  shuffle = $state(localStorage.shuffle === "true");
  volume = $state(Number(localStorage.volume ?? 0.8));
  muted = $state(false);
  /** Le mix prolonge la file sans fin. */
  mixing = $state(false);
  /** Secondes de fondu entre deux titres, 0 pour aucun. */
  fade = $state(Number(localStorage.fade ?? 0));
  normalize = $state(localStorage.normalize !== "false");
  /** Décibels par bande de `BANDS`. */
  equalizer = $state.raw<number[]>(JSON.parse(localStorage.equalizer ?? "null") ?? PRESETS.Plat);
  /** Heure d'arrêt en millisecondes, ou la fin du titre en cours. */
  sleep = $state<number | "end" | null>(null);
  sleepMinutes = $state(0);

  current = $derived(library.byId.get(this.queue.entries[this.queue.index]?.id));

  #context = new AudioContext({ latencyHint: "balanced" });
  #master = this.#context.createGain();
  #head = this.#context.createGain();
  #filters = this.#bands();
  /** Mêmes filtres, jamais branchés : leur réponse se calcule sans attendre la fin d'un lissage. */
  #model = this.#bands();
  #deck = new Deck(this.#context, this.#head);
  /** La platine du titre qui s'efface pendant un fondu. */
  #other = new Deck(this.#context, this.#head);
  #version = 0;
  /** Pour les effets : placé avant le volume, il voit la musique même quand elle joue bas. */
  #analyser = new AnalyserNode(this.#context, { fftSize: 1024 });
  /** Les six premières bandes : en dessous de 280 Hz. */
  #bass = new Uint8Array(6);
  #usual = 0;
  #pulse = 0;
  #heard = 0;

  constructor() {
    [...this.#filters, this.#master, this.#context.destination].reduce<AudioNode>((from, to) => from.connect(to), this.#head);
    this.#filters.at(-1)!.connect(this.#analyser);
    this.#context.suspend();
    for (const deck of [this.#deck, this.#other]) this.#listen(deck);
    this.#applyVolume();
    this.setEqualizer(this.equalizer);
    // La mesure d'un titre peut arriver pendant qu'il joue.
    $effect.root(() => {
      $effect(() => this.#deck.setLevel(this.#level()));
      $effect(() => {
        navigator.mediaSession.playbackState = this.playing ? "playing" : "paused";
      });
    });

    const { mediaSession } = navigator;
    mediaSession.setActionHandler("play", () => this.toggle());
    mediaSession.setActionHandler("pause", () => this.toggle());
    mediaSession.setActionHandler("nexttrack", () => this.next());
    mediaSession.setActionHandler("previoustrack", () => this.previous());
  }

  #bands() {
    return BANDS.map(
      (frequency, i) =>
        new BiquadFilterNode(this.#context, {
          type: i === 0 ? "lowshelf" : i === BANDS.length - 1 ? "highshelf" : "peaking",
          frequency,
          Q: Math.SQRT2, // une octave par bande
        }),
    );
  }

  /**
   * Volume à retirer avant l'égaliseur pour que rien ne sature.
   * Les bandes voisines s'additionnent : +6, +5 et +4 dB donnent près de +9 dB, pas +6.
   */
  #headroom(gains: number[]): number {
    const total = new Float32Array(FREQUENCIES.length).fill(1);
    const response = new Float32Array(FREQUENCIES.length);
    this.#model.forEach((filter, i) => {
      filter.gain.value = gains[i];
      filter.getFrequencyResponse(FREQUENCIES, response, new Float32Array(FREQUENCIES.length));
      response.forEach((factor, j) => (total[j] *= factor));
    });
    return 1 / Math.max(1, ...total);
  }

  /** Pendant un fondu, seule la platine du nouveau titre compte. */
  #listen(deck: Deck) {
    const { audio } = deck;
    const on = (event: string, action: () => void) =>
      audio.addEventListener(event, () => {
        if (deck === this.#deck) action();
      });
    on("play", () => (this.playing = true));
    on("pause", () => {
      if (!audio.ended) this.#silence();
    });
    on("durationchange", () => {
      if (Number.isFinite(audio.duration)) this.duration = audio.duration;
    });
    on("timeupdate", () => {
      this.position = audio.currentTime;
      this.#count();
      this.#doze();
      this.#blend();
    });
    on("ended", () => this.#finish());
    // On s'arrête au lieu de passer au suivant : une file entière illisible bouclerait sans fin.
    on("error", () => {
      this.#silence();
      if (this.current) notify(`Lecture impossible : ${this.current.title}`);
    });
  }

  play(tracks: Track[], at: number) {
    this.mixing = false;
    this.queue = start(tracks.map((t) => t.id), at, this.shuffle);
    this.#load();
  }

  playShuffled(tracks: Track[]) {
    if (!this.shuffle) this.toggleShuffle();
    this.play(tracks, Math.floor(Math.random() * tracks.length));
  }

  /** Une file qui ne finit jamais, tirée des favoris, des habitudes et des titres oubliés. */
  playMix() {
    this.mixing = true;
    this.queue = EMPTY;
    this.#refill();
    this.#load();
  }

  /** Le titre d'avant ou d'après dans la file. */
  neighbour(by: 1 | -1): { index: number; track: Track } | undefined {
    const index = step(this.queue, by, this.repeat);
    const track = index === null || index === this.queue.index ? undefined : library.byId.get(this.queue.entries[index].id);
    return track && { index: index!, track };
  }

  jump(index: number, fade = 0) {
    this.queue = { ...this.queue, index };
    this.#refill();
    this.#load(true, fade);
  }

  toggle() {
    if (!this.current) return;
    if (this.#deck.audio.paused) return this.#resume();
    this.#settle();
    this.#deck.audio.pause();
  }

  next() {
    const index = step(this.queue, 1, this.repeat);
    if (index !== null) return this.jump(index);
    this.#deck.audio.pause();
    this.#silence();
    this.seek(0);
  }

  previous() {
    const index = this.position > 3 ? null : step(this.queue, -1, this.repeat);
    if (index === null) this.seek(0);
    else this.jump(index);
  }

  seek(seconds: number) {
    this.#settle();
    this.#deck.audio.currentTime = seconds;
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
    const { counted } = this.#deck;
    this.#version++;
    this.#load(playing);
    this.#deck.counted = counted;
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

  setFade(seconds: number) {
    this.fade = seconds;
    localStorage.fade = seconds;
  }

  setNormalize(on: boolean) {
    this.normalize = on;
    localStorage.normalize = on;
  }

  setEqualizer(gains: number[]) {
    this.equalizer = gains;
    localStorage.equalizer = JSON.stringify(gains);
    this.#filters.forEach((filter, i) => this.#ease(filter.gain, gains[i]));
    this.#ease(this.#head.gain, this.#headroom(gains));
  }

  /** `minutes`, la fin du titre, ou `null` pour annuler. */
  setSleep(after: number | "end" | null) {
    this.sleep = typeof after === "number" ? Date.now() + after * 60_000 : after;
    this.sleepMinutes = typeof after === "number" ? after : 0;
    this.#applyVolume();
  }

  /** Change sans craquement. Sortie fermée, rien ne s'entend : on y va directement. */
  #ease(param: AudioParam, value: number) {
    param.cancelScheduledValues(0);
    if (this.#context.state === "running") param.setTargetAtTime(value, this.#context.currentTime, 0.02);
    else param.value = value;
  }

  // L'oreille perçoit le volume de façon non linéaire : au carré, le curseur paraît régulier.
  #applyVolume() {
    const left = typeof this.sleep === "number" ? (this.sleep - Date.now()) / 1000 : DOZE;
    this.#ease(this.#master.gain, this.muted ? 0 : (this.volume * Math.max(0, Math.min(1, left / DOZE))) ** 2);
  }

  #level() {
    return this.normalize && this.current ? levelOf(library.soundOf(this.current)) : 1;
  }

  /** Coup de basse, de 0 à 1 : l'écart avec leur niveau récent. À lire à chaque image. */
  beat(): number {
    this.#analyser.getByteFrequencyData(this.#bass);
    const bass = this.#bass.reduce((sum, value) => sum + value, 0) / (this.#bass.length * 255);
    // En secondes, pas en images : l'effet est le même à 60 et à 240 Hz.
    const step = Math.min(0.1, (performance.now() - this.#heard) / 1000);
    this.#heard = performance.now();
    this.#usual += (bass - this.#usual) * (1 - Math.exp(-3.6 * step));
    this.#pulse = Math.max(this.#pulse * Math.exp(-10 * step), Math.min(1, Math.max(0, bass - this.#usual) * 5));
    return this.#pulse;
  }

  /** Un titre entre dans l'historique après 30 s d'écoute réelle, ou la moitié s'il est court. */
  #count() {
    if (this.#deck.counted || !this.current) return;
    if (this.#deck.heard() < Math.min(30, this.duration / 2)) return;
    this.#deck.counted = true;
    library.recordPlay(this.current);
  }

  // Sur `timeupdate` et non une horloge : une fenêtre cachée ralentit les horloges, pas la lecture.
  #doze() {
    if (typeof this.sleep !== "number") return;
    const left = (this.sleep - Date.now()) / 1000;
    this.sleepMinutes = Math.max(1, Math.ceil(left / 60));
    if (left < DOZE) this.#applyVolume();
    if (left > 0) return;
    this.#settle();
    this.#deck.audio.pause();
    this.setSleep(null);
  }

  /** Lance le titre suivant pendant que celui-ci s'efface. */
  #blend() {
    if (!this.fade || !this.playing || this.repeat === "one" || this.sleep === "end") return;
    const index = step(this.queue, 1, this.repeat);
    const next = index === null ? undefined : library.byId.get(this.queue.entries[index].id);
    if (index === null || !next) return;
    // Un titre court garde au moins un tiers sans fondu.
    const fade = Math.min(this.fade, this.duration / 3, next.durationMs / 3000);
    const left = this.duration - this.position;
    if (left <= fade && left > 0.1) this.jump(index, left);
  }

  #finish() {
    if (this.sleep === "end") {
      this.setSleep(null);
      const index = step(this.queue, 1, this.repeat);
      if (index !== null) this.queue = { ...this.queue, index };
      this.#load(false);
      this.#silence();
    } else if (this.repeat === "one") this.#load();
    else this.next();
  }

  #refill() {
    if (!this.mixing) return;
    const { entries, index } = this.queue;
    const missing = AHEAD + 1 - (entries.length - Math.max(index, 0));
    const ids = pickMix(library.tracks, entries.map((e) => e.id), missing, Date.now() / 1000);
    this.queue = ids.reduce((queue, id) => add(queue, id, "end"), this.queue);
  }

  #load(autoplay = true, fade = 0) {
    const track = this.current;
    if (!track) return;
    if (fade) {
      this.#deck.glide(false, fade);
      [this.#deck, this.#other] = [this.#other, this.#deck];
      this.#deck.glide(true, fade);
    } else this.#settle();
    this.position = 0;
    this.duration = track.durationMs / 1000;
    library.wanted = track.id;
    this.#deck.counted = false;
    this.#deck.setLevel(this.#level(), true);
    // Le numéro change l'adresse : le navigateur ne mélange pas l'ancien fichier et le nouveau.
    this.#deck.audio.src = `${convertFileSrc(track.path)}?v=${this.#version}`;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: track.cover ? [{ src: convertFileSrc(track.cover) }] : [],
    });
    if (autoplay) this.#resume();
  }

  /** Coupe court à un fondu : seul le titre en cours reste, à plein volume. */
  #settle() {
    this.#other.audio.pause();
    this.#deck.full();
  }

  #resume() {
    // Minuterie arrivée à terme pendant une pause : elle ne doit pas couper la reprise.
    if (typeof this.sleep === "number" && this.sleep <= Date.now()) this.setSleep(null);
    this.#context.resume();
    // AbortError : un autre titre a été lancé avant la fin du chargement. Les vraies erreurs passent par « error ».
    this.#deck.audio.play().catch(() => {});
  }

  /** Sortie audio fermée hors lecture : ouverte, elle empêcherait le PC de se mettre en veille. */
  #silence() {
    this.playing = false;
    this.#context.suspend();
  }

  #stop() {
    const { audio } = this.#deck;
    this.#settle();
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    this.#silence();
    this.mixing = false;
    this.position = this.duration = 0;
    navigator.mediaSession.metadata = null;
  }
}

export const player = new Player();
