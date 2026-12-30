/**
 * Programmes de la carte graphique. Chaque particule calcule elle-même sa place à partir de son numéro et du temps :
 * le processeur n'envoie que l'heure, quel que soit leur nombre. Unités : pixels de la page et secondes.
 */

const HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 view;
uniform float time;
/** Centre, largeur, hauteur. */
uniform vec4 box;
const float TAU = 6.2831853;
`;

const VERTEX = `${HEAD}
out vec4 tint;
float rand(int i, int k) {
  uint s = uint(i) * 1664525u + uint(k) * 1013904223u + 12345u;
  s = ((s >> ((s >> 28) + 4u)) ^ s) * 277803737u;
  return float((s >> 22) ^ s) / 4294967295.0;
}
float slowIn(float p) { return p * p * p; }
float slowOut(float p) { return 1.0 - pow(1.0 - p, 3.0); }
float ease(float p) { return p * p * (3.0 - 2.0 * p); }
/** Dépasse un peu la cible puis revient. */
float spring(float p) { float q = p - 1.0; return 1.0 + 2.4 * q * q * q + 1.4 * q * q; }
float span(float from, float length) { return clamp((time - from) / length, 0.0, 1.0); }
vec3 ember(float c) { return c < 0.3 ? vec3(0.98, 0.976, 0.96) : c < 0.5 ? vec3(0.92, 0.81, 0.81) : c < 0.75 ? vec3(0.91, 0.6, 0.49) : vec3(0.85, 0.47, 0.34); }
vec2 corner() { return vec2(gl_VertexID & 1, gl_VertexID >> 1); }
void put(vec2 at) { gl_Position = vec4(at / view * vec2(2, -2) + vec2(-1, 1), 0, 1); }
void nowhere() { gl_Position = vec4(2, 2, 2, 1); tint = vec4(0); }
/** Point de l'espace vu de face, à 1000 pixels : position à l'écran et échelle. */
vec3 see(vec3 p, vec2 eye) { float k = 1000.0 / max(80.0, 1000.0 - p.z); return vec3(eye + p.xy * k, k); }
/** Trait de \`b\` à \`a\`, large de \`width\` : la traînée d'une particule en mouvement. */
void streak(vec2 a, vec2 b, float width) {
  vec2 v = a - b;
  float l = length(v);
  vec2 d = l > 0.01 ? v / l : vec2(1, 0), c = corner();
  put(mix(b - d * width * 0.5, a + d * width * 0.5, c.x) + vec2(-d.y, d.x) * width * (c.y - 0.5));
}
`;

const PLAIN = `${HEAD}
in vec4 tint;
out vec4 color;
void main() { color = tint; }`;

/** Une image en morceaux : elle ondule, part en spirale vers le centre (`landing` 0), ou en jaillit et se pose (1). */
const cells = [`${VERTEX}
uniform vec2 grid;
uniform float gather;
uniform float landing;
/** Où l'aspiration emmène l'image, depuis son centre. */
uniform vec2 goal;
out vec2 uv;
void main() {
  int i = gl_InstanceID;
  vec2 cell = vec2(i % int(grid.x), i / int(grid.x));
  vec2 pitch = box.zw / grid, home = (cell + 0.5) * pitch - box.zw * 0.5;
  float r = length(home), a = atan(home.y, home.x), d = 2.0 * r / length(box.zw), c = rand(i, 1);
  float size, tilt, z, hot;
  vec2 eye = box.xy;
  if (landing < 0.5) {
    float p = span(gather - 0.62 + 0.15 * d + 0.05 * c, 0.42);
    float wave = smoothstep(0.0, 0.22, time - 0.12 * d) * (1.0 - p);
    r *= 1.0 - slowIn(p);
    a += 3.0 * p * p;
    z = 34.0 * wave * sin(d * 12.0 - time * 19.0);
    size = mix(1.0, 0.74, wave) * (1.0 - 0.62 * p);
    tilt = 1.15 * ease(p);
    hot = p * p;
    eye += goal * p * p;
    tint = vec4(length(goal) > 0.0 ? 1.0 - smoothstep(0.9, 1.0, p) : 1.0);
  } else {
    float t = time - gather, p = clamp((t - 0.05 * c) / (0.48 + 0.14 * c), 0.0, 1.0);
    r *= spring(p);
    a -= 1.2 * (1.0 - p) * (1.0 - p);
    z = 46.0 * sin(d * 12.0 - t * 17.0) * exp(-5.0 * t) * p * (1.0 - smoothstep(0.45, 0.66, t));
    size = 0.3 + 0.7 * p;
    tilt = 1.15 * pow(1.0 - p, 3.0);
    hot = pow(1.0 - p, 2.0);
    tint = vec4(1);
  }
  vec2 q = vec2(cos(a), sin(a)) * r;
  vec3 s = see(vec3(q.x, q.y * cos(tilt), q.y * sin(tilt) + z), eye);
  // Un demi-pixel de plus : pas de couture entre deux morceaux posés.
  vec2 side = pitch * size * s.z, full = side + 0.5;
  put(s.xy + (corner() - 0.5) * full);
  uv = (cell + 0.5 + (corner() - 0.5) * full / side) / grid;
  tint.rgb = hot * vec3(1.0, 0.62, 0.42);
}`, `${HEAD}
uniform sampler2D image;
in vec4 tint;
in vec2 uv;
out vec4 color;
void main() { color = vec4(texture(image, uv).rgb + tint.rgb, 1) * tint.a; }`];

/** Une pochette qui flotte sur l'orbite, se courbe en ruban et s'enroule jusqu'au centre. */
const ribbon = [`${VERTEX}
uniform float rank;
uniform float count;
uniform float side;
uniform float orbit;
uniform float gather;
out vec2 uv;
out float heat;
void main() {
  float u = float(gl_VertexID >> 1) / 32.0, v = float(gl_VertexID & 1);
  uv = vec2(u, v);
  float shown = spring(span(0.045 * rank, 0.34));
  float q = span(0.36 + 0.02 * rank + 0.14 * u, gather - 0.5 - 0.02 * count);
  float turn = rank / count * TAU + 0.5 * time + 6.5 * q * q;
  float ring = orbit * (1.0 - slowIn(q)) * (0.6 + 0.4 * shown), bent = smoothstep(0.0, 0.3, q);
  float height = (v - 0.5) * side * shown * (1.0 - 0.8 * q);
  vec3 card = vec3(cos(turn) * ring + (u - 0.5) * side * shown, height, sin(turn) * ring);
  float bow = turn + (u - 0.5) * side / max(ring, side * 0.3);
  vec3 p = mix(card, vec3(cos(bow) * ring, height, sin(bow) * ring), bent);
  // L'orbite est vue d'un peu au-dessus.
  float lean = 0.42;
  p = vec3(p.x, p.y + p.z * sin(lean), p.z * cos(lean));
  put(see(p, box.xy).xy);
  heat = q * q;
  tint = vec4(min(1.0, shown) * (1.0 - smoothstep(0.95, 1.0, q)));
}`, `${HEAD}
uniform sampler2D image;
uniform float side;
in vec4 tint;
in vec2 uv;
in float heat;
out vec4 color;
void main() {
  vec2 e = min(uv, 1.0 - uv) * side;
  float edge = 1.0 - smoothstep(1.0, 4.0, min(e.x, e.y));
  vec3 c = mix(texture(image, uv).rgb, vec3(1.0, 0.66, 0.48), max(edge, 0.55 * heat)) + heat * vec3(0.5, 0.25, 0.12);
  color = vec4(c, 1) * tint.a;
}`];

/** Lumière ajoutée à la page : noyau, halo, rayons, et une onde de choc qui sépare les couleurs. */
const light = [`${VERTEX}
uniform float extent;
out vec2 from;
void main() { from = (corner() - 0.5) * 2.0 * extent; put(box.xy + from); }`, `${HEAD}
uniform float extent;
uniform vec2 core;
uniform vec2 halo;
uniform vec3 ring;
uniform float rays;
in vec2 from;
out vec4 color;
void main() {
  float r = length(from), a = atan(from.y, from.x);
  vec3 c = vec3(1.0, 0.96, 0.9) * core.y * exp(-2.5 * r * r / (core.x * core.x + 1.0));
  c += vec3(0.91, 0.52, 0.36) * halo.y * exp(-3.0 * r / (halo.x + 1.0));
  vec3 e = (r - ring.x * vec3(0.965, 1.0, 1.035)) / (ring.y + 1.0);
  c += exp(-e * e) * ring.z;
  if (rays > 0.0) {
    float beam = sin(a * 7.0 + 1.7 * sin(a * 3.0 + time * 0.5) + time * 0.6) * sin(a * 11.0 - time * 0.4);
    c += vec3(0.95, 0.62, 0.45) * rays * smoothstep(0.0, 0.9, beam) * exp(-3.4 * r / extent);
  }
  c *= 1.0 - smoothstep(0.8, 1.0, r / extent);
  // Un grain invisible casse les bandes d'un dégradé sombre.
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0 * step(0.004, c.r);
  color = vec4(max(c, 0.0), 0);
}`];

/** Traits qui fusent depuis le centre, ou s'y engouffrent (`inward`). */
const sparks = [`${VERTEX}
uniform float start;
uniform float life;
uniform float reach;
uniform float inward;
float far(float t, float c, float speed) {
  if (inward > 0.5) return reach * (0.35 + 0.65 * speed) * (1.0 - slowIn(clamp((t - start - 0.55 * c * life) / (0.45 * life), 0.0, 1.0)));
  return reach * speed * slowOut(clamp((t - start) / life, 0.0, 1.0));
}
void main() {
  int i = gl_InstanceID;
  float c = rand(i, 1), speed = 0.25 + 0.75 * rand(i, 2), a = rand(i, 3) * TAU;
  float p = inward > 0.5 ? span(start + 0.55 * c * life, 0.45 * life) : span(start, life);
  if (p <= 0.0 || p >= 1.0) { nowhere(); return; }
  vec2 d = vec2(cos(a), sin(a));
  float now = far(time, c, speed), old = far(time - 0.05, c, speed);
  float force = inward > 0.5 ? smoothstep(0.0, 0.3, p) : 1.0 - slowIn(p);
  streak(box.xy + d * now, box.xy + d * old, 1.5 + 2.5 * rand(i, 4));
  tint = vec4(ember(rand(i, 5)), 0.6) * force;
}`, PLAIN];

/** Dessin en pixels : les particules jaillissent, le forment, puis s'en vont. `shape` est sa grille. */
const shape = [`${VERTEX}
uniform sampler2D image;
uniform vec2 grid;
/** D'où jaillissent les particules, et jusqu'où. */
uniform vec2 origin;
uniform float spread;
/** 0 : cœur, qui bat deux fois puis s'éteint comme un téléviseur. 1 : logo, qui va se ranger dans \`goal\`. */
uniform float mode;
uniform vec4 goal;
void main() {
  int i = gl_InstanceID, side = mode < 0.5 ? 4 : 3;
  ivec2 fine = ivec2(i % (int(grid.x) * side), i / (int(grid.x) * side));
  if (texelFetch(image, fine / side, 0).r < 0.5) { nowhere(); return; }
  float c = rand(i, 1), a = rand(i, 2) * TAU, far = spread * (0.3 + 0.7 * rand(i, 3));
  vec2 bit = (vec2(fine) + 0.5) / (grid * float(side)) - 0.5;
  vec2 burst = origin + vec2(cos(a), sin(a)) * far * slowOut(span(0.0, 0.32));
  float join = spring(span(0.2 + 0.14 * c, 0.44)), pixel = box.z / (grid.x * float(side));
  vec3 color = ember(rand(i, 4));
  if (mode < 0.5) {
    float beat = 1.0 + 0.22 * sin(3.1416 * span(0.68, 0.16)) + 0.3 * sin(3.1416 * span(0.92, 0.2));
    float flatten = slowIn(span(1.2, 0.2)), close = slowIn(span(1.4, 0.16));
    vec2 scale = beat * vec2((1.0 + 0.9 * flatten) * (1.0 - close), 1.0 - 0.985 * flatten);
    vec2 at = mix(burst, box.xy + bit * box.zw * scale, join);
    streak(at, at, pixel * mix(1.0, 1.15 * beat * (1.0 + 0.9 * flatten), join) * (1.0 - 0.5 * flatten));
    tint = vec4(mix(color, mix(vec3(0.88, 0.45, 0.32), vec3(1), max(flatten, beat - 1.0)), clamp(join, 0.0, 1.0)), 1) * (1.0 - close);
  } else {
    float move = ease(span(1.05 + 0.12 * (bit.x + 0.5), 0.36));
    vec2 at = mix(mix(burst, box.xy + bit * box.zw, join), goal.xy + bit * goal.zw, move);
    float size = mix(pixel, goal.z / (grid.x * float(side)), move) + 0.35;
    put(at + (corner() - 0.5) * size);
    tint = vec4(mix(color, vec3(0.98, 0.976, 0.96), smoothstep(0.6, 0.85, time)), 1);
  }
}`, PLAIN];

/** Trame de points soulevée par une onde qui traverse la page. */
const wave = [`${VERTEX}
uniform vec2 origin;
uniform float front;
uniform float force;
uniform float pitch;
void main() {
  int columns = int(ceil(box.z / pitch));
  vec2 at = box.xy - box.zw * 0.5 + (vec2(gl_InstanceID % columns, gl_InstanceID / columns) + 0.5) * pitch;
  vec2 v = at - origin;
  float r = length(v) + 0.01, gap = front - r;
  float crest = force * (gap > 0.0 ? exp(-gap / 95.0) : exp(-gap * gap / 900.0));
  if (crest < 0.05) { nowhere(); return; }
  vec3 s = see(vec3(at + v / r * 16.0 * crest - box.xy, 60.0 * crest), box.xy);
  put(s.xy + (corner() - 0.5) * pitch * 0.92 * crest * s.z);
  tint = vec4(mix(vec3(0.85, 0.47, 0.34), vec3(0.98, 0.93, 0.89), crest * crest), 1) * min(1.0, 1.3 * crest);
}`, PLAIN];

/** La pochette devient une nappe de points qui ondule. \`turn\` : l'onde qui apporte l'image suivante. */
const field = [`${VERTEX}
uniform sampler2D before;
uniform sampler2D after;
uniform float turn;
uniform float lift;
uniform float beat;
uniform float pitch;
void main() {
  int columns = int(ceil(view.x / pitch)) + 8;
  vec2 at = (vec2(gl_InstanceID % columns, gl_InstanceID / columns) - 3.5) * pitch, rel = at - view * 0.5;
  float r = length(rel) / length(view * 0.5), gap = turn * 1.35 - r;
  vec2 uv = clamp(at / view, 0.0, 1.0);
  vec3 c = mix(textureLod(before, uv, 0.0).rgb, textureLod(after, uv, 0.0).rgb, smoothstep(0.0, 0.12, gap));
  float crest = turn > 0.0 && turn < 1.0 ? exp(-gap * gap / 0.006) : 0.0;
  float swell = sin(rel.x * 0.0051 + time) + sin(rel.y * 0.0087 - time * 1.27) + 0.9 * sin(r * 9.0 - time * 2.1);
  float z = lift * swell * (20.0 + 46.0 * beat) + 80.0 * crest;
  vec3 s = see(vec3(rel, z), view * 0.5);
  float bright = dot(c, vec3(0.3, 0.59, 0.11));
  float size = pitch * mix(1.08, clamp(0.24 + 0.5 * sqrt(bright) + 0.004 * z, 0.12, 1.0), lift) * s.z;
  put(s.xy + (corner() - 0.5) * size);
  tint = vec4(c * mix(1.0, 0.5 + 0.004 * z + 0.25 * beat, lift) + crest * vec3(0.34, 0.17, 0.1), 1);
}`, PLAIN];

/** Étoiles qui filent vers l'écran. \`travel\` : le chemin déjà parcouru. */
const stars = [`${VERTEX}
uniform float travel;
uniform float speed;
uniform float force;
void main() {
  int i = gl_InstanceID;
  vec2 way = (vec2(rand(i, 1), rand(i, 2)) - 0.5) * 2.0;
  float deep = 0.03 + fract(rand(i, 3) - travel), reach = max(view.x, view.y) * 0.2;
  vec2 a = view * 0.5 + way / deep * reach, b = view * 0.5 + way / (deep + 0.012 + speed * 0.045) * reach;
  streak(a, b, min(7.0, 1.2 + 1.3 / (deep + 0.15)));
  tint = vec4(ember(rand(i, 4)), 1) * clamp((1.03 - deep) * 2.0, 0.0, 1.0) * force;
}`, PLAIN];

/** Anneaux autour de la pochette. \`front\` : 1 pour la moitié qui passe devant, -1 pour celle de derrière. */
const rings = [`${VERTEX}
uniform float spin;
uniform float beat;
uniform float front;
uniform float force;
vec3 place(float a, float radius, float tilt, float roll) {
  vec3 p = vec3(cos(a) * radius, sin(a) * radius * cos(tilt), sin(a) * radius * sin(tilt));
  return vec3(p.x * cos(roll) - p.y * sin(roll), p.x * sin(roll) + p.y * cos(roll), p.z);
}
void main() {
  int i = gl_InstanceID, k = i % 3;
  float n = float(k), c = rand(i, 1), wide = c * c * 0.09;
  float radius = max(box.z, box.w) * (0.76 + 0.065 * n + 0.6 * wide + 0.05 * beat);
  float a = rand(i, 2) * TAU + spin * (1.0 - 0.24 * n) * (k == 1 ? -1.0 : 1.0);
  float tilt = 1.3 - 0.1 * n, roll = -0.3 + 0.42 * n;
  vec3 p = place(a, radius, tilt, roll);
  if (p.z * front < 0.0) { nowhere(); return; }
  float tail = (0.05 + 0.16 * rand(i, 3)) * (k == 1 ? -1.0 : 1.0);
  vec3 s = see(p, box.xy), o = see(place(a - tail, radius, tilt, roll), box.xy);
  streak(s.xy, o.xy, (1.0 + 1.6 * rand(i, 4)) * s.z);
  float near = 0.55 + 0.45 * p.z / radius;
  tint = vec4(ember(rand(i, 5)), 0.35) * near * (0.35 + 0.65 * rand(i, 6) + 0.5 * beat) * force;
}`, PLAIN];

export const SHADERS = { cells, ribbon, light, sparks, shape, wave, field, stars, rings } as const;
export type Shader = keyof typeof SHADERS;
