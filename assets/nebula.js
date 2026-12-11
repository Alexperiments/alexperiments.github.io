const pillarsWGSL = `// Orthographic outline of the published 3D model, with the print pedestal cropped.
// NASA’s Universe of Learning, Leah Hustak (STScI), Ralf Crawford (STScI).
// https://science.nasa.gov/3d-resources/pillars-of-creation/
fn pillarsShape(point: vec3f, silhouette: texture_2d<f32>, maskSampler: sampler) -> vec3f {
  let warp = warpField(point * vec3f(0.94, 1.13, 0.86) + vec3f(5.0), 3);
  let warped = point + 0.067 * warp;
  let uv = vec2f(warped.x - 0.10, 0.13 - warped.y) / 6.55 + 0.5;
  let outline = textureSampleLevel(silhouette, maskSampler, uv, 0.0).r * 0.8 - 0.4;
  let spine = mix(0.08, 0.26, smoothstep(-1.28, 1.18, warped.x)) + 0.10 * sin(warped.y * 2.45);
  let depth = warped.z - spine;
  let taper = mix(0.67, 0.36, smoothstep(-1.30, 1.64, warped.y));
  let mass = max(outline + abs(depth) * 0.14, abs(depth) - taper);
  let detail = billow(warped * 6.2 + vec3f(2.4), 3);
  let dustEdge = mix(mass, erodeDust(warped, mass), 0.18);

  let direction = normalize(vec2f(0.42, 1.63) - point.xy);
  let sampleUV = uv + vec2f(direction.x, -direction.y) * 0.008;
  let facingDistance = textureSampleLevel(silhouette, maskSampler, sampleUV, 0.0).r * 0.8 - 0.4;
  let facing = smoothstep(-0.006, 0.044, facingDistance - outline);
  let outer = gaussian(dustEdge - 0.028, 0.073);
  let rear = gaussian(depth + 0.38, 0.37);
  let high = smoothstep(-1.55, 0.60, point.y);
  let rim = outer * rear * facing * mix(0.32, 1.0, detail) * mix(0.18, 1.0, high);
  return dustScene(point, point + 0.30 * warp, dustEdge, -1.5, vec2f(0.08, 0.68), 2.2, 2.0, 0.04, rim);
}`;
const frameWGSL = `struct Camera {
  viewProjection: mat4x4f,
  view: mat4x4f,
  projection: mat4x4f,
  position: vec4f,
  right: vec4f,
  up: vec4f,
  forward: vec4f,
}

struct Frame {
  cameras: array<Camera, 2>,
  resolution: vec4f,
  clock: vec4f,
  lens: vec4f,
  pointer: vec4f,
  flow: vec4f,
  slide: vec4f,
  fromStar: vec4f,
  toStar: vec4f,
  fromColors: array<vec4f, 6>,
  toColors: array<vec4f, 6>,
  stage: vec4f,
  froxel: vec4f,
  placement: vec4f,
  placementStar: vec4f,
  light: vec4f,
  accent: vec4f,
  tone: vec4f,
  soften: vec4f,
  slots: vec4f,
}`;
const geometryWGSL = `const BOX_MINIMUM = vec3f(-3.0, -2.9, -2.0);
const BOX_MAXIMUM = vec3f(3.0, 2.9, 2.0);

fn boxCoordinate(position: vec3f) -> vec3f {
  return (position - BOX_MINIMUM) / (BOX_MAXIMUM - BOX_MINIMUM);
}

fn pcg(value: u32) -> u32 {
  let state = value * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

fn random(index: u32, salt: u32) -> f32 {
  return f32(pcg(index ^ pcg(salt * 1973u + 7u))) / 4294967295.0;
}

fn flightProgress(amount: f32, stagger: f32) -> f32 {
  let spread = frame.slide.z;
  return smoothstep(0.0, 1.0, clamp((amount - stagger * spread) / (1.0 - spread), 0.0, 1.0));
}

fn waveStagger(height: f32, jitter: f32) -> f32 {
  return clamp(height, 0.0, 1.0) * 0.92 + jitter * 0.08;
}

fn screenToUv(screen: vec2f) -> vec2f {
  return vec2f(screen.x * 0.5 + 0.5, 0.5 - screen.y * 0.5);
}

fn cameraRay(slot: u32, screen: vec2f) -> vec3f {
  let camera = frame.cameras[slot];
  let tangent = camera.position.w;

  return normalize(
    camera.forward.xyz + camera.right.xyz * screen.x * tangent * camera.right.w + camera.up.xyz * screen.y * tangent,
  );
}`;
const grainWGSL = `struct Grain {
  offset: vec3f,
  seed: f32,
  velocity: vec3f,
  size: f32,
}

// Six half-precision motion values. Seed and size are reconstructed from the grain index.
struct GrainMotion {
  offsetXY: u32,
  offsetZVelocityX: u32,
  velocityYZ: u32,
}

fn staticGrain(index: u32) -> Grain {
  return Grain(vec3f(0), random(index, 104u), vec3f(0), mix(0.55, 1.35, random(index, 105u)));
}

fn unpackMotion(grain: Grain, packed: GrainMotion) -> Grain {
  let middle = unpack2x16float(packed.offsetZVelocityX);
  var moving = grain;
  moving.offset = vec3f(unpack2x16float(packed.offsetXY), middle.x);
  moving.velocity = vec3f(middle.y, unpack2x16float(packed.velocityYZ));
  return moving;
}

fn packMotion(grain: Grain) -> GrainMotion {
  return GrainMotion(
    pack2x16float(grain.offset.xy),
    pack2x16float(vec2f(grain.offset.z, grain.velocity.x)),
    pack2x16float(grain.velocity.yz),
  );
}

struct Home {
  position: vec3f,
  energy: f32,
  shade: u32,
}

const ENERGY_RANGE = 8.0;

fn grainCount() -> u32 {
  return u32(frame.slots.z);
}

fn encodeHome(position: vec3f, energy: f32, shade: u32) -> vec2u {
  let unit = clamp(boxCoordinate(position), vec3f(0.0), vec3f(1.0));
  let depth = u32(round(unit.z * 65535.0));
  let level = u32(round(sqrt(clamp(energy / ENERGY_RANGE, 0.0, 1.0)) * 255.0));

  return vec2u(pack2x16unorm(unit.xy), depth | (level << 16u) | (shade << 24u));
}

fn decodeHome(packed: vec2u) -> Home {
  let flat = unpack2x16unorm(packed.x);
  let depth = f32(packed.y & 0xffffu) / 65535.0;
  let level = f32((packed.y >> 16u) & 0xffu) / 255.0;
  let shade = (packed.y >> 24u) & 0xffu;

  var home: Home;
  home.position = BOX_MINIMUM + vec3f(flat, depth) * (BOX_MAXIMUM - BOX_MINIMUM);
  home.energy = level * level * ENERGY_RANGE;
  home.shade = shade;

  return home;
}

struct Placed {
  position: vec3f,
  energy: f32,
  color: vec3f,
  scale: f32,
  star: vec3f,
  motion: vec3f,
  flight: f32,
}

fn slotPage(slot: u32) -> u32 {
  return u32(select(frame.slots.x, frame.slots.y, slot == 1u));
}

fn grainBall(index: u32) -> vec3f {
  let height = random(index, 101u) * 2.0 - 1.0;
  let angle = random(index, 102u) * 6.28318531;
  let ring = sqrt(max(1.0 - height * height, 0.0));
  let radius = pow(random(index, 103u), 0.33) * 0.35;

  return frame.fromStar.xyz + vec3f(cos(angle) * ring, height, sin(angle) * ring) * radius;
}

fn grainArrival(grain: Grain, ball: vec3f, settled: vec3f) -> f32 {
  let progress = frame.clock.z;

  if (progress >= 1.0) {
    return 1.0;
  }

  let sweep = clamp((ball.x + settled.x) * 0.1 + (ball.y + settled.y) * 0.04 + 0.5, 0.0, 1.0);
  let stagger = sweep * 0.82 + fract(grain.seed * 7.77) * 0.18;

  return smoothstep(0.0, 1.0, clamp(progress * 3.2 - stagger * 2.2, 0.0, 1.0));
}

fn grainHome(index: u32, slot: u32) -> Home {
  return decodeHome(homes[slotPage(slot) * grainCount() + index]);
}

// Zero-energy grains never contribute to the image and do not drive the fluid.
fn grainHasEnergy(index: u32) -> bool {
  return (homes[index].y & 0x00ff0000u) != 0u;
}

fn grainGathered(index: u32, grain: Grain) -> Home {
  var home = grainHome(index, 0u);

  if (frame.clock.z >= 1.0) {
    return home;
  }

  let ball = grainBall(index);
  let amount = grainArrival(grain, ball, home.position);
  let swirl = sin(amount * 3.14159265);
  let flow = vec3f(
    sin(ball.y * 1.7 + ball.z * 0.9 + 1.3),
    sin(ball.z * 1.3 + ball.x * 1.1 + 4.1) * 0.6,
    sin(ball.x * 1.5 + ball.y * 0.7 + 2.2) * 0.8,
  );

  home.position = mix(ball, home.position, amount) + flow * swirl * 0.3;
  home.energy *= smoothstep(0.35, 0.65, amount) * (1.0 - 0.5 * swirl);

  return home;
}




fn grainPlaced(index: u32, grain: Grain) -> Placed {
  let start = grainGathered(index, grain);

  var placed: Placed;
  placed.position = start.position;
  placed.energy = start.energy;
  placed.color = palette(frame.fromColors, start.shade);
  placed.scale = frame.fromStar.w;
  placed.star = frame.fromStar.xyz;
  placed.motion = vec3f(0.0);
  placed.flight = 0.0;

  return placed;
}

fn palette(colors: array<vec4f, 6>, shade: u32) -> vec3f {
  let stop = f32(shade) * (4.0 / 127.0);
  let low = min(u32(stop), 3u);
  return mix(colors[low].rgb, colors[low + 1u].rgb, stop - f32(low));
}`;
(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))n(e);new MutationObserver(e=>{for(let t of e)if(t.type===`childList`)for(let e of t.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&n(e)}).observe(document,{childList:!0,subtree:!0});function t(e){let t={};return e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),t.credentials=e.crossOrigin===`use-credentials`?`include`:e.crossOrigin===`anonymous`?`omit`:`same-origin`,t}function n(e){if(e.ep)return;e.ep=!0;let n=t(e);fetch(e.href,n)}})();var e=e=>{let t=new Set;do for(let n of Reflect.ownKeys(e))t.add([e,n]);while((e=Reflect.getPrototypeOf(e))&&e!==Object.prototype);return t};function t(t,{include:n,exclude:r}={}){let i=e=>{let t=t=>typeof t==`string`?e===t:t.test(e);return n?n.some(t):!r||!r.some(t)};for(let[n,r]of e(t.constructor.prototype)){if(r===`constructor`||!i(r))continue;let e=Reflect.getOwnPropertyDescriptor(n,r);e&&typeof e.value==`function`&&(t[r]=t[r].bind(t))}return t}var n=`${frameWGSL}

${geometryWGSL}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var froxels: texture_3d<f32>;
@group(0) @binding(2) var froxelSampler: sampler;

fn stage(uv: vec2f) -> vec3f {
  let shade = frame.fromColors[0].rgb;
  let body = frame.fromColors[1].rgb;
  let star = frame.fromStar.xyz;
  let clip = frame.cameras[0].viewProjection * vec4f(star, 1.0);
  let screen = clip.xy / max(clip.w, 0.05) * vec2f(0.5, -0.5) + 0.5;
  let aspect = frame.resolution.x / frame.resolution.y;
  let offset = (uv - screen) * vec2f(aspect, 1.0);
  let glow = exp(-dot(offset, offset) / 0.5) * select(0.0, 1.0, clip.w > 0.0);
  let gradient = mix(0.022, 0.012, uv.y);

  return shade * gradient + body * glow * frame.stage.y * 0.035;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let color = stage(in.uv);

  let behind = textureSampleLevel(froxels, froxelSampler, vec3f(in.uv.x, 1.0 - in.uv.y, 1.0), 0.0).x;

  return vec4f(color * mix(0.25, 1.0, behind), 1.0);
}
`,r=`${frameWGSL}

${geometryWGSL}

fn hashGradient(cell: vec3f) -> vec3f {
  var value = vec3u(vec3i(cell) + vec3i(32768));
  value = value * vec3u(1597334673u, 3812015801u, 2798796415u);
  value = vec3u(value.x ^ value.y ^ value.z) * vec3u(1597334673u, 3812015801u, 2798796415u);
  value = value ^ (value >> vec3u(15u));
  value = value * vec3u(2246822519u, 3266489917u, 668265263u);
  return vec3f(value >> vec3u(8u)) * (2.0 / 16777215.0) - 1.0;
}

fn noise(position: vec3f) -> f32 {
  let cell = floor(position);
  let local = position - cell;
  let fade = local * local * local * (local * (local * 6.0 - 15.0) + 10.0);

  let corner000 = dot(hashGradient(cell), local);
  let corner100 = dot(hashGradient(cell + vec3f(1.0, 0.0, 0.0)), local - vec3f(1.0, 0.0, 0.0));
  let corner010 = dot(hashGradient(cell + vec3f(0.0, 1.0, 0.0)), local - vec3f(0.0, 1.0, 0.0));
  let corner110 = dot(hashGradient(cell + vec3f(1.0, 1.0, 0.0)), local - vec3f(1.0, 1.0, 0.0));
  let corner001 = dot(hashGradient(cell + vec3f(0.0, 0.0, 1.0)), local - vec3f(0.0, 0.0, 1.0));
  let corner101 = dot(hashGradient(cell + vec3f(1.0, 0.0, 1.0)), local - vec3f(1.0, 0.0, 1.0));
  let corner011 = dot(hashGradient(cell + vec3f(0.0, 1.0, 1.0)), local - vec3f(0.0, 1.0, 1.0));
  let corner111 = dot(hashGradient(cell + vec3f(1.0, 1.0, 1.0)), local - vec3f(1.0, 1.0, 1.0));

  let lower = mix(mix(corner000, corner100, fade.x), mix(corner010, corner110, fade.x), fade.y);
  let upper = mix(mix(corner001, corner101, fade.x), mix(corner011, corner111, fade.x), fade.y);

  return mix(lower, upper, fade.z) * 1.6;
}

const OCTAVE_ROTATION = mat3x3f(
  0.00, 0.80, 0.60,
  -0.80, 0.36, -0.48,
  -0.60, -0.48, 0.64,
);

fn fbm(position: vec3f, octaves: i32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var point = position;

  for (var octave = 0; octave < octaves; octave++) {
    sum += noise(point) * amplitude;
    point = OCTAVE_ROTATION * point * 2.03;
    amplitude *= 0.5;
  }

  return sum;
}

fn billow(position: vec3f, octaves: i32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var point = position;

  for (var octave = 0; octave < octaves; octave++) {
    sum += abs(noise(point)) * amplitude;
    point = OCTAVE_ROTATION * point * 2.07;
    amplitude *= 0.5;
  }

  return sum;
}

fn ridged(position: vec3f, octaves: i32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var weight = 1.0;
  var point = position;

  for (var octave = 0; octave < octaves; octave++) {
    var ridge = 1.0 - abs(noise(point));
    ridge = ridge * ridge * weight;
    weight = clamp(ridge * 1.6, 0.0, 1.0);
    sum += ridge * amplitude;
    point = OCTAVE_ROTATION * point * 2.11;
    amplitude *= 0.5;
  }

  return sum;
}

fn warpField(position: vec3f, octaves: i32) -> vec3f {
  return vec3f(
    fbm(position + vec3f(3.1, 1.7, 9.2), octaves),
    fbm(position + vec3f(7.7, 13.3, 2.9), octaves),
    fbm(position + vec3f(11.3, 5.1, 17.6), octaves),
  );
}


const TAU = 6.28318531;

fn boxFade(point: vec3f) -> f32 {
  let coordinate = boxCoordinate(point);
  let edge = min(coordinate, 1.0 - coordinate);
  return smoothstep(0.0, 0.07, edge.x) * smoothstep(0.0, 0.07, edge.y) * smoothstep(0.0, 0.07, edge.z);
}

fn gaussian(value: f32, width: f32) -> f32 {
  let scaled = value / width;
  return exp(-scaled * scaled);
}

fn edges(value: f32, low: f32, high: f32) -> f32 {
  let amount = smoothstep(low, high, value);
  return amount * (0.35 + 2.6 * (1.0 - amount));
}

fn erodeDust(warped: vec3f, distance: f32) -> f32 {
  var eroded = distance + 0.22 - billow(warped * 1.25, 3) * 0.42 - billow(warped * 3.4, 3) * 0.16 - billow(warped * 8.0, 3) * 0.09;
  eroded -= pow(ridged(warped * vec3f(6.0, 1.4, 6.0) + vec3f(3.0), 3), 3.0) * 0.07;
  return eroded;
}

fn dustScene(point: vec3f, warped: vec3f, distance: f32, wallDepth: f32, wallCenter: vec2f, wallSpread: f32, seed: f32, hazeAmount: f32, rim: f32) -> vec3f {
  let offset = vec3f(seed * 7.3, seed * 3.1, seed * 5.7);
  let fade = boxFade(point);
  let dust = smoothstep(0.01, -0.014, distance) * fade;
  let field = fbm(point * vec3f(0.7, 0.9, 0.7) + vec3f(4.0) + offset, 5) + billow(point * 2.2 + offset, 3) * 0.25;
  let fibers = 0.4 + pow(ridged(warped * vec3f(2.6, 1.1, 2.6) + vec3f(7.0) + offset, 4), 3.0) * 1.4;
  let spread = gaussian(length(point.xy - wallCenter), wallSpread);
  let wall = gaussian(point.z - wallDepth, 0.34) * edges(field, 0.1, 0.22) * fibers * spread;
  let haze = edges(fbm(point * 0.55 + vec3f(9.0) + offset, 4), 0.2, 0.5) * hazeAmount;
  let exterior = (1.0 - dust) * fade;
  let rimGas = rim * exterior;
  let gas = (wall + haze) * exterior + 4.1 * rimGas;

  return vec3f(dust, gas, rimGas);
}

${pillarsWGSL}


fn placementWeight(density: vec3f, dustShare: f32) -> f32 {
  let shell = 4.0 * density.x * (1.0 - density.x) + 0.03 * density.x;
  return shell * dustShare + density.y * (1.0 - dustShare);
}

fn fibers(page: u32, point: vec3f) -> f32 {
  let ridge = ridged(point * vec3f(15.0, 4.5, 15.0) + vec3f(17.0), 3);
  return 0.2 + 1.8 * ridge * ridge * ridge;
}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var volume: texture_storage_3d<rgba16float, write>;
@group(0) @binding(2) var pillarMask: texture_2d<f32>;
@group(0) @binding(3) var maskSampler: sampler;

@compute @workgroup_size(4, 4, 4)
fn bake(@builtin(global_invocation_id) local: vec3u) {
  let id = local + vec3u(0u, 0u, u32(frame.placement.y));
  let size = textureDimensions(volume);

  if (any(id >= size)) {
    return;
  }

  let coordinate = (vec3f(id) + 0.5) / vec3f(size);
  let point = BOX_MINIMUM + coordinate * (BOX_MAXIMUM - BOX_MINIMUM);
  let density = pillarsShape(point, pillarMask, maskSampler);

  textureStore(volume, id, vec4f(density.xy, placementWeight(density, frame.light.w), density.z));
}
`,i=`${frameWGSL}

${geometryWGSL}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var volume: texture_3d<f32>;
@group(0) @binding(2) var light: texture_3d<f32>;
@group(0) @binding(3) var<storage, read_write> cells: array<vec2f>;
@group(0) @binding(4) var<storage, read_write> totals: array<f32>;

const CELL = 4u;
const LIGHT_FLOOR = 0.002;
const SCAN_SIZE = 256u;

var<workgroup> partials: array<f32, 256>;

fn weightAt(voxel: vec3i) -> f32 {
  let shape = textureLoad(volume, voxel, 0).z;
  let lit = textureLoad(light, voxel, 0).x;
  return shape * (lit * lit * lit * sqrt(lit) + LIGHT_FLOOR);
}

@compute @workgroup_size(4, 4, 4)
fn weigh(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(volume);
  let grid = size / CELL;

  if (any(id >= grid)) {
    return;
  }

  let corner = vec3i(id * CELL);
  let limit = vec3i(size) - 1;
  var total = 0.0;
  var peak = 0.0;

  for (var z = -1; z <= i32(CELL); z++) {
    for (var y = -1; y <= i32(CELL); y++) {
      for (var x = -1; x <= i32(CELL); x++) {
        let offset = vec3i(x, y, z);
        let weight = weightAt(clamp(corner + offset, vec3i(0), limit));
        let isInside = all(offset >= vec3i(0)) && all(offset < vec3i(i32(CELL)));

        peak = max(peak, weight);
        total += select(0.0, weight, isInside);
      }
    }
  }

  cells[id.x + id.y * grid.x + id.z * grid.x * grid.y] = vec2f(total, peak);
}

fn scannedCell(position: u32) -> u32 {
  let grid = textureDimensions(volume) / CELL;
  let layer = position % grid.z;
  let column = (position / grid.z) % grid.x;
  let row = position / (grid.z * grid.x);

  return column + row * grid.x + layer * grid.x * grid.y;
}

@compute @workgroup_size(256)
fn scan(@builtin(local_invocation_index) local: u32) {
  let count = arrayLength(&cells);
  let share = (count + SCAN_SIZE - 1u) / SCAN_SIZE;
  let start = local * share;
  let end = min(start + share, count);
  var sum = 0.0;

  for (var index = start; index < end; index++) {
    sum += cells[scannedCell(index)].x;
  }

  partials[local] = sum;
  workgroupBarrier();

  for (var offset = 1u; offset < SCAN_SIZE; offset *= 2u) {
    let other = select(0.0, partials[max(local, offset) - offset], local >= offset);
    workgroupBarrier();
    partials[local] += other;
    workgroupBarrier();
  }

  var running = select(0.0, partials[max(local, 1u) - 1u], local > 0u);

  for (var index = start; index < end; index++) {
    running += cells[scannedCell(index)].x;
    totals[index] = running;
  }
}
`,a=`${frameWGSL}

${geometryWGSL}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var fromVolume: texture_3d<f32>;
@group(0) @binding(3) var volumeSampler: sampler;
@group(0) @binding(4) var froxels: texture_storage_3d<rgba16float, write>;

fn density(point: vec3f, intro: f32) -> f32 {
  let coordinate = boxCoordinate(point);

  if (any(coordinate < vec3f(0.0)) || any(coordinate > vec3f(1.0))) {
    return 0.0;
  }

  let sample = textureSampleLevel(fromVolume, volumeSampler, coordinate, 0.0).xy;

  return (sample.x + sample.y * 0.04) * intro;
}

@compute @workgroup_size(8, 8)
fn march(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(froxels);

  if (any(id.xy >= size.xy)) {
    return;
  }

  let screen = (vec2f(id.xy) + 0.5) / vec2f(size.xy) * 2.0 - 1.0;
  let current = frame.cameras[0];
  let intro = smoothstep(0.15, 0.85, frame.clock.z);
  let currentDirection = cameraRay(0u, screen);
  let currentAlong = dot(currentDirection, current.forward.xyz);
  let near = frame.froxel.x;
  let far = frame.froxel.y;
  var depth = near;
  var opticalDepth = 0.0;

  for (var slice = 0u; slice < size.z; slice++) {
    let end = near * pow(far / near, (f32(slice) + 0.5) / f32(size.z));
    let stride = (end - depth) / 2.0;

    for (var step = 0u; step < 2u; step++) {
      let viewDepth = depth + (f32(step) + 0.5) * stride;
      let sample = density(current.position.xyz + currentDirection * (viewDepth / currentAlong), intro) / currentAlong;
      opticalDepth += sample * stride;
    }

    depth = end;
    textureStore(froxels, vec3u(id.xy, slice), vec4f(exp(-opticalDepth * frame.light.x), 0.0, 0.0, 1.0));
  }
}
`,s=`${frameWGSL}

${geometryWGSL}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var volume: texture_3d<f32>;
@group(0) @binding(2) var volumeSampler: sampler;
@group(0) @binding(3) var light: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(4, 4, 4)
fn illuminate(@builtin(global_invocation_id) local: vec3u) {
  let id = local + vec3u(0u, 0u, u32(frame.placement.y));
  let size = textureDimensions(light);

  if (any(id >= size)) {
    return;
  }

  let point = BOX_MINIMUM + (vec3f(id) + 0.5) / vec3f(size) * (BOX_MAXIMUM - BOX_MINIMUM);
  let star = frame.placementStar.xyz;
  let toStar = star - point;
  let distance = length(toStar);
  let stride = distance / 40.0;
  var depth = 0.0;

  for (var step = 0u; step < 40u; step++) {
    let sample = point + toStar * ((f32(step) + 0.5) / 40.0);
    let coordinate = boxCoordinate(sample);

    if (all(coordinate >= vec3f(0.0)) && all(coordinate <= vec3f(1.0))) {
      depth += textureSampleLevel(volume, volumeSampler, coordinate, 0.0).x * stride;
    }
  }

  let amount = frame.placementStar.w / (1.0 + distance * distance * frame.light.y) * exp(-depth * frame.stage.x);

  textureStore(light, id, vec4f(amount / (1.0 + amount), amount, 0.0, 1.0));
}
`,c=`${frameWGSL}

${geometryWGSL}

fn hashGradient(cell: vec3f) -> vec3f {
  var value = vec3u(vec3i(cell) + vec3i(32768));
  value = value * vec3u(1597334673u, 3812015801u, 2798796415u);
  value = vec3u(value.x ^ value.y ^ value.z) * vec3u(1597334673u, 3812015801u, 2798796415u);
  value = value ^ (value >> vec3u(15u));
  value = value * vec3u(2246822519u, 3266489917u, 668265263u);
  return vec3f(value >> vec3u(8u)) * (2.0 / 16777215.0) - 1.0;
}

fn noise(position: vec3f) -> f32 {
  let cell = floor(position);
  let local = position - cell;
  let fade = local * local * local * (local * (local * 6.0 - 15.0) + 10.0);

  let corner000 = dot(hashGradient(cell), local);
  let corner100 = dot(hashGradient(cell + vec3f(1.0, 0.0, 0.0)), local - vec3f(1.0, 0.0, 0.0));
  let corner010 = dot(hashGradient(cell + vec3f(0.0, 1.0, 0.0)), local - vec3f(0.0, 1.0, 0.0));
  let corner110 = dot(hashGradient(cell + vec3f(1.0, 1.0, 0.0)), local - vec3f(1.0, 1.0, 0.0));
  let corner001 = dot(hashGradient(cell + vec3f(0.0, 0.0, 1.0)), local - vec3f(0.0, 0.0, 1.0));
  let corner101 = dot(hashGradient(cell + vec3f(1.0, 0.0, 1.0)), local - vec3f(1.0, 0.0, 1.0));
  let corner011 = dot(hashGradient(cell + vec3f(0.0, 1.0, 1.0)), local - vec3f(0.0, 1.0, 1.0));
  let corner111 = dot(hashGradient(cell + vec3f(1.0, 1.0, 1.0)), local - vec3f(1.0, 1.0, 1.0));

  let lower = mix(mix(corner000, corner100, fade.x), mix(corner010, corner110, fade.x), fade.y);
  let upper = mix(mix(corner001, corner101, fade.x), mix(corner011, corner111, fade.x), fade.y);

  return mix(lower, upper, fade.z) * 1.6;
}

const OCTAVE_ROTATION = mat3x3f(
  0.00, 0.80, 0.60,
  -0.80, 0.36, -0.48,
  -0.60, -0.48, 0.64,
);

fn fbm(position: vec3f, octaves: i32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var point = position;

  for (var octave = 0; octave < octaves; octave++) {
    sum += noise(point) * amplitude;
    point = OCTAVE_ROTATION * point * 2.03;
    amplitude *= 0.5;
  }

  return sum;
}

fn billow(position: vec3f, octaves: i32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var point = position;

  for (var octave = 0; octave < octaves; octave++) {
    sum += abs(noise(point)) * amplitude;
    point = OCTAVE_ROTATION * point * 2.07;
    amplitude *= 0.5;
  }

  return sum;
}

fn ridged(position: vec3f, octaves: i32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var weight = 1.0;
  var point = position;

  for (var octave = 0; octave < octaves; octave++) {
    var ridge = 1.0 - abs(noise(point));
    ridge = ridge * ridge * weight;
    weight = clamp(ridge * 1.6, 0.0, 1.0);
    sum += ridge * amplitude;
    point = OCTAVE_ROTATION * point * 2.11;
    amplitude *= 0.5;
  }

  return sum;
}

fn warpField(position: vec3f, octaves: i32) -> vec3f {
  return vec3f(
    fbm(position + vec3f(3.1, 1.7, 9.2), octaves),
    fbm(position + vec3f(7.7, 13.3, 2.9), octaves),
    fbm(position + vec3f(11.3, 5.1, 17.6), octaves),
  );
}


const TAU = 6.28318531;

fn boxFade(point: vec3f) -> f32 {
  let coordinate = boxCoordinate(point);
  let edge = min(coordinate, 1.0 - coordinate);
  return smoothstep(0.0, 0.07, edge.x) * smoothstep(0.0, 0.07, edge.y) * smoothstep(0.0, 0.07, edge.z);
}

fn gaussian(value: f32, width: f32) -> f32 {
  let scaled = value / width;
  return exp(-scaled * scaled);
}

fn edges(value: f32, low: f32, high: f32) -> f32 {
  let amount = smoothstep(low, high, value);
  return amount * (0.35 + 2.6 * (1.0 - amount));
}

fn erodeDust(warped: vec3f, distance: f32) -> f32 {
  var eroded = distance + 0.22 - billow(warped * 1.25, 3) * 0.42 - billow(warped * 3.4, 3) * 0.16 - billow(warped * 8.0, 3) * 0.09;
  eroded -= pow(ridged(warped * vec3f(6.0, 1.4, 6.0) + vec3f(3.0), 3), 3.0) * 0.07;
  return eroded;
}

fn dustScene(point: vec3f, warped: vec3f, distance: f32, wallDepth: f32, wallCenter: vec2f, wallSpread: f32, seed: f32, hazeAmount: f32, rim: f32) -> vec3f {
  let offset = vec3f(seed * 7.3, seed * 3.1, seed * 5.7);
  let fade = boxFade(point);
  let dust = smoothstep(0.01, -0.014, distance) * fade;
  let field = fbm(point * vec3f(0.7, 0.9, 0.7) + vec3f(4.0) + offset, 5) + billow(point * 2.2 + offset, 3) * 0.25;
  let fibers = 0.4 + pow(ridged(warped * vec3f(2.6, 1.1, 2.6) + vec3f(7.0) + offset, 4), 3.0) * 1.4;
  let spread = gaussian(length(point.xy - wallCenter), wallSpread);
  let wall = gaussian(point.z - wallDepth, 0.34) * edges(field, 0.1, 0.22) * fibers * spread;
  let haze = edges(fbm(point * 0.55 + vec3f(9.0) + offset, 4), 0.2, 0.5) * hazeAmount;
  let exterior = (1.0 - dust) * fade;
  let rimGas = rim * exterior;
  let gas = (wall + haze) * exterior + 4.1 * rimGas;

  return vec3f(dust, gas, rimGas);
}

${pillarsWGSL}


fn placementWeight(density: vec3f, dustShare: f32) -> f32 {
  let shell = 4.0 * density.x * (1.0 - density.x) + 0.03 * density.x;
  return shell * dustShare + density.y * (1.0 - dustShare);
}

fn fibers(page: u32, point: vec3f) -> f32 {
  let ridge = ridged(point * vec3f(15.0, 4.5, 15.0) + vec3f(17.0), 3);
  return 0.2 + 1.8 * ridge * ridge * ridge;
}

${grainWGSL}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read_write> homes: array<vec2u>;
@group(0) @binding(2) var volume: texture_3d<f32>;
@group(0) @binding(3) var volumeSampler: sampler;
@group(0) @binding(4) var light: texture_3d<f32>;
@group(0) @binding(5) var<storage, read> cells: array<vec2f>;
@group(0) @binding(6) var<storage, read> totals: array<f32>;
@group(0) @binding(7) var pillarMask: texture_2d<f32>;

const TRIES = 16u;
const CELL = 4u;
const REFINE = 3u;
const LIGHT_FLOOR = 0.002;

fn sampleVolume(point: vec3f) -> vec4f {
  return textureSampleLevel(volume, volumeSampler, boxCoordinate(point), 0.0);
}

fn sampleLight(point: vec3f) -> vec2f {
  return textureSampleLevel(light, volumeSampler, boxCoordinate(point), 0.0).xy;
}

fn starTransmittance(point: vec3f, star: vec3f, page: u32) -> f32 {
  let toStar = star - point;
  let distance = length(toStar);
  let direction = toStar / max(distance, 0.0001);
  var depth = 0.0;
  var travelled = 0.0;

  for (var step = 0u; step < 4u; step++) {
    let length = 0.015 * f32(1u << step);
    travelled += length;
    let sample = sampleVolume(point + direction * travelled);
    depth += (sample.x + sample.y * 0.5) * length;
  }

  let remaining = max(distance - travelled, 0.0);
  let stride = remaining / 24.0;

  for (var step = 0u; step < 24u; step++) {
    let sample = point + direction * (travelled + (f32(step) + 0.5) * stride);
    depth += sampleVolume(sample).x * stride;
  }

  return exp(-depth * frame.stage.x);
}

fn totalBefore(position: u32) -> f32 {
  return select(0.0, totals[max(position, 1u) - 1u], position > 0u);
}

fn findSlot(value: f32, first: u32, count: u32, stride: u32) -> u32 {
  var low = 0u;
  var high = count - 1u;

  while (low < high) {
    let middle = (low + high) / 2u;

    if (totals[first + (middle + 1u) * stride - 1u] > value) {
      high = middle;
    } else {
      low = middle + 1u;
    }
  }

  return low;
}

fn quantileSlot(quantile: f32, first: u32, count: u32, stride: u32) -> vec2f {
  let start = totalBefore(first);
  let end = totals[first + count * stride - 1u];
  let value = start + quantile * (end - start);
  let slot = findSlot(value, first, count, stride);
  let slotStart = totalBefore(first + slot * stride);
  let slotEnd = totals[first + (slot + 1u) * stride - 1u];

  return vec2f(f32(slot), saturate((value - slotStart) / max(slotEnd - slotStart, 1e-12)));
}

fn grainQuantiles(index: u32) -> vec3f {
  return vec3f(vec3u(index * 3518319153u, index * 2882110345u, index * 2360945575u)) / 4294967296.0;
}

fn importance(shape: f32, point: vec3f) -> f32 {
  let lit = sampleLight(point).x;
  return shape * (lit * lit * lit * sqrt(lit) + LIGHT_FLOOR);
}

@compute @workgroup_size(256)
fn place(@builtin(global_invocation_id) id: vec3u) {
  let index = id.x + u32(frame.placement.z);

  if (id.x >= u32(frame.placement.w) || index >= grainCount()) {
    return;
  }

  let page = u32(frame.placement.x);
  // Keep the Mountain placement seed after moving it to slot zero.
  let salt = 2u * 977u + 31u;
  let size = BOX_MAXIMUM - BOX_MINIMUM;
  var point = BOX_MINIMUM + size * 0.5;
  var weight = 0.0;

  let grid = textureDimensions(volume) / CELL;
  let quantiles = grainQuantiles(index);
  let rowLength = grid.x * grid.z;
  let row = quantileSlot(quantiles.x, 0u, grid.y, rowLength);
  let column = quantileSlot(quantiles.y, u32(row.x) * rowLength, grid.x, grid.z);
  let layer = quantileSlot(quantiles.z, u32(row.x) * rowLength + u32(column.x) * grid.z, grid.z, 1u);
  let cell = vec3u(u32(column.x), u32(row.x), u32(layer.x));
  let peak = cells[cell.x + cell.y * grid.x + cell.z * grid.x * grid.y].y;
  let mapped = vec3f(column.y, row.y, layer.y);

  for (var attempt = 0u; attempt < TRIES; attempt++) {
    let key = index * TRIES + attempt;
    var inside = mapped;

    if (attempt > 0u) {
      inside = vec3f(random(key, salt), random(key, salt + 1u), random(key, salt + 2u));
    }

    let candidate = BOX_MINIMUM + size * (vec3f(cell) + inside) / vec3f(grid);
    let candidateWeight = importance(sampleVolume(candidate).z, candidate);

    if (candidateWeight > weight) {
      point = candidate;
      weight = candidateWeight;
    }

    if (random(key, salt + 3u) * peak < candidateWeight) {
      point = candidate;
      weight = candidateWeight;
      break;
    }
  }

  var density = pillarsShape(point, pillarMask, volumeSampler);
  weight = importance(placementWeight(density, frame.light.w) * fibers(page, point), point);

  for (var step = 0u; step < REFINE; step++) {
    let key = index * REFINE + step + 7u;
    let jitter = vec3f(random(key, salt + 4u), random(key, salt + 5u), random(key, salt + 6u)) - 0.5;
    let candidate = point + jitter * 0.03;
    let candidateDensity = pillarsShape(candidate, pillarMask, volumeSampler);
    let candidateWeight = importance(placementWeight(candidateDensity, frame.light.w) * fibers(page, candidate), candidate);

    if (random(key, salt + 7u) * weight < candidateWeight) {
      point = candidate;
      density = candidateDensity;
      weight = candidateWeight;
    }
  }

  let shell = (4.0 * density.x * (1.0 - density.x) + 0.03 * density.x) * frame.light.w;
  let glow = density.y * (1.0 - frame.light.w);
  let isDust = random(index, salt + 8u) * (shell + glow) < shell;
  let star = frame.placementStar.xyz;
  let distance = length(star - point);
  let fine = frame.placementStar.w / (1.0 + distance * distance * frame.light.y) * starTransmittance(point, star, page);
  let coarse = sampleLight(point).y;
  let ambient = frame.light.z;
  let ratio = clamp((fine + ambient * 0.3) / (coarse + ambient), 0.02, 2.2);
  let lit = mix(coarse, fine, 0.5);
  var energy = ratio * (1.0 + coarse * 0.35);
  var tone = 0.0;

  if (isDust) {
    energy *= 0.54 * smoothstep(0.10, 0.56, lit) * (1.0 - smoothstep(0.28, 0.85, density.x));
    tone = saturate(0.02 + frame.tone.z + frame.tone.x * 0.24 * log2(1.0 + lit * 2.2));
  } else {
    let shadowed = mix(0.03, 1.0, smoothstep(0.1, 0.5, lit));
    energy *= mix(1.0, shadowed, step(0.3, frame.light.w));
    tone = saturate(0.06 + frame.tone.z + frame.tone.x * 0.25 * log2(1.0 + lit * 1.6));

  }

  let normalTone = saturate(min(tone, frame.tone.y));
  let elevation = smoothstep(-1.45, 1.72, point.y);
  let baseShade = saturate(mix(normalTone, elevation, 0.31) * 1.14);
  let rimLight = smoothstep(0.018, 0.48, density.z) * smoothstep(0.09, 0.67, lit);
  let shade = u32(round(mix(baseShade, 0.95, rimLight * 0.70) * 127.0));
  energy *= frame.accent.w * mix(0.65, 1.18, normalTone) * (1.0 + 1.7 * rimLight);

  if (weight < 0.0015) {
    energy = 0.0;
  }

  homes[page * grainCount() + index] = encodeHome(point, energy, shade);
}
`,l=`${frameWGSL}

${geometryWGSL}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var volume: texture_3d<f32>;
@group(0) @binding(2) var volumeSampler: sampler;
@group(0) @binding(3) var<storage, read_write> result: vec4f;

@compute @workgroup_size(1)
fn probe() {
  let screen = vec2f(frame.pointer.x * 2.0 - 1.0, 1.0 - frame.pointer.y * 2.0);
  let camera = frame.cameras[0];
  let direction = cameraRay(0u, screen);
  let along = dot(direction, camera.forward.xyz);
  var opacity = 0.0;
  var weighted = 0.0;
  var total = 0.0;

  for (var step = 0u; step < 320u; step++) {
    let distance = 0.3 + f32(step) * 0.03;
    let coordinate = boxCoordinate(camera.position.xyz + direction * distance);

    if (any(coordinate < vec3f(0.0)) || any(coordinate > vec3f(1.0))) {
      continue;
    }

    let sample = textureSampleLevel(volume, volumeSampler, coordinate, 0.0);
    let amount = (sample.x * 3.0 + sample.y) * 0.03 * (1.0 - opacity);

    weighted += distance * along * amount;
    total += amount;
    opacity = min(opacity + amount, 1.0);

    if (opacity > 0.6) {
      break;
    }
  }

  result = vec4f(select(-1.0, weighted / max(total, 0.0001), total > 0.02), total, 0.0, 1.0);
}
`,u=`${frameWGSL}

${geometryWGSL}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> accumulation: array<u32>;

const SCALE = 65536.0;

fn load(pixel: vec2i) -> vec3f {
  let size = vec2i(frame.resolution.xy);
  let clamped = clamp(pixel, vec2i(0), size - 1);
  let index = u32(clamped.y * size.x + clamped.x) * 3u;

  return vec3f(f32(accumulation[index]), f32(accumulation[index + 1u]), f32(accumulation[index + 2u])) / SCALE;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let pixel = vec2i(in.position.xy);
  return vec4f(load(pixel), 1.0);
}
`,d=`${frameWGSL}

${geometryWGSL}

${grainWGSL}

const NEAR = 0.08;
const MAXIMUM_RADIUS = 18.0;
const SPLAT_RADIUS = 2.0;
const SPLAT_STREAK = 6.0;
const DRIFT_SHARE = 0.82;
const DRIFT_REACH = 0.08;

struct Sprite {
  head: vec4f,
  tail: vec4f,
  color: vec3f,
  size: f32,
  sharpOnly: f32,
}

struct Projected {
  center: vec2f,
  direction: vec2f,
  color: vec3f,
  radius: f32,
  halfLength: f32,
  clipZ: f32,
  clipW: f32,
  isVisible: bool,
}

fn transmittance(clip: vec4f, depth: f32) -> f32 {
  let screen = clip.xy / clip.w;
  let near = frame.froxel.x;
  let far = frame.froxel.y;
  let slice = log(max(depth, near) / near) / log(far / near);
  let coordinate = vec3f(screen * 0.5 + 0.5, clamp(slice, 0.0, 1.0));

  return textureSampleLevel(froxels, froxelSampler, coordinate, 0.0).x;
}

fn projectSprite(sprite: Sprite) -> Projected {
  var result: Projected;
  result.isVisible = false;

  let head = sprite.head;
  var tail = sprite.tail;

  if (head.z > -NEAR) {
    return result;
  }

  if (tail.z > -NEAR) {
    tail = head;
  }

  let projection = frame.cameras[0].projection;
  let clipHead = projection * head;
  let clipTail = projection * tail;
  let halfResolution = frame.resolution.xy * 0.5;
  let screenHead = clipHead.xy / clipHead.w * halfResolution;
  let screenTail = clipTail.xy / clipTail.w * halfResolution;

  if (any(abs(screenHead) > halfResolution + vec2f(MAXIMUM_RADIUS + 4.0))) {
    return result;
  }

  let depth = -head.z;
  let scale = projection[1][1] * halfResolution.y / depth;
  let sharp = max(sprite.size * scale, 0.35);
  let blur = min(abs(depth - frame.cameras[0].forward.w) * frame.lens.y * scale * (1.0 - sprite.sharpOnly), MAXIMUM_RADIUS);
  var radius = sqrt(sharp * sharp + blur * blur);
  var energy = (sharp * sharp) / (radius * radius) / (1.0 + blur * 0.08);

  if (radius < 1.0) {
    energy *= radius * radius;
    radius = 1.0;
  }

  let axis = screenHead - screenTail;
  let axisLength = length(axis);
  let halfLength = min(axisLength * 0.5, 5.0);

  energy *= (radius / (radius + halfLength)) * smoothstep(0.5, 1.6, depth);

  result.isVisible = true;
  result.direction = select(vec2f(1.0, 0.0), axis / max(axisLength, 0.0001), axisLength > 0.001);
  result.center = screenHead - result.direction * halfLength;
  result.color = sprite.color * energy * transmittance(clipHead, depth - 0.09);
  result.radius = radius;
  result.halfLength = halfLength;
  result.clipZ = clipHead.z;
  result.clipW = clipHead.w;

  return result;
}

fn spriteFromGrain(placed: Placed, grain: Grain) -> Sprite {
  let home = placed.position;
  let star = placed.star;
  let isDrifting = step(DRIFT_SHARE, fract(grain.seed * 29.3));
  let driftRate = 0.03 + 0.05 * fract(grain.seed * 5.1);
  let driftPhase = fract(frame.clock.x * driftRate + grain.seed * 13.1);
  let away = normalize(home - star + vec3f(0.0001));
  let drift = away * driftPhase * DRIFT_REACH * isDrifting;
  let position = home + grain.offset + drift;
  let driftFade = mix(1.0, sin(driftPhase * 3.14159265), isDrifting);
  let camera = frame.cameras[0];
  let cosine = dot(normalize(position - star), normalize(camera.position.xyz - position));
  let forward = 0.55;
  let scatter = 1.0 + forward * forward - 2.0 * forward * cosine;
  let phase = (1.0 - forward * forward) / (scatter * sqrt(scatter));

  var sprite: Sprite;
  sprite.head = camera.view * vec4f(position, 1.0);
  sprite.tail = sprite.head;
  if (any(grain.velocity != vec3f(0))) {
    let lagged = position - grain.velocity * frame.stage.z;
    sprite.tail = camera.view * vec4f(lagged, 1.0);
  }
  sprite.color = placed.color * placed.energy * mix(1.0, phase, 0.5) * driftFade * frame.lens.w;
  sprite.size = frame.lens.z * grain.size * placed.scale;
  sprite.sharpOnly = placed.flight;

  return sprite;
}

fn isSplat(projected: Projected) -> bool {
  let ratio = max(frame.resolution.z, 1.0);
  return projected.radius <= SPLAT_RADIUS * ratio && projected.halfLength <= SPLAT_STREAK * ratio;
}


struct DrawArguments {
  vertexCount: u32,
  instanceCount: atomic<u32>,
  firstVertex: u32,
  firstInstance: u32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read_write> grains: array<GrainMotion>;
@group(0) @binding(7) var<storage, read> homes: array<vec2u>;
@group(0) @binding(2) var froxels: texture_3d<f32>;
@group(0) @binding(3) var froxelSampler: sampler;
@group(0) @binding(4) var<storage, read_write> accumulation: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> blurred: array<u32>;
@group(0) @binding(6) var<storage, read_write> drawArguments: DrawArguments;

const SCALE = 65536.0;
const SPLAT_ENERGY = 2.1;
const TAPER_MEAN = 0.675;

fn deposit(pixel: vec2i, color: vec3f) {
  let size = vec2i(frame.resolution.xy);

  if (any(pixel < vec2i(0)) || any(pixel >= size)) {
    return;
  }

  let amount = vec3u(min(color * SCALE, vec3f(1048576.0)));

  if (all(amount == vec3u(0u))) {
    return;
  }

  let index = u32(pixel.y * size.x + pixel.x) * 3u;
  atomicAdd(&accumulation[index], amount.x);
  atomicAdd(&accumulation[index + 1u], amount.y);
  atomicAdd(&accumulation[index + 2u], amount.z);
}

var<workgroup> localCount: atomic<u32>;
var<workgroup> localBase: u32;

fn splatPoint(center: vec2f, color: vec3f) {
  let pixel = vec2f(center.x + frame.resolution.x * 0.5, frame.resolution.y * 0.5 - center.y) - 0.5;
  let base = floor(pixel);
  let weight = pixel - base;
  let corner = vec2i(base);

  deposit(corner, color * (1.0 - weight.x) * (1.0 - weight.y));
  deposit(corner + vec2i(1, 0), color * weight.x * (1.0 - weight.y));
  deposit(corner + vec2i(0, 1), color * (1.0 - weight.x) * weight.y);
  deposit(corner + vec2i(1, 1), color * weight.x * weight.y);
}

fn splatProjected(projected: Projected) {
  let radius = projected.radius;
  let halfLength = projected.halfLength;
  let color = projected.color * SPLAT_ENERGY * radius * radius;

  if (halfLength < 0.5) {
    splatPoint(projected.center, color);
    return;
  }

  let taps = u32(clamp(ceil(halfLength * 2.0), 2.0, 12.0));
  let share = color * (radius + 1.6 * halfLength) / (radius + halfLength) / (f32(taps) * TAPER_MEAN);

  for (var tap = 0u; tap < taps; tap++) {
    let along = (f32(tap) + 0.5) / f32(taps) * 2.0 - 1.0;
    splatPoint(projected.center + projected.direction * along * halfLength, share * mix(0.35, 1.0, along * 0.5 + 0.5));
  }
}

@group(0) @binding(8) var flowField: texture_2d<f32>;
@group(0) @binding(9) var flowSampler: sampler;

override advect: bool = false;

fn flowAt(point: vec3f) -> vec3f {
  let camera = frame.cameras[0];
  let clip = camera.viewProjection * vec4f(point, 1.0);

  if (clip.w <= 0.05) {
    return vec3f(0.0);
  }

  let uv = screenToUv(clip.xy / clip.w);

  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) {
    return vec3f(0.0);
  }

  let velocity = textureSampleLevel(flowField, flowSampler, uv, 0.0).xy * frame.flow.xy;
  let span = 2.0 * camera.position.w * clip.w;

  return (camera.right.xyz * velocity.x * camera.right.w - camera.up.xyz * velocity.y) * span;
}

fn moveGrain(index: u32, grain: Grain, home: vec3f) -> Grain {
  let previous = grain.offset;
  if (frame.flow.z <= 0.0 && all(previous == vec3f(0.0))) {
    return grain;
  }

  let delta = frame.clock.y;
  var offset = previous;
  if (frame.flow.z > 0.0) {
    let push = flowAt(home + offset);
    offset += push * frame.flow.z * mix(0.4, 1.6, fract(grain.seed * 41.7)) * delta;
  }

  offset *= exp(-frame.flow.w * delta) * min(1.0, frame.pointer.z / max(length(offset), 1e-5));
  if (frame.flow.z <= 0.0 && length(offset) < 0.0002) {
    offset = vec3f(0.0);
  }

  var updated = grain;
  updated.velocity = (offset - previous) / delta;
  updated.offset = offset;
  if (any(offset != previous) || any(updated.velocity != grain.velocity)) {
    grains[index] = packMotion(updated);
  }
  return updated;
}

@compute @workgroup_size(256)
fn splat(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) local: u32) {
  let index = id.x;
  var quadCount = 0u;
  var slot = 0u;

  if (local == 0u) {
    atomicStore(&localCount, 0u);
  }

  workgroupBarrier();

  if (index < grainCount() && grainHasEnergy(index)) {
    var grain = staticGrain(index);
    let placed = grainPlaced(index, grain);
    if (advect) {
      grain = moveGrain(index, unpackMotion(grain, grains[index]), placed.position);
    }
    let projected = projectSprite(spriteFromGrain(placed, grain));

    if (projected.isVisible && dot(projected.color, vec3f(1.0)) > 0.0) {
      if (isSplat(projected)) {
        splatProjected(projected);
      } else {
        quadCount = 1u;
        slot = atomicAdd(&localCount, 1u);
      }
    }
  }

  workgroupBarrier();

  if (local == 0u) {
    let count = atomicLoad(&localCount);
    if (count > 0u) {
      localBase = atomicAdd(&drawArguments.instanceCount, count);
    }
  }

  workgroupBarrier();

  if (quadCount > 0u) {
    blurred[localBase + slot] = index;
  }
}
`,f=`${frameWGSL}

${geometryWGSL}

${grainWGSL}

const NEAR = 0.08;
const MAXIMUM_RADIUS = 18.0;
const SPLAT_RADIUS = 2.0;
const SPLAT_STREAK = 6.0;
const DRIFT_SHARE = 0.82;
const DRIFT_REACH = 0.08;

struct Sprite {
  head: vec4f,
  tail: vec4f,
  color: vec3f,
  size: f32,
  sharpOnly: f32,
}

struct Projected {
  center: vec2f,
  direction: vec2f,
  color: vec3f,
  radius: f32,
  halfLength: f32,
  clipZ: f32,
  clipW: f32,
  isVisible: bool,
}

fn transmittance(clip: vec4f, depth: f32) -> f32 {
  let screen = clip.xy / clip.w;
  let near = frame.froxel.x;
  let far = frame.froxel.y;
  let slice = log(max(depth, near) / near) / log(far / near);
  let coordinate = vec3f(screen * 0.5 + 0.5, clamp(slice, 0.0, 1.0));

  return textureSampleLevel(froxels, froxelSampler, coordinate, 0.0).x;
}

fn projectSprite(sprite: Sprite) -> Projected {
  var result: Projected;
  result.isVisible = false;

  let head = sprite.head;
  var tail = sprite.tail;

  if (head.z > -NEAR) {
    return result;
  }

  if (tail.z > -NEAR) {
    tail = head;
  }

  let projection = frame.cameras[0].projection;
  let clipHead = projection * head;
  let clipTail = projection * tail;
  let halfResolution = frame.resolution.xy * 0.5;
  let screenHead = clipHead.xy / clipHead.w * halfResolution;
  let screenTail = clipTail.xy / clipTail.w * halfResolution;

  if (any(abs(screenHead) > halfResolution + vec2f(MAXIMUM_RADIUS + 4.0))) {
    return result;
  }

  let depth = -head.z;
  let scale = projection[1][1] * halfResolution.y / depth;
  let sharp = max(sprite.size * scale, 0.35);
  let blur = min(abs(depth - frame.cameras[0].forward.w) * frame.lens.y * scale * (1.0 - sprite.sharpOnly), MAXIMUM_RADIUS);
  var radius = sqrt(sharp * sharp + blur * blur);
  var energy = (sharp * sharp) / (radius * radius) / (1.0 + blur * 0.08);

  if (radius < 1.0) {
    energy *= radius * radius;
    radius = 1.0;
  }

  let axis = screenHead - screenTail;
  let axisLength = length(axis);
  let halfLength = min(axisLength * 0.5, 5.0);

  energy *= (radius / (radius + halfLength)) * smoothstep(0.5, 1.6, depth);

  result.isVisible = true;
  result.direction = select(vec2f(1.0, 0.0), axis / max(axisLength, 0.0001), axisLength > 0.001);
  result.center = screenHead - result.direction * halfLength;
  result.color = sprite.color * energy * transmittance(clipHead, depth - 0.09);
  result.radius = radius;
  result.halfLength = halfLength;
  result.clipZ = clipHead.z;
  result.clipW = clipHead.w;

  return result;
}

fn spriteFromGrain(placed: Placed, grain: Grain) -> Sprite {
  let home = placed.position;
  let star = placed.star;
  let isDrifting = step(DRIFT_SHARE, fract(grain.seed * 29.3));
  let driftRate = 0.03 + 0.05 * fract(grain.seed * 5.1);
  let driftPhase = fract(frame.clock.x * driftRate + grain.seed * 13.1);
  let away = normalize(home - star + vec3f(0.0001));
  let drift = away * driftPhase * DRIFT_REACH * isDrifting;
  let position = home + grain.offset + drift;
  let driftFade = mix(1.0, sin(driftPhase * 3.14159265), isDrifting);
  let camera = frame.cameras[0];
  let cosine = dot(normalize(position - star), normalize(camera.position.xyz - position));
  let forward = 0.55;
  let scatter = 1.0 + forward * forward - 2.0 * forward * cosine;
  let phase = (1.0 - forward * forward) / (scatter * sqrt(scatter));

  var sprite: Sprite;
  sprite.head = camera.view * vec4f(position, 1.0);
  sprite.tail = sprite.head;
  if (any(grain.velocity != vec3f(0))) {
    let lagged = position - grain.velocity * frame.stage.z;
    sprite.tail = camera.view * vec4f(lagged, 1.0);
  }
  sprite.color = placed.color * placed.energy * mix(1.0, phase, 0.5) * driftFade * frame.lens.w;
  sprite.size = frame.lens.z * grain.size * placed.scale;
  sprite.sharpOnly = placed.flight;

  return sprite;
}

fn isSplat(projected: Projected) -> bool {
  let ratio = max(frame.resolution.z, 1.0);
  return projected.radius <= SPLAT_RADIUS * ratio && projected.halfLength <= SPLAT_STREAK * ratio;
}


@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> grains: array<GrainMotion>;
@group(0) @binding(4) var<storage, read> homes: array<vec2u>;
@group(0) @binding(2) var froxels: texture_3d<f32>;
@group(0) @binding(3) var froxelSampler: sampler;
@group(0) @binding(5) var<storage, read> blurred: array<u32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) color: vec3f,
  @location(2) @interpolate(flat) halfLength: f32,
}

const CORNERS = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0));

fn hidden() -> VertexOutput {
  var out: VertexOutput;
  out.position = vec4f(0.0, 0.0, 2.0, 1.0);
  return out;
}

fn emit(projected: Projected, corner: vec2f) -> VertexOutput {
  if (!projected.isVisible) {
    return hidden();
  }

  let halfResolution = frame.resolution.xy * 0.5;
  let normal = vec2f(-projected.direction.y, projected.direction.x);
  let extent = vec2f(projected.halfLength + projected.radius, projected.radius);
  let screen = projected.center + projected.direction * corner.x * extent.x + normal * corner.y * extent.y;

  var out: VertexOutput;
  out.color = projected.color;
  out.halfLength = projected.halfLength / projected.radius;
  out.local = corner * extent / projected.radius;
  out.position = vec4f(screen / halfResolution * projected.clipW, projected.clipZ, projected.clipW);

  return out;
}

@vertex
fn vsGrain(@builtin(instance_index) instance: u32, @builtin(vertex_index) vertex: u32) -> VertexOutput {
  let index = blurred[instance];

  var grain = staticGrain(index);
  if (frame.clock.w > 0.0) {
    grain = unpackMotion(grain, grains[index]);
  }
  return emit(projectSprite(spriteFromGrain(grainPlaced(index, grain), grain)), CORNERS[vertex]);
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let along = max(abs(in.local.x) - in.halfLength, 0.0);
  let distance = along * along + in.local.y * in.local.y;
  let falloff = max(1.0 - distance, 0.0);
  let taper = mix(0.35, 1.0, saturate(in.local.x / (in.halfLength + 1.0) * 0.5 + 0.5));

  return vec4f(in.color * falloff * falloff * taper * 3.0, 1.0);
}
`;function p(e,t,n){return Math.min(Math.max(e,t),n)}function m(e,t,n){return e+(t-e)*n}function h(e,t){return 1-Math.exp(-e*t)}function v(e,t,n){let r=n*Math.PI/180,i=t*Math.cos(r),a=t*Math.sin(r),o=(e+.3963377774*i+.2158037573*a)**3,s=(e-.1055613458*i-.0638541728*a)**3,c=(e-.0894841775*i-1.291485548*a)**3;return[p(4.0767416621*o-3.3077115913*s+.2309699292*c,0,1),p(-1.2684380046*o+2.6097574011*s-.3413193965*c,0,1),p(-.0041960863*o-.7034186147*s+1.707614701*c,0,1)]}var b=[[`viewProjection`,16],[`view`,16],[`projection`,16],[`position`,4],[`right`,4],[`up`,4],[`forward`,4]],x=b.reduce((e,[,t])=>e+t,0),S=[[`cameras`,x*2],[`resolution`,4],[`clock`,4],[`lens`,4],[`pointer`,4],[`flow`,4],[`slide`,4],[`fromStar`,4],[`toStar`,4],[`fromColors`,24],[`toColors`,24],[`stage`,4],[`froxel`,4],[`placement`,4],[`placementStar`,4],[`light`,4],[`accent`,4],[`tone`,4],[`soften`,4],[`slots`,4]];function C(e){let t={},n=0;for(let[r,i]of e)t[r]=n,n+=i;return t}var ee=C(b),te=C(S),ne=S.reduce((e,[,t])=>e+t,0);function w(e,t,n){e.set(n,te[t])}function T(e,t,n,r){e.set(r,te.cameras+t*x+ee[n])}var re=class{offset=[0,0];options;phase;roll=0;rollTarget=0;smoothed=[0,0];wobble=[0,0,0];constructor(e,t=.7){this.options=e,this.phase=t}update(e,t,n,r,i){let{follow:a,move:o,roll:s,rollFollow:c,rollSpeed:l,settle:u,wobble:d,wobbleSpeed:f}=this.options;for(let t=0;t<2;t++){let r=e[t]*o[t]*i;this.smoothed[t]=this.smoothed[t]+(r-this.smoothed[t])*h(u,n),this.offset[t]=this.offset[t]+(this.smoothed[t]-this.offset[t])*h(a,n)}let m=p(Math.abs(t)/l,0,1),g=s*Math.PI/180*m*Math.sign(t)*i;this.rollTarget+=(g-this.rollTarget)*h(c,n),this.roll+=(this.rollTarget-this.roll)*h(c*3.5,n);let _=this.phase,v=f,y=r*1e3,b=Math.cos(_+y*75e-5*v)*(_+Math.sin(y*95e-5*v)*200),x=Math.sin(Math.asin(Math.cos(_+y*85e-5*v)))*(Math.sin(_+y*75e-5*v)*150);b*=Math.sin(_+y*75e-5*v)*2*Math.cos(_+y*75e-5*v)*1.1,x*=Math.cos(_+y*65e-5*v)*1.75*Math.sin(_+y*25e-5*v)*1.15;let S=Math.sin(_+b*.0025)*100,C=d*.001*i,ee=[b*C,x*C,S*C];for(let e=0;e<3;e++)this.wobble[e]=this.wobble[e]+(ee[e]-this.wobble[e])*h(4.2,n)}};function ie(e,t,n,r){let i=1/Math.tan(e/2),a=1/(n-r),o=new Float32Array(16);return o[0]=i/t,o[5]=i,o[10]=r*a,o[11]=-1,o[14]=r*n*a,o}function ae(e,t,n){let r=O(E(e,t)),i=O(D(n,r)),a=D(r,i),o=new Float32Array(16);return o[0]=i[0],o[1]=a[0],o[2]=r[0],o[4]=i[1],o[5]=a[1],o[6]=r[1],o[8]=i[2],o[9]=a[2],o[10]=r[2],o[12]=-se(i,e),o[13]=-se(a,e),o[14]=-se(r,e),o[15]=1,o}function oe(e,t){let n=new Float32Array(16);for(let r=0;r<4;r++)for(let i=0;i<4;i++){let a=0;for(let n=0;n<4;n++)a+=(e[n*4+i]??0)*(t[r*4+n]??0);n[r*4+i]=a}return n}function E(e,t){return[e[0]-t[0],e[1]-t[1],e[2]-t[2]]}function D(e,t){return[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]]}function se(e,t){return e[0]*t[0]+e[1]*t[1]+e[2]*t[2]}function O(e){let t=Math.hypot(e[0],e[1],e[2])||1;return[e[0]/t,e[1]/t,e[2]/t]}var k=[144,136,96],A=[240,144,112],ce=6*2**20,j=[{
  gradient: [[.28,.13,31],[.43,.17,37],[.57,.18,47],[.74,.15,65],[.90,.10,82]],
  dust:.42,exposure:1,grainScale:1,name:`Pillars of Creation`,shadow:1,
  shot:{eye:[0,-.5,5.6],focus:5.4,target:[.1,-.1,-.2]},
  slug:`pillars-of-creation`,soften:0,star:[.42,1.63,-1.02],starPower:3,toneCap:1,toneGain:1,toneOffset:0
}],M={camera:{fov:38},flight:{spread:.55,swirl:.35},fluid:{curl:14,follow:18,force:.8,idle:6,iterations:16,pressure:.8,radius:.06,resolution:128,velocityFade:1.4},gaze:{follow:2.4,move:[.05,.035],roll:2.5,rollFollow:1.2,rollSpeed:1.6,settle:60,wobble:.025,wobbleSpeed:1},grade:{aberration:0,bloom:.06,bloomRadius:1,bloomThreshold:2.2,contrast:1.04,exposure:1,grainScale:1,grain:.012,saturation:1.4,sharpen:0,vignette:.55},lens:{aperture:.0035,intensity:.09,size:.0019},light:{absorption:11,ambient:.1,falloff:.25,shadow:16},intro:{duration:4.2},pointer:{heal:2.2,reach:.28,strength:.22},slide:{snap:2.6},sparkle:1,wheel:{commit:.15,follow:10,page:600,settle:160}};function N(e,t){return(e%t+t)%t}var de=class{cache=new Map;device;identities=new WeakMap;next=0;constructor(e){t(this),this.device=e}identity(e){let t=this.identities.get(e);return t===void 0&&(t=this.next++,this.identities.set(e,t)),t}key(e,t){let n=t.map(({binding:e,resource:t})=>{let n=`buffer`in t?t.buffer:t;return`${e}:${this.identity(n)}`});return`${this.identity(e)}|${n.join(`,`)}`}get(e,t){let n=this.key(e,t),r=this.cache.get(n);return r||(r=this.device.createBindGroup({entries:t,layout:e}),this.cache.set(n,r)),r}clear(){this.cache.clear()}},fe=`struct Uniforms {
  texel: vec2f,
  delta: f32,
  fade: f32,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tVelocity: texture_2d<f32>;
@group(0) @binding(3) var tSource: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let velocity = textureSampleLevel(tVelocity, fluidSampler, in.uv, 0.0).xy;
  let moved = textureSampleLevel(tSource, fluidSampler, in.uv - uniforms.delta * velocity * uniforms.texel, 0.0);
  return moved / (1.0 + uniforms.fade * uniforms.delta);
}
`,pe=`struct Uniforms {
  texel: vec2f,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tVelocity: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn sampleVelocity(uv: vec2f) -> vec2f {
  return textureSampleLevel(tVelocity, fluidSampler, uv, 0.0).xy;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let texel = uniforms.texel;
  let left = sampleVelocity(in.uv - vec2f(texel.x, 0.0)).y;
  let right = sampleVelocity(in.uv + vec2f(texel.x, 0.0)).y;
  let top = sampleVelocity(in.uv + vec2f(0.0, texel.y)).x;
  let bottom = sampleVelocity(in.uv - vec2f(0.0, texel.y)).x;

  return vec4f(0.5 * (right - left - top + bottom), 0.0, 0.0, 1.0);
}
`,me=`struct Uniforms {
  texel: vec2f,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tVelocity: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn sampleVelocity(uv: vec2f) -> vec2f {
  return textureSampleLevel(tVelocity, fluidSampler, uv, 0.0).xy;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let texel = uniforms.texel;
  let center = sampleVelocity(in.uv);
  var left = sampleVelocity(in.uv - vec2f(texel.x, 0.0)).x;
  var right = sampleVelocity(in.uv + vec2f(texel.x, 0.0)).x;
  var top = sampleVelocity(in.uv + vec2f(0.0, texel.y)).y;
  var bottom = sampleVelocity(in.uv - vec2f(0.0, texel.y)).y;

  if (in.uv.x - texel.x < 0.0) {
    left = -center.x;
  }

  if (in.uv.x + texel.x > 1.0) {
    right = -center.x;
  }

  if (in.uv.y + texel.y > 1.0) {
    top = -center.y;
  }

  if (in.uv.y - texel.y < 0.0) {
    bottom = -center.y;
  }

  return vec4f(0.5 * (right - left + top - bottom), 0.0, 0.0, 1.0);
}
`,he=`struct Uniforms {
  texel: vec2f,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tPressure: texture_2d<f32>;
@group(0) @binding(3) var tVelocity: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn samplePressure(uv: vec2f) -> f32 {
  return textureSampleLevel(tPressure, fluidSampler, uv, 0.0).x;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let texel = uniforms.texel;
  let left = samplePressure(in.uv - vec2f(texel.x, 0.0));
  let right = samplePressure(in.uv + vec2f(texel.x, 0.0));
  let top = samplePressure(in.uv + vec2f(0.0, texel.y));
  let bottom = samplePressure(in.uv - vec2f(0.0, texel.y));
  let current = textureSampleLevel(tVelocity, fluidSampler, in.uv, 0.0);

  return vec4f(current.xy - vec2f(right - left, top - bottom), current.zw);
}
`,ge=`struct Uniforms {
  texel: vec2f,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tPressure: texture_2d<f32>;
@group(0) @binding(3) var tDivergence: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn samplePressure(uv: vec2f) -> f32 {
  return textureSampleLevel(tPressure, fluidSampler, uv, 0.0).x;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let texel = uniforms.texel;
  let left = samplePressure(in.uv - vec2f(texel.x, 0.0));
  let right = samplePressure(in.uv + vec2f(texel.x, 0.0));
  let top = samplePressure(in.uv + vec2f(0.0, texel.y));
  let bottom = samplePressure(in.uv - vec2f(0.0, texel.y));
  let divergence = textureSampleLevel(tDivergence, fluidSampler, in.uv, 0.0).x;

  return vec4f((left + right + top + bottom - divergence) * 0.25, 0.0, 0.0, 1.0);
}
`,_e=`struct Uniforms {
  value: f32,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tSource: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  return textureSampleLevel(tSource, fluidSampler, in.uv, 0.0) * uniforms.value;
}
`,ve=`struct Uniforms {
  pointA: vec2f,
  pointB: vec2f,
  value: vec4f,
  aspect: f32,
  radius: f32,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tSource: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn capsule(uv: vec2f, radius: f32) -> f32 {
  let aspect = vec2f(uniforms.aspect, 1.0);
  let point = uv * aspect;
  let start = uniforms.pointA * aspect;
  let along = uniforms.pointB * aspect - start;
  let amount = clamp(dot(point - start, along) / max(dot(along, along), 1e-8), 0.0, 1.0);
  let distance = length(point - start - along * amount);
  return exp(-distance * distance / (radius * radius));
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let base = textureSampleLevel(tSource, fluidSampler, in.uv, 0.0);
  let added = base + uniforms.value * capsule(in.uv, uniforms.radius);
  return vec4f(added.xyz, min(added.w, 1.2));
}
`,ye=`struct Uniforms {
  texel: vec2f,
  curl: f32,
  delta: f32,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var fluidSampler: sampler;
@group(0) @binding(2) var tVelocity: texture_2d<f32>;
@group(0) @binding(3) var tCurl: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn sampleCurl(uv: vec2f) -> f32 {
  return textureSampleLevel(tCurl, fluidSampler, uv, 0.0).x;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let texel = uniforms.texel;
  let left = sampleCurl(in.uv - vec2f(texel.x, 0.0));
  let right = sampleCurl(in.uv + vec2f(texel.x, 0.0));
  let top = sampleCurl(in.uv + vec2f(0.0, texel.y));
  let bottom = sampleCurl(in.uv - vec2f(0.0, texel.y));
  let center = sampleCurl(in.uv);
  var force = 0.5 * vec2f(abs(top) - abs(bottom), abs(right) - abs(left));

  force = force / (length(force) + 0.0001) * uniforms.curl * center;
  force.y = -force.y;

  let current = textureSampleLevel(tVelocity, fluidSampler, in.uv, 0.0);

  return vec4f(clamp(current.xy + force * uniforms.delta, vec2f(-1000.0), vec2f(1000.0)), current.zw);
}
`,P=`rgba16float`,be=1/240,xe=1/30,Se=48,Ce={advect:fe,curl:pe,divergence:me,gradient:he,pressure:ge,scale:_e,splat:ve,vorticity:ye},we=GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST,Te=class{read;write;constructor(e,t,n,r){this.read=e.createTexture({format:P,label:`${t}-0`,size:[n,r],usage:we}),this.write=e.createTexture({format:P,label:`${t}-1`,size:[n,r],usage:we})}swap(){[this.read,this.write]=[this.write,this.read]}destroy(){this.read.destroy(),this.write.destroy()}},Ee=class{aspect=1;bindGroups=new Map;device;idle=1/0;pipelines={};pointer={isReady:!1,position:[.5,.5],previous:[.5,.5]};sampler;scratch=new Float32Array(Se/4);size=[1,1];uniforms={};views=new Map;constructor(e){t(this),this.device=e,this.sampler=e.createSampler({addressModeU:`clamp-to-edge`,addressModeV:`clamp-to-edge`,magFilter:`linear`,minFilter:`linear`});for(let t of Object.keys(Ce))this.uniforms[t]=e.createBuffer({label:`fluid-${t}`,size:Se,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})}get isActive(){return this.idle<=M.fluid.idle}async create(){let e=await Promise.all(Object.entries(Ce).map(async([e,t])=>{let n=this.device.createShaderModule({code:t,label:`fluid-${e}`});return[e,await this.device.createRenderPipelineAsync({fragment:{entryPoint:`fs`,module:n,targets:[{format:P}]},label:`fluid-${e}`,layout:`auto`,primitive:{topology:`triangle-list`},vertex:{entryPoint:`vs`,module:n}})]}));this.pipelines=Object.fromEntries(e)}onResize(e,t){let{resolution:n}=M.fluid,r=Math.round(n*Math.max(e,t)/Math.max(1,Math.min(e,t))),i=e>t?[r,n]:[n,r];if(this.aspect=e/Math.max(1,t),i[0]===this.size[0]&&i[1]===this.size[1]&&this.velocity)return!1;for(let e of[this.curl,this.divergence])e?.destroy();this.pressure?.destroy(),this.velocity?.destroy(),this.bindGroups.clear(),this.views.clear(),this.size=i;let[a,o]=i,s=e=>this.device.createTexture({format:P,label:e,size:[a,o],usage:we});return this.curl=s(`fluid-curl`),this.divergence=s(`fluid-divergence`),this.pressure=new Te(this.device,`fluid-pressure`,a,o),this.velocity=new Te(this.device,`fluid-velocity`,a,o),this.writeGridUniforms(),this.clear(),!0}
  writeGridUniforms() {
    const cell = this.size.map(size => 1 / size);
    for (const pass of ["curl", "divergence", "gradient", "pressure"]) this.write(pass, cell);
    this.write("scale", [M.fluid.pressure]);
  }view(e){let t=this.views.get(e);return t||(t=e.createView(),this.views.set(e,t)),t}clear(){let e=this.device.createCommandEncoder({label:`fluid-clear`});for(let t of[this.velocity.read,this.velocity.write,this.pressure.read,this.pressure.write])e.beginRenderPass({colorAttachments:[{loadOp:`clear`,storeOp:`store`,view:this.view(t)}]}).end();this.device.queue.submit([e.finish()]),this.idle=1/0,this.pointer.isReady=!1}write(e,t){for(let e=0;e<t.length;e++)this.scratch[e]=t[e];this.device.queue.writeBuffer(this.uniforms[e],0,this.scratch,0,t.length)}run(e,t,n,r){let i=this.pipelines[t],a=t;for(let e of r)a+=`|${e.label}`;let o=this.bindGroups.get(a);o||(o=this.device.createBindGroup({entries:[{binding:0,resource:{buffer:this.uniforms[t]}},{binding:1,resource:this.sampler},...r.map((e,t)=>({binding:t+2,resource:this.view(e)}))],layout:i.getBindGroupLayout(0)}),this.bindGroups.set(a,o));let s=e.beginRenderPass({colorAttachments:[{loadOp:`clear`,storeOp:`store`,view:this.view(n)}],label:`fluid-${t}`});s.setPipeline(i),s.setBindGroup(0,o),s.draw(3),s.end()}splat(e,t,n){let{follow:r,force:i,radius:a}=M.fluid,{pointer:o}=this;o.isReady||=(o.position=[...n],o.previous=[...n],!0),o.previous=[...o.position];let s=h(r,t);o.position=o.position.map((e,t)=>e+(n[t]-e)*s);let[c,l]=o.previous,[u,d]=o.position,f=u-c,p=d-l;if(f*f+p*p<1e-10)return;this.idle=0;let m=Math.min(Math.hypot(f*this.aspect,p)/(a*1.8),1),g=i/t;this.write(`splat`,[c,l,u,d,f*this.size[0]*g*m,p*this.size[1]*g*m,0,0,this.aspect,a]),this.run(e,`splat`,this.velocity.write,[this.velocity.read]),this.velocity.swap()}update(e,t,n){if(t<=0)return;let r=Math.min(Math.max(t,be),xe),{curl:i,iterations:a,velocityFade:s}=M.fluid,c=[1/this.size[0],1/this.size[1]];if(this.idle+=t,n?this.splat(e,r,n):this.pointer.isReady=!1,!this.isActive)return;this.write(`advect`,[...c,r,s]),this.write(`vorticity`,[...c,i,r]),this.run(e,`curl`,this.curl,[this.velocity.read]),this.run(e,`vorticity`,this.velocity.write,[this.velocity.read,this.curl]),this.velocity.swap(),this.run(e,`divergence`,this.divergence,[this.velocity.read]),this.run(e,`scale`,this.pressure.write,[this.pressure.read]),this.pressure.swap();for(let t=0;t<a;t++)this.run(e,`pressure`,this.pressure.write,[this.pressure.read,this.divergence]),this.pressure.swap();this.run(e,`gradient`,this.velocity.write,[this.pressure.read,this.velocity.read]),this.velocity.swap(),this.run(e,`advect`,this.velocity.write,[this.velocity.read,this.velocity.read]),this.velocity.swap();}},De=`struct Post {
  grade: vec4f,
  lens: vec4f,
  bloom: vec4f,
  resolution: vec4f,
}

@group(0) @binding(0) var<uniform> post: Post;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn luminance(color: vec3f) -> f32 {
  return dot(color, vec3f(0.2126, 0.7152, 0.0722));
}


fn tap(uv: vec2f, offset: vec2f, texel: vec2f) -> vec3f {
  return textureSampleLevel(source, linearSampler, uv + texel * offset, 0.0).rgb;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let uv = in.uv;
  let texel = 1.0 / vec2f(textureDimensions(source));
  var color = tap(uv, vec2f(0.0), texel) * 0.125;

  color += (tap(uv, vec2f(-2.0, -2.0), texel) + tap(uv, vec2f(2.0, -2.0), texel) + tap(uv, vec2f(-2.0, 2.0), texel) +
    tap(uv, vec2f(2.0, 2.0), texel)) * 0.03125;
  color += (tap(uv, vec2f(0.0, -2.0), texel) + tap(uv, vec2f(-2.0, 0.0), texel) + tap(uv, vec2f(2.0, 0.0), texel) +
    tap(uv, vec2f(0.0, 2.0), texel)) * 0.0625;
  color += (tap(uv, vec2f(-1.0, -1.0), texel) + tap(uv, vec2f(1.0, -1.0), texel) + tap(uv, vec2f(-1.0, 1.0), texel) +
    tap(uv, vec2f(1.0, 1.0), texel)) * 0.125;

  return vec4f(color, 1.0);
}
`,Oe=`struct Post {
  grade: vec4f,
  lens: vec4f,
  bloom: vec4f,
  resolution: vec4f,
}

@group(0) @binding(0) var<uniform> post: Post;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn luminance(color: vec3f) -> f32 {
  return dot(color, vec3f(0.2126, 0.7152, 0.0722));
}


fn tap(uv: vec2f, offset: vec2f, texel: vec2f) -> vec3f {
  let color = min(textureSampleLevel(source, linearSampler, uv + offset * texel, 0.0).rgb, vec3f(64.0));

  return color / (1.0 + luminance(color));
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(source));
  var color = tap(in.uv, vec2f(-1.0, -1.0), texel) + tap(in.uv, vec2f(1.0, -1.0), texel) +
    tap(in.uv, vec2f(-1.0, 1.0), texel) + tap(in.uv, vec2f(1.0, 1.0), texel);

  color *= 0.25;
  color /= max(1.0 - luminance(color), 0.0001);

  let threshold = post.bloom.y;
  let knee = smoothstep(threshold, threshold + 0.8, luminance(color));

  return vec4f(color * knee, 1.0);
}
`,ke=`struct Post {
  grade: vec4f,
  lens: vec4f,
  bloom: vec4f,
  resolution: vec4f,
}

@group(0) @binding(0) var<uniform> post: Post;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn luminance(color: vec3f) -> f32 {
  return dot(color, vec3f(0.2126, 0.7152, 0.0722));
}


@group(0) @binding(3) var previous: texture_2d<f32>;

fn tap(uv: vec2f, offset: vec2f) -> vec3f {
  return textureSampleLevel(source, linearSampler, uv + offset, 0.0).rgb;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let offset = post.bloom.z / vec2f(textureDimensions(source));
  let uv = in.uv;
  var color = tap(uv, vec2f(0.0)) * 4.0;

  color += (tap(uv, vec2f(-offset.x, 0.0)) + tap(uv, vec2f(offset.x, 0.0))) * 2.0;
  color += (tap(uv, vec2f(0.0, -offset.y)) + tap(uv, vec2f(0.0, offset.y))) * 2.0;
  color += tap(uv, -offset) + tap(uv, offset);
  color += tap(uv, vec2f(-offset.x, offset.y)) + tap(uv, vec2f(offset.x, -offset.y));

  return vec4f(textureSampleLevel(previous, linearSampler, uv, 0.0).rgb + color / 16.0, 1.0);
}
`,Ae=`struct Post {
  grade: vec4f,
  lens: vec4f,
  bloom: vec4f,
  resolution: vec4f,
}

@group(0) @binding(0) var<uniform> post: Post;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}


fn luminance(color: vec3f) -> f32 {
  return dot(color, vec3f(0.2126, 0.7152, 0.0722));
}


@group(0) @binding(3) var bloomTexture: texture_2d<f32>;

const AGX_INPUT = mat3x3f(
  0.842479062253094, 0.0423282422610123, 0.0423756549057051,
  0.0784335999999992, 0.878468636469772, 0.0784336,
  0.0792237451477643, 0.0791661274605434, 0.879142973793104,
);

const AGX_OUTPUT = mat3x3f(
  1.19687900512017, -0.0528968517574562, -0.0529716355144438,
  -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
  -0.0990297440797205, -0.0989611768448433, 1.15107367264116,
);

fn agxContrast(value: vec3f) -> vec3f {
  let squared = value * value;
  let fourth = squared * squared;

  return 15.5 * fourth * squared - 40.14 * fourth * value + 31.96 * fourth - 6.868 * squared * value +
    0.4298 * squared + 0.1191 * value - 0.00232;
}

fn agx(color: vec3f) -> vec3f {
  let minimum = -12.47393;
  let maximum = 4.026069;
  var value = AGX_INPUT * max(color, vec3f(0.0));

  value = clamp(log2(max(value, vec3f(1e-10))), vec3f(minimum), vec3f(maximum));
  value = (value - minimum) / (maximum - minimum);
  value = agxContrast(value);
  value = mix(vec3f(dot(value, vec3f(0.2126, 0.7152, 0.0722))), value, post.grade.z);
  value = AGX_OUTPUT * value;

  return saturate(value);
}

// Fold the display gamma and sRGB transfer into a single power per channel.
fn toSrgb(value: vec3f) -> vec3f {
  let linearSegment = value <= vec3f(0.0727210);
  let exponent = select(vec3f(2.2 / 2.4), vec3f(2.2), linearSegment);
  let gain = select(vec3f(1.055), vec3f(12.92), linearSegment);
  let bias = select(vec3f(-0.055), vec3f(0.0), linearSegment);
  return pow(value, exponent) * gain + bias;
}

fn hash(point: vec2f) -> f32 {
  var value = fract(vec3f(point.xyx) * 0.1031);

  value += dot(value, value.yzx + 33.33);

  return fract((value.x + value.y) * value.z);
}

fn scene(uv: vec2f) -> vec3f {
  return textureSampleLevel(source, linearSampler, uv, 0.0).rgb;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
  let size = post.resolution.xy;
  let aspect = size.x / size.y;
  let uv = in.uv;
  let center = uv - 0.5;
  let distance = length(center * vec2f(aspect, 1.0));
  var color = textureLoad(source, vec2i(in.position.xy), 0).rgb;

  if (post.resolution.w != 0.0) {
    let texel = 1.0 / vec2f(textureDimensions(source));
    let neighbours = (scene(uv + vec2f(texel.x, 0.0)) + scene(uv - vec2f(texel.x, 0.0)) +
      scene(uv + vec2f(0.0, texel.y)) + scene(uv - vec2f(0.0, texel.y))) * 0.25;
    color = max(color + (color - neighbours) * post.resolution.w, vec3f(0.0));
  }
  if (post.lens.x != 0.0) {
    let split = center * distance * post.lens.x;
    let original = scene(uv);
    color += vec3f(scene(uv + split).r, original.g, scene(uv - split).b) - original;
  }

  color += textureSampleLevel(bloomTexture, linearSampler, uv, 0.0).rgb * post.bloom.x;
  color *= post.grade.x;
  color *= 1.0 - smoothstep(0.35, 1.2, distance) * post.grade.w;

  color = toSrgb(agx(color));
  color = (color - 0.5) * post.grade.y + 0.5;

  let seed = floor(in.uv * size) + fract(post.lens.z) * vec2f(1931.0, 2713.0);
  let grain = hash(seed) + hash(seed + 71.3) - 1.0;

  color += grain * post.lens.y + (hash(seed + 13.1) - 0.5) / 255.0;

  return vec4f(saturate(color), 1.0);
}
`,F=`rgba16float`,je=6,Me=16;function I(e,t,n,r){let i=e.createShaderModule({code:t,label:r});return e.createRenderPipeline({fragment:{entryPoint:`fs`,module:i,targets:[{format:n}]},label:r,layout:`auto`,primitive:{topology:`triangle-list`},vertex:{entryPoint:`vs`,module:i}})}var Ne=class{bloomDown=[];bindGroups;bloomUp=[];buffer;device;downsample;finalPipeline;prefilter;sampler;uniforms=new Float32Array(Me);upsample;layouts=new Map;constructor(e,t,n){this.bindGroups=n,this.device=e,this.buffer=e.createBuffer({label:`post`,size:64,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),this.sampler=e.createSampler({addressModeU:`clamp-to-edge`,addressModeV:`clamp-to-edge`,magFilter:`linear`,minFilter:`linear`}),this.prefilter=I(e,Oe,F,`bloom prefilter`),this.downsample=I(e,De,F,`bloom downsample`),this.upsample=I(e,ke,F,`bloom upsample`),this.finalPipeline=I(e,Ae,t,`final`)}target(e,t,n){let r=this.device.createTexture({format:F,label:n,size:[Math.max(e,1),Math.max(t,1)],usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});return{texture:r,view:r.createView()}}layoutOf(e){let t=this.layouts.get(e);return t||(t=e.getBindGroupLayout(0),this.layouts.set(e,t)),t}resize(e,t){this.bindGroups.clear();for(let e of[...this.bloomDown,...this.bloomUp])e.texture.destroy();this.bloomDown=[],this.bloomUp=[];let n=e,r=t;for(let e=0;e<je;e++)n=Math.max(Math.floor(n/2),1),r=Math.max(Math.floor(r/2),1),this.bloomDown.push(this.target(n,r,`bloom down ${e}`)),this.bloomUp.push(this.target(n,r,`bloom up ${e}`))}write(e,t,n,r){let{uniforms:i}=this;i.set([e.exposure,e.contrast,e.saturation,e.vignette],0),i.set([e.aberration,e.grain,t,0],4),i.set([e.bloom,e.bloomThreshold,e.bloomRadius,0],8),i.set([n,r,1/r,e.sharpen],12),this.device.queue.writeBuffer(this.buffer,0,i)}pass(e,t,n,r){let i=this.bindGroups.get(this.layoutOf(t),r),a=e.beginRenderPass({colorAttachments:[{clearValue:[0,0,0,1],loadOp:`clear`,storeOp:`store`,view:n}]});a.setPipeline(t),a.setBindGroup(0,i),a.draw(3),a.end()}render(e,t,n){let r=t,i=e=>[{binding:0,resource:{buffer:this.buffer}},{binding:1,resource:this.sampler},{binding:2,resource:e}];this.pass(e,this.prefilter,this.bloomDown[0].view,i(r));for(let t=1;t<je;t++){let n=this.bloomDown[t-1],r=this.bloomDown[t];this.pass(e,this.downsample,r.view,i(n.view).slice(1))}let a=this.bloomDown[5];for(let t=4;t>=0;t--){let n=this.bloomUp[t],r=this.bloomDown[t];this.pass(e,this.upsample,n.view,[...i(a.view),{binding:3,resource:r.view}]),a=n}this.pass(e,this.finalPipeline,n,[...i(r),{binding:3,resource:a.view}])}},Pe=4,Fe=class{device;isCopied=!1;isPending=!1;milliseconds={compute:0,scene:0};querySet;readback;resolveBuffer;constructor(e){t(this),this.device=e,this.querySet=e.createQuerySet({count:Pe,label:`timing`,type:`timestamp`}),this.resolveBuffer=e.createBuffer({label:`timing resolve`,size:32,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC}),this.readback=e.createBuffer({label:`timing readback`,size:32,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})}get computeWrites(){return{beginningOfPassWriteIndex:0,endOfPassWriteIndex:1,querySet:this.querySet}}get sceneWrites(){return{beginningOfPassWriteIndex:2,endOfPassWriteIndex:3,querySet:this.querySet}}resolve(e){this.isPending||(e.resolveQuerySet(this.querySet,0,Pe,this.resolveBuffer,0),e.copyBufferToBuffer(this.resolveBuffer,0,this.readback,0,32),this.isCopied=!0)}afterSubmit(){this.isCopied&&(this.isCopied=!1,this.isPending=!0,this.readback.mapAsync(GPUMapMode.READ).then(()=>{let[e,t,n,r]=new BigUint64Array(this.readback.getMappedRange());t&&e&&t>e&&(this.milliseconds.compute=Number(t-e)/1e6),r&&n&&r>n&&(this.milliseconds.scene=Number(r-n)/1e6),this.readback.unmap(),this.isPending=!1}).catch(()=>{this.isPending=!1}))}},Ie=1/60,Le=1/30,Re=12,ze=8,Be=.3,Ve=14,He=.3,Ue=.35,We=new Uint32Array([4,0,0,0]),Ge=4,Ke=k.reduce((e,t)=>e*Math.floor(t/Ge),1),qe=110,L=new URLSearchParams(window.location.search);const mountainPalette = [...j[0].gradient.flatMap(stop => [...v(...stop), 1]), 0, 0, 0, 0];
var Ye=class{bindGroups;element;focus=j.map(({shot:e})=>e.focus);focusOverride=null;frameData=new Float32Array(ne);frameIndex=0;gaze=new re(M.gaze);grainCount=Number(L.get(`grains`))||ce;intro=He;isCapture=L.has(`capture`);isDestroyed=!1;isPrepared=false;frameRequest=null;needsResize=false;last=0;lastGaze=0;motion=1;onFailure;page=0;placement=null;pointer={isDown:!1,isInside:!1,position:[.5,.5]};probePending=!1;ready;reducedMotion=window.matchMedia(`(prefers-reduced-motion: reduce)`);requestedRatio=Number(L.get(`ratio`))||0;size={height:1,width:1};slider={amount:0,position:this.page,step:0,target:this.page};slotPages=[this.page,N(this.page+1,j.length)];startTime=Number(L.get(`time`))||0;time=0;timing=null;grainSettlingTime=0;constructor({element:e,onFailure:n}){t(this),this.element=e,this.onFailure=n,this.onReducedMotionChange(),this.reducedMotion.addEventListener(`change`,this.onReducedMotionChange),this.ready=this.create().catch(e=>{console.error(e),this.fail()})}get currentPage(){return j[this.page]}volumeOf(e){return this.volumes[this.slotPages[e]]}pageOf(e){return j[this.slotPages[e]]}get computeMilliseconds(){return this.timing?.milliseconds.compute??0}get sceneMilliseconds(){return this.timing?.milliseconds.scene??0}async create(){let e=await navigator.gpu.requestAdapter({powerPreference:`high-performance`});if(!e)throw Error(`No WebGPU adapter.`);let t=L.has(`profile`),n=t&&e.features.has(`timestamp-query`)?[`timestamp-query`]:[],r=ze*j.length,i=this.grainCount*Math.max(Re,r);e.limits.maxStorageBufferBindingSize<i&&(this.grainCount=Math.floor(e.limits.maxStorageBufferBindingSize/Math.max(Re,r)/256)*256),this.device=await e.requestDevice({label:`nebula`,requiredFeatures:n,requiredLimits:{maxBufferSize:Math.min(e.limits.maxBufferSize,Math.max(i,268435456)),maxStorageBufferBindingSize:Math.min(e.limits.maxStorageBufferBindingSize,Math.max(i,0x8000000))}}),this.device.lost.then(()=>{this.isDestroyed||this.fail()}),this.device.addEventListener(`uncapturederror`,e=>{console.error(e.error.message)}),t&&this.device.features.has(`timestamp-query`)&&(this.timing=new Fe(this.device)),this.format=navigator.gpu.getPreferredCanvasFormat(),this.context=this.element.getContext(`webgpu`),this.context.configure({alphaMode:`opaque`,device:this.device,format:this.format}),this.bindGroups=new de(this.device),this.fluid=new Ee(this.device),this.createResources(),await Promise.all([this.createPipelines(),this.fluid.create(),this.loadPillarMask()]),this.isDestroyed||(this.post=new Ne(this.device,this.format,this.bindGroups),this.onResize(),this.addEventListeners(),this.prepare(),await this.device.queue.onSubmittedWorkDone(),await this.showScene())}
  async showScene() {
    if (this.isDestroyed) return;
    if (!this.isCapture && !this.sceneVisible) this.intro = 1;
    this.onLoopFrame(0);
    if (this.startTime > 0) this.advance(this.startTime);
    await this.device.queue.onSubmittedWorkDone();
    if (this.isDestroyed) return;
    this.isPrepared = true;
    if (this.isCapture) {
      this.startCapture();
    } else {
      document.documentElement.classList.add('is-ready');
      this.syncAnimation();
    }
  }advance(e){let t=Math.ceil(e/Ie);for(let e=0;e<t;e++)this.onLoopFrame(Ie)}startCapture(){document.documentElement.classList.add(`is-capture`,`is-ready`);let e=window;e.capture={frame:async()=>{this.onLoopFrame(Ie),await this.device.queue.onSubmittedWorkDone()}}}fail(){
    this.isDestroyed = true;
    this.syncAnimation();
    this.onFailure();
  }async loadPillarMask() {
    const response = await fetch(new URL('./pillars-distance.png', import.meta.url));
    if (!response.ok) throw new Error('The NASA pillar profile could not be loaded.');
    const bitmap = await createImageBitmap(await response.blob(), {colorSpaceConversion:'none'});
    try {
      const size = [bitmap.width, bitmap.height];
      const texture = this.device.createTexture({
        label: 'NASA pillar profile',
        size,
        format: 'rgba8unorm',
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      this.device.queue.copyExternalImageToTexture({source:bitmap}, {texture}, size);
      this.pillarMask = texture.createView();
    } finally {
      bitmap.close();
    }
  }
  createResources(){let{device:e}=this;this.frameBuffer=e.createBuffer({label:`frame`,size:ne*4,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),this.grainBuffer=e.createBuffer({label:`grains`,size:this.grainCount*Re,usage:GPUBufferUsage.STORAGE}),this.cellBuffer=e.createBuffer({label:`cells`,size:Ke*8,usage:GPUBufferUsage.STORAGE}),this.totalBuffer=e.createBuffer({label:`totals`,size:Ke*4,usage:GPUBufferUsage.STORAGE}),this.homeBuffer=e.createBuffer({label:`homes`,size:this.grainCount*ze*j.length,usage:GPUBufferUsage.STORAGE}),this.probeBuffer=e.createBuffer({label:`probe`,size:16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),this.blurredBuffer=e.createBuffer({label:`blurred`,size:this.grainCount*8,usage:GPUBufferUsage.STORAGE}),this.drawBuffer=e.createBuffer({label:`draw arguments`,size:16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.INDIRECT|GPUBufferUsage.COPY_DST}),this.probeReadback=e.createBuffer({label:`probe readback`,size:16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),this.linearSampler=e.createSampler({addressModeU:`clamp-to-edge`,addressModeV:`clamp-to-edge`,addressModeW:`clamp-to-edge`,magFilter:`linear`,minFilter:`linear`});let t=(t,n)=>{let r=e.createTexture({dimension:`3d`,format:`rgba16float`,label:n,size:t,usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING});return{texture:r,view:r.createView()}};this.volumes=j.map(({slug:e})=>t(k,`volume ${e}`)),this.lightVolume=t(k,`light`),this.froxels=t(A,`froxels`)}async createPipelines(){let{device:e}=this,t=(t,n)=>e.createShaderModule({code:t,label:n}),m=t(f,`sprites`),splatModule=t(d,`splat`),h=t(n,`background`),g=(t,n,constants)=>e.createComputePipelineAsync({compute:{entryPoint:n,module:t,constants},label:n,layout:`auto`}),_={alpha:{dstFactor:`one`,operation:`add`,srcFactor:`one`},color:{dstFactor:`one`,operation:`add`,srcFactor:`one`}},v=t=>e.createRenderPipelineAsync({fragment:{entryPoint:`fs`,module:m,targets:[{blend:_,format:F}]},label:t,layout:`auto`,primitive:{topology:`triangle-strip`},vertex:{entryPoint:t,module:m}}),y=t(u,`resolve`),b=t(i,`cells`),[x,S,C,ee,te,w,T,re,ie,ae,oe,E]=await Promise.all([g(t(r,`bake`),`bake`),g(b,`weigh`),g(b,`scan`),g(t(c,`place`),`place`),g(t(s,`illuminate`),`illuminate`),g(splatModule,`splat`,{advect:1}),g(t(a,`froxels`),`march`),g(t(l,`probe`),`probe`),g(splatModule,`splat`),v(`vsGrain`),e.createRenderPipelineAsync({fragment:{entryPoint:`fs`,module:h,targets:[{format:F}]},label:`background`,layout:`auto`,primitive:{topology:`triangle-list`},vertex:{entryPoint:`vs`,module:h}}),e.createRenderPipelineAsync({fragment:{entryPoint:`fs`,module:y,targets:[{blend:_,format:F}]},label:`resolve`,layout:`auto`,primitive:{topology:`triangle-list`},vertex:{entryPoint:`vs`,module:y}})]);this.backgroundPipeline=oe,this.bakePipeline=x,this.scanPipeline=C,this.weighPipeline=S,this.froxelPipeline=T,this.grainPipeline=ae,this.illuminatePipeline=te,this.placePipeline=ee,this.probePipeline=re,this.resolvePipeline=E,this.activeSplatPipeline=w,this.splatPipeline=ie}group(e,t){let n=[];return t.forEach((e,t)=>{e&&n.push({binding:t,resource:e})}),this.bindGroups.get(e.getBindGroupLayout(0),n)}get frameResource(){return{buffer:this.frameBuffer}}dispatchGrains(e,t,n){e.setPipeline(t),e.setBindGroup(0,this.group(t,n)),e.dispatchWorkgroups(Math.ceil(this.grainCount/256))}encodePlacement(e,t){let n=this.volumes[t.page],[r,i,a]=k,o=e=>Math.ceil(e/4);t.chunk<8?(e.setPipeline(this.bakePipeline),e.setBindGroup(0,this.group(this.bakePipeline,[this.frameResource,n.view,this.pillarMask,this.linearSampler])),e.dispatchWorkgroups(o(r),o(i),o(a/8))):t.chunk<12?(e.setPipeline(this.illuminatePipeline),e.setBindGroup(0,this.group(this.illuminatePipeline,[this.frameResource,n.view,this.linearSampler,this.lightVolume.view])),e.dispatchWorkgroups(o(r),o(i),o(a/4))):t.chunk===12?(e.setPipeline(this.weighPipeline),e.setBindGroup(0,this.group(this.weighPipeline,[null,n.view,this.lightVolume.view,{buffer:this.cellBuffer}])),e.dispatchWorkgroups(...k.map(e=>Math.ceil(e/Ge/4)))):t.chunk===13?(e.setPipeline(this.scanPipeline),e.setBindGroup(0,this.group(this.scanPipeline,[null,n.view,null,{buffer:this.cellBuffer},{buffer:this.totalBuffer}])),e.dispatchWorkgroups(1)):(e.setPipeline(this.placePipeline),e.setBindGroup(0,this.group(this.placePipeline,[this.frameResource,{buffer:this.homeBuffer},n.view,this.linearSampler,this.lightVolume.view,{buffer:this.cellBuffer},{buffer:this.totalBuffer},this.pillarMask])),e.dispatchWorkgroups(Math.ceil(Math.ceil(this.grainCount/96)/256)))}prepare(){for(let e=0;e<j.length;e++)for(this.place(this.page+e);this.placement;){this.writeFrame(0);let e=this.device.createCommandEncoder({label:`place`}),t=e.beginComputePass({label:`place`});this.encodePlacement(t,this.placement),t.end(),this.device.queue.submit([e.finish()]),this.finishChunk()}this.intro=He}place(e){this.placement={chunk:0,page:N(e,j.length)}}finishChunk(){let{placement:e}=this;e&&(e.chunk++,e.chunk>=qe&&(this.placement=null))}addEventListeners(){window.addEventListener(`resize`,this.onWindowResize),window.addEventListener(`portfolio-visibility-change`,this.syncAnimation),document.addEventListener(`visibilitychange`,this.syncAnimation),window.addEventListener(`pointermove`,this.onPointerMove),window.addEventListener(`pointerdown`,this.onPointerDown),window.addEventListener(`pointerup`,this.onPointerUp),window.addEventListener(`pointercancel`,this.onPointerUp),document.documentElement.addEventListener(`pointerleave`,this.onPointerLeave)}onReducedMotionChange(){
    this.motion = this.reducedMotion.matches ? .35 : 1;
    this.syncAnimation();
  }
  onWindowResize() {
    if (!this.isCapture && !this.sceneVisible) {
      this.needsResize = true;
      return;
    }
    this.onResize();
  }
  onPointerMove(e){
    if ((!this.isCapture && !this.sceneVisible) || e.target?.closest?.('[data-interface]')) {
      this.onPointerLeave();
      return;
    }
    this.pointer.position = [e.clientX / window.innerWidth, e.clientY / window.innerHeight];
    this.pointer.isInside = true;
  }onPointerLeave(){this.pointer.isInside=!1}onPointerDown(e){
    if ((!this.isCapture && !this.sceneVisible) || e.target?.closest?.('[data-interface]')) return;
    this.onPointerMove(e);
    this.pointer.isDown = true;
  }onPointerUp(){this.pointer.isDown=!1,this.focusOverride=null}onResize(){let e=this.requestedRatio>0?this.requestedRatio:Math.min(window.devicePixelRatio||1,2),t=Math.max(1,Math.round(window.innerWidth*e)),n=Math.max(1,Math.round(window.innerHeight*e));this.size={height:n,width:t},this.element.width=t,this.element.height=n,this.hdr?.texture.destroy();let r=this.device.createTexture({format:F,label:`hdr`,size:[t,n],usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});this.hdr={texture:r,view:r.createView()},this.post.resize(t,n),this.fluid.onResize(window.innerWidth,window.innerHeight),this.accumulationBuffer?.destroy(),this.accumulationBuffer=this.device.createBuffer({label:`accumulation`,size:t*n*12,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})}get isPointerActive(){return this.pointer.isInside}updateGaze(e){let[t,n]=this.pointer.position,r=t*2-1,i=1-n*2,a=e>0?(r-this.lastGaze)/2/e:0;this.lastGaze=r,this.gaze.update([r,-i],this.isPointerActive?a:0,e,this.time,this.motion)}updateFocus(delta) {
    const target = this.focusOverride ?? this.currentPage.shot.focus;
    const follow = this.focusOverride === null ? 3 : 5;
    this.focus[0] += (target - this.focus[0]) * h(follow, delta);
  }writeCamera(e,t,n,r){let{frameData:i}=this,{shot:a}=this.pageOf(e),[o=0,s=0]=this.gaze.offset,[c=0,l=0,u=0]=this.gaze.wobble,d=Math.hypot(...E(a.target,a.eye)),f=O(E(a.target,a.eye)),p=O(D(f,[0,1,0])),m=D(p,f),h=o*d+c,g=s*d+l,_=this.gaze.roll,v=[0,1,2].map(e=>a.eye[e]+p[e]*h+m[e]*g+f[e]*u),y=[0,1,2].map(e=>m[e]*Math.cos(_)-p[e]*Math.sin(_)),b=ae(v,a.target,y),[x=0,S=0]=this.slotPages.map(e=>this.focus[e]);T(i,e,`viewProjection`,oe(t,b)),T(i,e,`view`,b),T(i,e,`projection`,t),T(i,e,`position`,[...v,n]),T(i,e,`right`,[b[0]??0,b[4]??0,b[8]??0,r]),T(i,e,`up`,[b[1]??0,b[5]??0,b[9]??0,0]),T(i,e,`forward`,[-(b[2]??0),-(b[6]??0),-(b[10]??0),e===0?x+(S-x)*this.slider.amount:S])}writeFrame(e, updateGrains=false){let{frameData:t,size:n}=this,r=n.width/n.height,i=Math.tan(M.camera.fov*Math.PI/360)*Math.max(1,1.1/r)**.75,a=ie(2*Math.atan(i),r,.05,120),{flight:o,grade:s,lens:c,light:l,pointer:u}=M,d=Math.ceil(this.grainCount/96),f=this.placement?j[this.placement.page]:this.pageOf(0),p=this.fluid.isActive?u.strength*this.motion:0;this.writeCamera(0,a,i,r);t.copyWithin(x,0,x);w(t,`resolution`,[n.width,n.height,n.width/window.innerWidth,this.frameIndex]),w(t,`clock`,[this.time,e,this.intro,Number(updateGrains)]),w(t,`lens`,[0,c.aperture*(1-.85*Math.sin(Math.PI*this.intro)),c.size,c.intensity*s.exposure]),w(t,`pointer`,[...this.pointer.position,u.reach,0]),w(t,`flow`,[1/(this.fluid.size[0]??1),1/(this.fluid.size[1]??1),p,u.heal]),w(t,`slide`,[this.slider.amount,this.slider.step,o.spread,o.swirl]),w(t,`fromStar`,[...this.pageOf(0).star,this.pageOf(0).grainScale]),w(t,`toStar`,[...this.pageOf(1).star,this.pageOf(1).grainScale]),w(t,`fromColors`,mountainPalette),w(t,`toColors`,mountainPalette),w(t,`stage`,[l.shadow*f.shadow,1,.012,M.sparkle]),w(t,`froxel`,[Be,Ve,0,0]),w(t,`placement`,this.placementField(d)),w(t,`placementStar`,[...f.star,f.starPower]),w(t,`light`,[l.absorption,l.falloff,l.ambient,f.dust]),w(t,`accent`,[0,0,0,f.exposure]),w(t,`tone`,[f.toneGain,f.toneCap,f.toneOffset,0]),w(t,`soften`,[this.pageOf(0).soften,this.pageOf(1).soften,0,0]),w(t,`slots`,[this.slotPages[0],this.slotPages[1],this.grainCount,0]),this.device.queue.writeBuffer(this.frameBuffer,0,t)}placementField(e){let t=this.placement?.chunk??0,n=k[2],r=t<8?n/8*t:Math.max(0,t-8)*(n/4),i=Math.min(Math.max(0,t-8-4-2),95)*e;return[this.placement?.page??0,r,i,e]}readProbe(){this.probePending||(this.probePending=!0,this.probeReadback.mapAsync(GPUMapMode.READ).then(()=>{let[e=-1]=new Float32Array(this.probeReadback.getMappedRange());this.probeReadback.unmap(),this.probePending=!1,this.pointer.isDown&&e>0&&this.slider.amount===0&&(this.focusOverride=e)}).catch(()=>{this.probePending=!1}))}get sceneVisible() {
    return !document.hidden && !this.reducedMotion.matches &&
      !document.documentElement.classList.contains('projects-open');
  }
  syncAnimation() {
    const canAnimate = this.isPrepared && !this.isDestroyed && !this.isCapture && this.sceneVisible;
    if (canAnimate) {
      if (this.needsResize) {
        this.needsResize = false;
        this.onResize();
      }
      if (this.frameRequest === null) this.frameRequest = requestAnimationFrame(this.onLoop);
      return;
    }
    if (this.frameRequest !== null) {
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = null;
    }
    this.last = 0;
    this.onPointerLeave();
    this.onPointerUp();
  }
  onLoop(now) {
    this.frameRequest = null;
    if (this.isDestroyed || !this.sceneVisible) return;
    const delta = this.last ? Math.min((now - this.last) / 1000, Le) : 0;
    this.last = now;
    this.onLoopFrame(delta);
    this.syncAnimation();
  }onLoopFrame(e){if(this.time+=e,this.frameIndex++,this.intro<1){let t=this.slider.target===this.slider.position?M.intro.duration:Ue;this.intro=Math.min(1,this.intro+e/t)}this.updateGaze(e),this.updateFocus(e);let{device:t}=this,n=t.createCommandEncoder({label:`frame`}),r=this.slider.amount>0,i=this.pointer.isDown&&!this.probePending&&!r;n.clearBuffer(this.accumulationBuffer),t.queue.writeBuffer(this.drawBuffer,0,We);
  const wasFlowing = this.fluid.isActive;
  const needsGrainUpdate = e > 0 && (wasFlowing || this.grainSettlingTime > 0);
  this.writeFrame(e, needsGrainUpdate);
  // Once flow stops, every offset is bounded by reach * exp(-heal * time).
  // Give the shader a full second past the time it needs to round offsets to zero.
  if (wasFlowing) {
    this.grainSettlingTime = Math.log(M.pointer.reach / 0.0002) / M.pointer.heal + 1;
  } else {
    this.grainSettlingTime = Math.max(0, this.grainSettlingTime - e);
  }
  this.fluid.update(n,e,this.isPointerActive?this.pointer.position:null);let a=n.beginComputePass({label:`compute`,timestampWrites:this.timing?.computeWrites});a.setPipeline(this.froxelPipeline),a.setBindGroup(0,this.group(this.froxelPipeline,[this.frameResource,this.volumeOf(0).view,null,this.linearSampler,this.froxels.view])),a.dispatchWorkgroups(Math.ceil(A[0]/8),Math.ceil(A[1]/8)),this.dispatchGrains(a,needsGrainUpdate?this.activeSplatPipeline:this.splatPipeline,[this.frameResource,{buffer:this.grainBuffer},this.froxels.view,this.linearSampler,{buffer:this.accumulationBuffer},{buffer:this.blurredBuffer},{buffer:this.drawBuffer},{buffer:this.homeBuffer},this.fluid.view(this.fluid.velocity.read),this.linearSampler]),i&&(a.setPipeline(this.probePipeline),a.setBindGroup(0,this.group(this.probePipeline,[this.frameResource,this.volumeOf(0).view,this.linearSampler,{buffer:this.probeBuffer}])),a.dispatchWorkgroups(1)),a.end(),i&&n.copyBufferToBuffer(this.probeBuffer,0,this.probeReadback,0,16);let o=n.beginRenderPass({colorAttachments:[{clearValue:[0,0,0,1],loadOp:`clear`,storeOp:`store`,view:this.hdr.view}],label:`scene`,timestampWrites:this.timing?.sceneWrites});o.setPipeline(this.backgroundPipeline),o.setBindGroup(0,this.group(this.backgroundPipeline,[this.frameResource,this.froxels.view,this.linearSampler])),o.draw(3),o.setPipeline(this.grainPipeline),o.setBindGroup(0,this.group(this.grainPipeline,[this.frameResource,{buffer:this.grainBuffer},this.froxels.view,this.linearSampler,{buffer:this.homeBuffer},{buffer:this.blurredBuffer}])),o.drawIndirect(this.drawBuffer,0),o.setPipeline(this.resolvePipeline),o.setBindGroup(0,this.group(this.resolvePipeline,[this.frameResource,{buffer:this.accumulationBuffer}])),o.draw(3),o.end(),this.post.write(M.grade,this.time,this.size.width,this.size.height),this.post.render(n,this.hdr.view,this.context.getCurrentTexture().createView()),this.timing?.resolve(n),t.queue.submit([n.finish()]),this.timing?.afterSubmit(),i&&this.readProbe()}};var Xe=document.documentElement;new URLSearchParams(window.location.search).has(`clean`)&&Xe.classList.add(`is-clean`);var Ze=document.querySelector(`.canvas`);function $e(){Xe.classList.remove(`is-ready`),Xe.classList.add(`is-unsupported`)}if(!Ze||!navigator.gpu)$e();else{let e=new Ye({element:Ze,onFailure:$e});Object.assign(window,{canvas:e})}
