// Particle update. Each particle is pulled toward a "goal" position that depends on the
// current section; scrolling blends between two goals so the field morphs between shapes.

struct Uniforms {
  time: f32,
  dt: f32,
  blend: f32,
  aspect: f32,
  pointer: vec2f,
  pointerStrength: f32,
  stateA: f32,
  stateB: f32,
  count: f32,
  pixel: f32,
  pad: f32,
}

struct Particle {
  pos: vec2f,
  vel: vec2f,
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> src: array<Particle>;
@group(0) @binding(2) var<storage, read_write> dst: array<Particle>;

const TAU = 6.2831853;

fn hash(n: u32) -> f32 {
  var x = n;
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return f32(x) / 4294967295.0;
}

// World space: y in [-1, 1], x in [-aspect, aspect].
fn goal(state: i32, i: u32, t: f32, a: f32) -> vec2f {
  let h1 = hash(i * 3u + 1u);
  let h2 = hash(i * 3u + 2u);
  let h3 = hash(i * 3u + 3u);

  switch state {
    // field: a scattered, slowly breathing cloud
    case 0 {
      let p = vec2f((h1 * 2.0 - 1.0) * a * 1.05, (h2 * 2.0 - 1.0) * 1.05);
      return p + 0.06 * vec2f(sin(t * 0.21 + h3 * TAU), cos(t * 0.17 + h1 * TAU));
    }
    // orbit: three tilted rings turning around a centre on the right
    case 1 {
      let ring = floor(h1 * 3.0);
      let r = 0.34 + ring * 0.17 + (h2 - 0.5) * 0.035;
      let ang = h3 * TAU + t * (0.16 - ring * 0.04);
      let tilt = 0.45 + ring * 0.12;
      return vec2f(a * 0.42 + cos(ang) * r, sin(ang) * r * tilt + cos(ang) * r * 0.25);
    }
    // streams: parallel lanes of messages flowing left to right
    case 2 {
      let lane = floor(h1 * 11.0);
      let speed = 0.035 + 0.03 * hash(u32(lane) + 77u);
      let x = (fract(h3 + t * speed) * 2.0 - 1.0) * a * 1.15;
      let y = (lane / 10.0 * 2.0 - 1.0) * 0.86 + (h2 - 0.5) * 0.022;
      return vec2f(x, y + 0.012 * sin(x * 5.0 + lane));
    }
    // grid: columns of stacked units, like rows of racks
    case 3 {
      let racks = 14.0;
      let rack = floor(h1 * racks);
      let unit = floor(h2 * 22.0);
      let x = ((rack + 0.5) / racks * 2.0 - 1.0) * a * 0.94 + (h3 - 0.5) * 0.05;
      return vec2f(x, (unit / 21.0 * 2.0 - 1.0) * 0.8);
    }
    // network: layers of nodes with signals travelling along the links
    case 4 {
      let layers = 5.0;
      let layer = floor(h1 * (layers - 1.0));
      let ka = floor(h2 * 5.0);
      let kb = floor(hash(i * 7u + 5u) * 5.0);
      let na = vec2f(((layer + 0.5) / layers * 2.0 - 1.0) * a * 0.9, ((ka + 0.5) / 5.0 * 2.0 - 1.0) * 0.72);
      let nb = vec2f(((layer + 1.5) / layers * 2.0 - 1.0) * a * 0.9, ((kb + 0.5) / 5.0 * 2.0 - 1.0) * 0.72);
      if (h3 < 0.3) {
        // resting on a node
        let ang = h3 * 80.0;
        return na + 0.03 * sqrt(h2) * vec2f(cos(ang), sin(ang));
      }
      let along = abs(fract(h3 * 3.0 + t * 0.11) * 2.0 - 1.0);
      return mix(na, nb, along);
    }
    // blocks: three framed tiles, particles running around each outline, a few drifting inside
    case 6 {
      let tile = floor(h1 * 3.0);
      let c = vec2f((tile - 1.0) * a * 0.62, 0.05 * sin(t * 0.3 + tile * 2.1));
      let half = vec2f(a * 0.24, 0.5);
      if (h3 < 0.22) {
        return c + (vec2f(h2, hash(i * 5u + 11u)) * 2.0 - 1.0) * half * 0.9;
      }
      // walk the perimeter: s in [0,4) picks the edge, its fraction the place along it
      let s = fract(h2 + t * 0.02) * 4.0;
      let f = fract(s) * 2.0 - 1.0;
      var q = vec2f(f, -1.0);
      if (s >= 1.0) { q = vec2f(1.0, f); }
      if (s >= 2.0) { q = vec2f(-f, 1.0); }
      if (s >= 3.0) { q = vec2f(-1.0, -f); }
      return c + q * half;
    }
    // converge: everything gathers into a slowly turning disc
    default {
      let r = sqrt(h1) * 0.3 + step(0.8, h3) * 0.26;
      let ang = h2 * TAU + t * 0.25 * (1.2 - h1);
      return vec2f(cos(ang) * r, -0.12 + sin(ang) * r);
    }
  }
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&src)) {
    return;
  }
  var p = src[i];
  let h = hash(i * 13u + 9u);

  // Stagger the morph per particle so shapes dissolve into each other instead of sliding.
  let b = smoothstep(0.0, 1.0, clamp(u.blend * 1.7 - h * 0.7, 0.0, 1.0));
  let g = mix(goal(i32(u.stateA), i, u.time, u.aspect), goal(i32(u.stateB), i, u.time, u.aspect), b);
  let d = g - p.pos;

  // A goal that wrapped around the screen (streams) would drag the particle across it: jump instead.
  if (abs(d.x) > u.aspect * 1.9) {
    p.pos = g;
    p.vel = vec2f(0.0);
    dst[i] = p;
    return;
  }

  var acc = d * 7.0 - p.vel * 4.2;
  acc += 0.12 * vec2f(sin(p.pos.y * 3.1 + u.time * 0.7 + h * TAU), cos(p.pos.x * 2.7 - u.time * 0.6 + h * TAU));

  // The pointer pushes nearby particles away.
  let away = p.pos - u.pointer;
  let dist2 = dot(away, away);
  acc += normalize(away + vec2f(0.0001)) * u.pointerStrength * 9.0 * exp(-dist2 / 0.035);

  p.vel += acc * u.dt;
  p.pos += p.vel * u.dt;
  dst[i] = p;
}
