// Checks which GPU and backend a Playwright-driven Chrome gets on this machine.
import { chromium } from 'playwright';
import http from 'node:http';

const srv = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><canvas id=c></canvas>'); });
await new Promise(r => srv.listen(0, r));
const url = `http://localhost:${srv.address().port}/`;

const sets = {
  'headless plain': [],
  'headless force-hp': ['--force-high-performance-gpu'],
  'headless force-hp + unsafe-webgpu': ['--force-high-performance-gpu', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
};
for (const [name, args] of Object.entries(sets)) {
  try {
    const b = await chromium.launch({ channel: 'chrome', headless: true, args });
    const p = await b.newPage();
    await p.goto(url);
    const info = await p.evaluate(async () => {
      const out = {};
      const gl = document.getElementById('c').getContext('webgl2');
      if (gl) {
        const e = gl.getExtension('WEBGL_debug_renderer_info');
        out.webgl = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        out.glUnits = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS);
      }
      if (navigator.gpu) {
        for (const pp of ['high-performance', 'low-power']) {
          const a = await navigator.gpu.requestAdapter({ powerPreference: pp });
          out[pp] = a ? { v: a.info.vendor, arch: a.info.architecture, d: a.info.description, dev: a.info.device,
            tex: a.limits.maxSampledTexturesPerShaderStage, samp: a.limits.maxSamplersPerShaderStage, sto: a.limits.maxStorageBuffersPerShaderStage,
            maxTex: a.limits.maxTextureDimension2D, max3d: a.limits.maxTextureDimension3D, bpp: a.limits.maxColorAttachmentBytesPerSample, varyings: a.limits.maxInterStageShaderVariables, buf: a.limits.maxBufferSize,
            f: [...a.features].join(',') } : null;
        }
      } else out.webgpu = 'none';
      return out;
    });
    console.log('##', name, '\n', JSON.stringify(info, null, 1));
    await b.close();
  } catch (e) { console.log('##', name, 'FAILED', e.message.split('\n')[0]); }
}
srv.close();
