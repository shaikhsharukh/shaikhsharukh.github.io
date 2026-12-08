// WebGPU setup: one compute pass moves the particles, one render pass draws them.
// Anything that goes wrong throws, and the caller falls back to the CSS backdrop.

const PARTICLE_BYTES = 16; // pos vec2f + vel vec2f
const UNIFORM_FLOATS = 12; // must match struct Uniforms in both shaders

const shaderUrl = (name) => new URL(`../../shaders/${name}.wgsl`, import.meta.url);

async function loadModule(device, name) {
  const response = await fetch(shaderUrl(name));
  if (!response.ok) throw new Error(`shader ${name}: HTTP ${response.status}`);
  const module = device.createShaderModule({ label: name, code: await response.text() });
  const info = await module.getCompilationInfo();
  const error = info.messages.find((m) => m.type === 'error');
  if (error) throw new Error(`shader ${name}:${error.lineNum}: ${error.message}`);
  return module;
}

export async function createPipeline(canvas, count, powerPreference) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference });
  if (!adapter) throw new Error('no WebGPU adapter');
  const device = await adapter.requestDevice();

  device.addEventListener('uncapturederror', (e) => console.debug('WebGPU error:', e.error.message));

  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('no WebGPU canvas context');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'premultiplied' });

  device.pushErrorScope('validation');

  const [simulate, render] = await Promise.all([loadModule(device, 'simulate'), loadModule(device, 'render')]);

  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seed[i * 4] = (Math.random() * 2 - 1) * 2;
    seed[i * 4 + 1] = Math.random() * 2 - 1;
  }
  // Two copies: each frame reads one and writes the other.
  const particles = [0, 1].map(() => {
    const buffer = device.createBuffer({ size: count * PARTICLE_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, seed);
    return buffer;
  });
  const uniformData = new Float32Array(UNIFORM_FLOATS);
  const uniforms = device.createBuffer({ size: uniformData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const simPipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: simulate, entryPoint: 'main' } });
  const additive = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  const drawPipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: render, entryPoint: 'vs' },
    fragment: { module: render, entryPoint: 'fs', targets: [{ format, blend: { color: additive, alpha: additive } }] },
    primitive: { topology: 'triangle-list' },
  });

  const simBind = [0, 1].map((k) =>
    device.createBindGroup({
      layout: simPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniforms } },
        { binding: 1, resource: { buffer: particles[k] } },
        { binding: 2, resource: { buffer: particles[1 - k] } },
      ],
    }),
  );
  const drawBind = [0, 1].map((k) =>
    device.createBindGroup({
      layout: drawPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniforms } },
        { binding: 1, resource: { buffer: particles[k] } },
      ],
    }),
  );

  const setupError = await device.popErrorScope();
  if (setupError) throw new Error(setupError.message);

  let step = 0;
  return {
    device,
    // u: { time, dt, blend, aspect, pointerX, pointerY, pointerStrength, stateA, stateB, pixel }; n: particles to run
    frame(u, n) {
      uniformData.set([u.time, u.dt, u.blend, u.aspect, u.pointerX, u.pointerY, u.pointerStrength, u.stateA, u.stateB, n, u.pixel, 0]);
      device.queue.writeBuffer(uniforms, 0, uniformData);

      const encoder = device.createCommandEncoder();
      const compute = encoder.beginComputePass();
      compute.setPipeline(simPipeline);
      compute.setBindGroup(0, simBind[step]);
      compute.dispatchWorkgroups(Math.ceil(n / 64));
      compute.end();

      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(drawPipeline);
      pass.setBindGroup(0, drawBind[1 - step]); // draw what the compute pass just wrote
      pass.draw(6, n);
      pass.end();

      device.queue.submit([encoder.finish()]);
      step = 1 - step;
    },
    destroy() {
      particles.forEach((b) => b.destroy());
      uniforms.destroy();
      device.destroy();
    },
  };
}
