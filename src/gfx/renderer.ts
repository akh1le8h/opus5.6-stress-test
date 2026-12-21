import * as THREE from 'three/webgpu';

export interface GpuInfo {
  backend: 'webgpu' | 'webgl2';
  adapter: string;
}

/**
 * Creates the renderer: WebGPU when the browser has it, otherwise three's WebGL2 backend.
 * The device is created here rather than by three so the pipeline can ask for more texture
 * bindings and wider G-buffers than the WebGPU defaults.
 */
export async function createRenderer(canvas: HTMLCanvasElement, opts: { forceWebGL: boolean }) {
  let device: GPUDevice | undefined;
  let adapterName = '';

  if (!opts.forceWebGL && navigator.gpu) {
    try {
      // Chrome ignores powerPreference on Windows and logs a warning if it is passed.
      const windows = navigator.userAgent.includes('Windows');
      const adapter = await navigator.gpu.requestAdapter(windows ? {} : { powerPreference: 'high-performance' });
      if (adapter?.features.has('core-features-and-limits')) {
        const wanted = [
          'core-features-and-limits', 'float32-filterable', 'float32-blendable', 'rg11b10ufloat-renderable',
          'timestamp-query', 'depth-clip-control', 'indirect-first-instance',
        ] as GPUFeatureName[];
        const L = adapter.limits;
        device = await adapter.requestDevice({
          requiredFeatures: wanted.filter((f) => adapter.features.has(f)),
          requiredLimits: {
            maxSampledTexturesPerShaderStage: Math.min(L.maxSampledTexturesPerShaderStage, 48),
            maxColorAttachmentBytesPerSample: Math.min(L.maxColorAttachmentBytesPerSample, 64),
            maxBufferSize: L.maxBufferSize,
            maxStorageBufferBindingSize: L.maxStorageBufferBindingSize,
          },
        });
        adapterName = [adapter.info.vendor, adapter.info.architecture, adapter.info.description].filter(Boolean).join(' ');
      }
    } catch (e) {
      console.info('WebGPU is not usable here, falling back to WebGL2.', e);
    }
  }

  const renderer = new THREE.WebGPURenderer({
    canvas,
    device,
    forceWebGL: !device,
    antialias: false,
    alpha: false,
    depth: false,
    reversedDepthBuffer: true,
  } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);

  // The last pass writes display-encoded colour itself.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.autoClear = false;
  await renderer.init();

  if (!device) {
    const gl = renderer.getContext() as unknown as WebGL2RenderingContext;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    adapterName = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'WebGL2';
  }
  const info: GpuInfo = { backend: device ? 'webgpu' : 'webgl2', adapter: adapterName };
  return { renderer, info };
}
