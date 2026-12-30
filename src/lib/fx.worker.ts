/**
 * Dessine les effets, hors du fil de la page : un calcul de l'app ne peut pas les faire saccader.
 * Reçoit des ordres de fx.ts, et rend les moments où la page doit changer.
 */
import { SHADERS, type Shader } from "./shaders.ts";

type Value = number | number[];
type Data = Record<string, any>;
export type Order =
  | { do: "surface"; surface: string; canvas: OffscreenCanvas }
  | { do: "size"; surface: string; width: number; height: number; scale: number }
  | { do: "run"; surface: string; id: number; effect: keyof typeof EFFECTS; data: Data }
  | { do: "set"; id: number; data: Data }
  | { do: "stop"; id: number }
  | { do: "sleep"; on: boolean };
export type News = { id: number; at: "start" | "middle" | "end" } | { idle: string; last: number } | { lost: string } | { back: string };

const page = self as unknown as { postMessage(news: News): void; onmessage: ((event: MessageEvent<Order>) => void) | null };

const clamp = (p: number) => Math.max(0, Math.min(1, p));
const slowIn = (p: number) => p ** 3;
const slowOut = (p: number) => 1 - (1 - p) ** 3;
const span = (t: number, from: number, length: number) => clamp((t - from) / length);

class Program {
  #gl: WebGL2RenderingContext;
  #program: WebGLProgram;
  #uniforms: Map<string, [WebGLUniformLocation, number]> | undefined;

  constructor(gl: WebGL2RenderingContext, name: Shader) {
    this.#gl = gl;
    this.#program = gl.createProgram();
    SHADERS[name].forEach((source, i) => {
      const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.#program, shader);
    });
    // Le résultat n'est lu qu'au premier usage : d'ici là, tous se compilent en même temps.
    gl.linkProgram(this.#program);
  }

  use(values: Record<string, Value>) {
    const gl = this.#gl;
    if (!this.#uniforms) {
      if (!gl.getProgramParameter(this.#program, gl.LINK_STATUS) && !gl.isContextLost())
        throw new Error([...gl.getAttachedShaders(this.#program)!.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(this.#program)].join("\n"));
      const count = gl.getProgramParameter(this.#program, gl.ACTIVE_UNIFORMS) ?? 0;
      this.#uniforms = new Map(
        Array.from({ length: count }, (_, i) => gl.getActiveUniform(this.#program, i)!).map(({ name, type }) => [name, [gl.getUniformLocation(this.#program, name)!, type]]),
      );
    }
    gl.useProgram(this.#program);
    for (const [name, value] of Object.entries(values)) {
      const [place, type] = this.#uniforms.get(name) ?? [];
      if (!place) continue;
      if (type === gl.SAMPLER_2D) gl.uniform1i(place, value as number);
      else if (typeof value === "number") gl.uniform1f(place, value);
      else gl[`uniform${value.length as 2 | 3 | 4}fv`](place, value);
    }
  }
}

/** Rend `false` une fois fini, ou « still » si l'image ne changera plus sans nouvel ordre. */
type Draw = (t: number, step: number) => boolean | "still";
interface Effect { id: number; data: Data; draw: Draw; t: number; textures: WebGLTexture[] }

let asleep = false;

class Surface {
  running = new Map<number, Effect>();
  /** Dernier effet demandé. */
  last = 0;
  width = 1;
  height = 1;
  #gl: WebGL2RenderingContext;
  #programs = new Map<Shader, Program>();
  #looping = false;
  #last = 0;
  #name: string;

  constructor(canvas: OffscreenCanvas, name: string) {
    this.#name = name;
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("pas de carte graphique");
    this.#gl = gl;
    // Mise en veille ou nouveau pilote : la carte graphique oublie tout, puis revient.
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.running.clear();
      page.postMessage({ lost: name });
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.#prepare();
      page.postMessage({ back: name });
    });
    this.#prepare();
  }

  #prepare() {
    const gl = this.#gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const shader of this.#name === "top" ? (["cells", "ribbon", "light", "sparks", "shape", "wave", "rings"] as const) : (["field", "stars", "light", "rings"] as const))
      this.#programs.set(shader, new Program(gl, shader));
  }

  resize(width: number, height: number, scale: number) {
    [this.width, this.height] = [width, height];
    const { canvas } = this.#gl;
    const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    if (canvas.width === w && canvas.height === h) return;
    Object.assign(canvas, { width: w, height: h });
    this.#gl.viewport(0, 0, w, h);
    this.wake();
  }

  wake() {
    if (this.#looping || asleep) return;
    this.#looping = true;
    this.#last = 0;
    requestAnimationFrame(this.#frame);
  }

  #frame = (now: number) => {
    if (asleep) return void (this.#looping = false);
    const gl = this.#gl;
    // Après une image en retard, l'effet reprend où il en était au lieu de sauter.
    const step = this.#last ? Math.min((now - this.#last) / 1000, 0.1) : 0;
    this.#last = now;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let moving = false;
    for (const effect of this.running.values()) {
      effect.t += step;
      const state = effect.draw(effect.t, step);
      if (state === false) this.stop(effect.id);
      else if (state === true) moving = true;
    }
    this.#looping = moving && this.running.size > 0;
    if (this.#looping) requestAnimationFrame(this.#frame);
    else if (!this.running.size) page.postMessage({ idle: this.#name, last: this.last });
  };

  run(id: number, name: keyof typeof EFFECTS, data: Data) {
    const effect: Effect = { id, data, draw: () => false, t: 0, textures: [] };
    effect.draw = EFFECTS[name](this, effect);
    this.running.set(id, effect);
    this.last = id;
    this.wake();
  }

  stop(id: number) {
    for (const texture of this.running.get(id)?.textures ?? []) this.#gl.deleteTexture(texture);
    this.running.delete(id);
    this.wake(); // même sans autre effet : il reste à effacer la toile
  }

  /** Une image, ou une grille de 0 et de 1. */
  texture(effect: Effect, source: ImageBitmap | { width: number; cells: Uint8Array<ArrayBuffer> }): WebGLTexture {
    const gl = this.#gl;
    const texture = gl.createTexture();
    effect.textures.push(texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const soft = source instanceof ImageBitmap;
    if (soft) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      source.close();
    } else {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, source.width, source.cells.length / source.width, 0, gl.RED, gl.UNSIGNED_BYTE, source.cells);
    }
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, soft ? gl.LINEAR : gl.NEAREST);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    return texture;
  }

  forget(effect: Effect, texture: WebGLTexture) {
    effect.textures = effect.textures.filter((t) => t !== texture);
    this.#gl.deleteTexture(texture);
  }

  /** `count` particules à quatre coins. `vertices` : une seule bande de points à la place. */
  draw(shader: Shader, count: number, values: Record<string, Value>, textures: WebGLTexture[] = [], vertices = 4) {
    const gl = this.#gl;
    textures.forEach((texture, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    this.#programs.get(shader)!.use({ view: [this.width, this.height], ...values });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, vertices, count);
  }

  /** Lumière autour d'un point. `core` et `halo` : rayon et force. `ring` : rayon, épaisseur, force. */
  light(box: number[], extent: number, time: number, { core = [0, 0], halo = [0, 0], ring = [0, 0, 0], rays = 0 }: { core?: number[]; halo?: number[]; ring?: number[]; rays?: number }) {
    if (core[1] + halo[1] + ring[2] + rays < 0.004) return;
    this.draw("light", 1, { box, extent, time, core, halo, ring, rays });
  }

  veil(strength: number) {
    this.#gl.clearColor(0.078 * strength, 0.078 * strength, 0.075 * strength, strength);
    this.#gl.clear(this.#gl.COLOR_BUFFER_BIT);
  }
}

/** Explosion : éclair, onde de choc et traînées. `t` depuis l'éclair. */
function burst(on: Surface, box: number[], t: number, reach: number, count: number) {
  if (t < 0 || t > 1) return;
  on.light(box, reach * 1.1, t, {
    core: [reach * (0.12 + 0.3 * slowOut(span(t, 0, 0.18))), 1.5 * (1 - span(t, 0, 0.26)) ** 2],
    halo: [reach * 0.5, 0.75 * (1 - span(t, 0, 0.6)) ** 2],
    ring: [reach * 0.98 * slowOut(span(t, 0, 0.75)), 5 + 20 * span(t, 0, 0.75), 0.55 * (1 - span(t, 0.05, 0.7)) ** 1.5],
  });
  on.draw("sparks", count, { box, time: t, start: 0, life: 0.95, reach, inward: 0 });
}

/** La nappe du plein écran et ses anneaux se dessinent sur deux surfaces, au même rythme. */
const scene = { box: [0, 0, 1, 1], clock: 0, spin: 0, beat: 0, force: 0 };

const EFFECTS = {
  /** Une pochette se défait en pixels, est aspirée au centre, puis explose en la suivante. Avec `cards`, d'autres pochettes sont aspirées aussi. */
  swap(on: Surface, effect: Effect): Draw {
    const { data, id } = effect;
    const before = on.texture(effect, data.before);
    const after = on.texture(effect, data.after);
    const cards = (data.cards as ImageBitmap[]).map((card) => on.texture(effect, card));
    const gather = cards.length ? 1.3 : 0.7;
    const said = new Set<string>();
    const say = (at: "start" | "middle" | "end") => void (said.has(at) || (said.add(at), page.postMessage({ id, at })));
    return (t) => {
      const { box, grid } = data;
      const size = Math.min(Math.max(box[2], box[3]), 900);
      const landed = t - gather;
      say("start");
      if (landed >= 0) say("middle");
      if (landed >= 0.72) say("end");
      const near = clamp(t / gather);
      on.light(box, size * 0.9, t, landed < 0 ? { halo: [size * 0.7, 0.5 * slowIn(near)] } : {});
      on.draw("cells", grid[0] * grid[1], { box, grid, gather, time: t, landing: landed < 0 ? 0 : 1, goal: [0, 0], image: 0 }, [landed < 0 ? before : after]);
      if (landed < 0) {
        on.draw("sparks", 260, { box, time: t, start: gather - 0.6, life: 0.6, reach: size, inward: 1 });
        // Les plus lointaines d'abord.
        const angle = (rank: number) => Math.sin((rank / cards.length) * 2 * Math.PI + 0.5 * t);
        const order = cards.map((_, rank) => rank).sort((a, b) => angle(a) - angle(b));
        for (const rank of order)
          on.draw("ribbon", 1, { box, time: t, rank, count: cards.length, side: size * 0.36, orbit: size * 0.82, gather, image: 0 }, [cards[rank]], 66);
        on.light(box, size * 0.7, t, { core: [size * 0.26 * slowIn(span(t, gather - 0.45, 0.45)), 1.3 * span(t, gather - 0.4, 0.35)] });
      }
      burst(on, box, landed, size * (cards.length ? 1.9 : 1.15), cards.length ? 700 : 320);
      // Deux images de plus : le temps que la page remontre la vraie pochette dessous.
      return landed < (cards.length ? 1 : 0.95);
    };
  },

  shock(on: Surface, { data }: Effect): Draw {
    return (t) => (burst(on, data.box, t, data.reach, 260), t < 1);
  },

  /** Une image se défait et file, en pixels, vers un autre endroit de la page. */
  absorb(on: Surface, effect: Effect): Draw {
    const { box, grid, goal, image } = effect.data;
    const texture = on.texture(effect, image);
    const end = [box[0] + goal[0], box[1] + goal[1], 60, 60];
    return (t) => {
      if (t < 0.75) on.draw("cells", grid[0] * grid[1], { box, grid, gather: 0.75, time: t, landing: 0, goal, image: 0 }, [texture]);
      burst(on, end, t - 0.68, 130, 60);
      return t < 1.7;
    };
  },

  heart(on: Surface, effect: Effect): Draw {
    const { box, origin, cells, width } = effect.data;
    const image = on.texture(effect, { cells, width });
    const grid = [width, cells.length / width];
    return (t) => {
      const alive = span(t, 0.55, 0.15) * (1 - span(t, 1.2, 0.2));
      const beat = Math.sin(Math.PI * span(t, 0.68, 0.16)) + 1.3 * Math.sin(Math.PI * span(t, 0.92, 0.2));
      on.light([...origin, 0, 0], 90, t, { core: [40, 0.9 * (1 - span(t, 0, 0.25))] });
      on.light(box, box[2] * 2.2, t, { halo: [box[2] * 1.1, alive * (0.32 + 0.3 * beat)], rays: alive * (0.3 + 0.35 * beat), ring: [box[2] * 2 * slowOut(span(t, 0.96, 0.5)), 6, 0.5 * (t > 0.96 ? 1 - span(t, 0.96, 0.5) : 0)] });
      on.draw("shape", grid[0] * grid[1] * 16, { box, origin, grid, spread: 95, mode: 0, goal: [0, 0, 0, 0], time: t, image: 0 }, [image]);
      return t < 1.6;
    };
  },

  /** Ouverture : tout explose du centre, se rassemble en logo, qui va se ranger à sa place. */
  intro(on: Surface, effect: Effect): Draw {
    const { goal, cells, width, id } = { ...effect.data, id: effect.id } as Data;
    const image = on.texture(effect, { cells, width });
    const grid = [width, cells.length / width];
    return (t) => {
      if (t === 0) page.postMessage({ id, at: "start" });
      const pixel = Math.min(18, on.width / 56);
      const box = [on.width / 2, on.height / 2, grid[0] * pixel, grid[1] * pixel];
      on.veil(1 - span(t, 1.05, 0.4));
      const alive = span(t, 0.55, 0.2) * (1 - span(t, 1.05, 0.25));
      on.light(box, box[2], t, { halo: [box[2] * 0.6, 0.35 * alive], rays: 0.3 * alive });
      burst(on, box, t, Math.hypot(on.width, on.height) * 0.55, 900);
      on.draw("shape", grid[0] * grid[1] * 9, { box, origin: box.slice(0, 2), grid, spread: Math.min(on.width, on.height) * 0.7, mode: 1, goal, time: t, image: 0 }, [image]);
      if (t < 1.55) return true;
      page.postMessage({ id, at: "end" });
      return false;
    };
  },

  /** Onde de points, de la souris jusqu'aux bords. */
  wave(on: Surface, { data }: Effect): Draw {
    const { box, origin, reach } = data;
    const pitch = 15;
    return (t) => {
      const p = span(t, 0, 0.56);
      const front = 30 + (reach + 260) * (0.35 * p + 0.65 * slowOut(p));
      on.draw("wave", Math.ceil(box[2] / pitch) * Math.ceil(box[3] / pitch), { box, origin, front, pitch, time: t, force: 0.9 * (1 - slowIn(p)) });
      return p < 1;
    };
  },

  /** Plein écran, derrière la pochette : nappe de points, étoiles, rayons et moitié arrière des anneaux. */
  field(on: Surface, effect: Effect): Draw {
    const { data } = effect;
    let after = on.texture(effect, data.image);
    let before = after;
    data.image = null;
    let turn = 0;
    let travel = 0;
    let energy = data.playing ? 1 : 0;
    Object.assign(scene, { spin: 0, force: 0 });
    return (t, step) => {
      if (data.image) {
        if (before !== after) on.forget(effect, before);
        before = after;
        after = on.texture(effect, data.image);
        data.image = null;
        turn = 0.0001;
      }
      if (turn) turn = Math.min(1, turn + step / 1.1);
      if (turn === 1) {
        on.forget(effect, before);
        before = after;
        turn = 0;
      }
      // En pause tout ralentit, puis s'arrête : plus rien à dessiner.
      energy += ((data.playing ? 1 : 0) - energy) * Math.min(1, step * 2.5);
      if (!data.playing && energy < 0.004) energy = 0;
      const beat = (scene.beat += ((data.beat ?? 0) * energy - scene.beat) * Math.min(1, step * 40));
      const lift = slowOut(span(t, 0.12, 1.1));
      scene.box = data.box;
      scene.clock += step * energy * (0.8 + 1.4 * beat);
      scene.spin += step * energy * (0.55 + 1.6 * beat);
      scene.force = span(t, 0.35, 0.8);
      const speed = energy * (0.12 + 1.1 * beat);
      travel = (travel + step * speed) % 1;
      const pitch = 12;
      on.draw("field", (Math.ceil(on.width / pitch) + 8) * (Math.ceil(on.height / pitch) + 8), { time: scene.clock, turn, lift, beat, pitch, before: 0, after: 1 }, [before, after]);
      on.draw("stars", 420, { travel, speed, force: 0.75 * scene.force * Math.min(1, 0.25 + energy) });
      const size = Math.max(data.box[2], data.box[3]);
      on.light(data.box, size * 1.9, scene.clock, { halo: [size * 0.9, scene.force * (0.22 + 0.4 * beat)], rays: scene.force * (0.16 + 0.5 * beat) });
      on.draw("rings", 1500, { box: data.box, spin: scene.spin, beat, front: -1, force: scene.force, time: scene.clock });
      return t < 1.3 || turn || energy || beat > 0.002 ? true : "still";
    };
  },

  /** Moitié des anneaux qui passe devant la pochette. */
  orbit(on: Surface, { data }: Effect): Draw {
    let spin = -1;
    let left = 1;
    return (t, step) => {
      if (data.leaving) left -= step / 0.22;
      if (left <= 0) return false;
      on.draw("rings", 1500, { box: scene.box, spin: scene.spin, beat: scene.beat, front: 1, force: scene.force * left, time: scene.clock });
      const still = t > 1.3 && !data.leaving && !data.playing && spin === scene.spin;
      spin = scene.spin;
      return still ? "still" : true;
    };
  },
} satisfies Record<string, (on: Surface, effect: Effect) => Draw>;

const surfaces = new Map<string, Surface>();

page.onmessage = ({ data: order }) => {
  if (order.do === "surface") {
    try {
      surfaces.set(order.surface, new Surface(order.canvas, order.surface));
    } catch {
      page.postMessage({ lost: order.surface });
    }
  } else if (order.do === "sleep") {
    asleep = order.on;
    for (const surface of surfaces.values()) surface.wake();
  } else if (order.do === "size") surfaces.get(order.surface)?.resize(order.width, order.height, order.scale);
  else if (order.do === "run") surfaces.get(order.surface)?.run(order.id, order.effect, order.data);
  else
    for (const surface of surfaces.values()) {
      const effect = surface.running.get(order.id);
      if (!effect) continue;
      if (order.do === "stop") surface.stop(order.id);
      else Object.assign(effect.data, order.data);
      surface.wake();
    }
};
