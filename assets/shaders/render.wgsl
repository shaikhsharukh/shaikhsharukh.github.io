// Draws each particle as a small soft point, added on top of the others.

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

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec3f,
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

fn hash(n: u32) -> f32 {
  var x = n;
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return f32(x) / 4294967295.0;
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VertexOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[vi];
  let p = particles[ii];
  let h = hash(ii * 5u + 3u);
  let bright = pow(hash(ii * 11u + 7u), 6.0);

  // Size in pixels, so points look the same on any screen.
  let size = (1.0 + 1.5 * h + 2.6 * bright) * u.pixel;
  let speed = min(length(p.vel), 1.5);

  var out: VertexOut;
  out.position = vec4f(p.pos.x / u.aspect + corner.x * size / u.aspect, p.pos.y + corner.y * size, 0.0, 1.0);
  out.uv = corner;
  // Mostly the accent teal, a few near-white; kept dim so text over it stays readable.
  let tint = mix(vec3f(0.16, 0.86, 0.80), vec3f(0.78, 1.0, 0.97), bright);
  out.color = tint * (0.13 + 0.13 * h + 0.6 * bright + 0.14 * speed);
  return out;
}

@fragment
fn fs(in: VertexOut) -> @location(0) vec4f {
  let d = length(in.uv);
  let a = smoothstep(1.0, 0.0, d);
  let glow = a * a;
  return vec4f(in.color * glow, glow * 0.5);
}
