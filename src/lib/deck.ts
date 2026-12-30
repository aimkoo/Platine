import { fadeCurve } from "./sound.ts";

/** Une platine : un fichier en lecture, son volume propre et son fondu. Il en faut deux pour enchaîner. */
export class Deck {
  readonly audio = new Audio();
  /** Ce passage est déjà entré dans l'historique. */
  counted = false;
  #level: GainNode;
  #fade: GainNode;

  constructor(context: AudioContext, output: AudioNode) {
    // Sans CORS, le navigateur rendrait muet un son qui passe par ses filtres.
    this.audio.crossOrigin = "anonymous";
    this.#level = context.createGain();
    this.#fade = context.createGain();
    context.createMediaElementSource(this.audio).connect(this.#level).connect(this.#fade).connect(output);
  }

  /** Volume propre au titre, voir `levelOf`. `now` : un nouveau titre commence, rien à lisser. */
  setLevel(value: number, now = false) {
    const { gain, context } = this.#level;
    gain.cancelScheduledValues(0);
    if (now) gain.value = value;
    else gain.setTargetAtTime(value, context.currentTime, 0.3);
  }

  /** Monte ou descend en `seconds` secondes, sur l'horloge audio : une fenêtre cachée ne ralentit pas le fondu. */
  glide(rising: boolean, seconds: number) {
    const { gain, context } = this.#fade;
    gain.cancelScheduledValues(0);
    gain.setValueCurveAtTime(fadeCurve(rising), context.currentTime, seconds);
  }

  /** Annule un fondu en cours. */
  full() {
    const { gain } = this.#fade;
    gain.cancelScheduledValues(0);
    gain.value = 1;
  }

  /** Secondes vraiment entendues, sauts exclus. */
  heard(): number {
    const { played } = this.audio;
    let seconds = 0;
    for (let i = 0; i < played.length; i++) seconds += played.end(i) - played.start(i);
    return seconds;
  }
}
