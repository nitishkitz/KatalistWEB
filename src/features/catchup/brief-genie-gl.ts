import type { BriefRect } from "./brief-genie-geometry";
import { briefGenieRow } from "./brief-genie-renderer";

/*
 * WebGL2 genie renderer.
 *
 * The panel picture lives on the GPU as one mipmapped texture. Each frame only
 * rewrites ~400 vertex positions (a triangle strip, two vertices per row) and
 * issues one draw call, so the warp itself costs almost nothing on the main
 * thread. Mipmaps + anisotropic filtering stop the shimmer that a squeezed
 * texture otherwise shows near the capsule; MSAA smooths the funnel edges.
 */
const ROWS = 200;

const VERT = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
uniform vec2 u_viewport;
out vec2 v_uv;
void main() {
  vec2 clip = (a_pos / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_uv;
}`;

const FRAG = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_alpha;
out vec4 color;
void main() {
  color = texture(u_tex, v_uv) * u_alpha;
}`;

export type GenieRenderer = {
  canvas: HTMLCanvasElement;
  /** Uploads a new panel picture. Returns false when the GPU rejects it. */
  setTexture(source: ImageBitmap | HTMLCanvasElement): boolean;
  hasTexture(): boolean;
  /** Matches the drawing buffer to the current viewport. */
  resize(): void;
  draw(panel: BriefRect, anchor: BriefRect, progress: number, alpha?: number): void;
  dispose(): void;
};

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("brief-genie-shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`brief-genie-shader: ${log ?? "compile failed"}`);
  }
  return shader;
}

/** Returns null when WebGL2 is unavailable; callers fall back to scale-and-fade. */
export function createGenieRenderer(): GenieRenderer | null {
  const canvas = document.createElement("canvas");
  canvas.className = "brief-genie-canvas";
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  let lost = false;
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
  });

  let program: WebGLProgram;
  try {
    program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  } catch {
    return null;
  }
  gl.useProgram(program);

  const vertices = new Float32Array((ROWS + 1) * 2 * 4);
  const buffer = gl.createBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
  const aPos = gl.getAttribLocation(program, "a_pos");
  const aUv = gl.getAttribLocation(program, "a_uv");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
  const uViewport = gl.getUniformLocation(program, "u_viewport");
  const uAlpha = gl.getUniformLocation(program, "u_alpha");
  gl.uniform1i(gl.getUniformLocation(program, "u_tex"), 0);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const texture = gl.createTexture();
  const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic");
  let textureReady = false;
  let cssWidth = 0;
  let cssHeight = 0;

  const resize = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    cssWidth = window.innerWidth;
    cssHeight = window.innerHeight;
    const width = Math.max(1, Math.round(cssWidth * ratio));
    const height = Math.max(1, Math.round(cssHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
  };

  return {
    canvas,
    setTexture(source) {
      if (lost || source.width < 1 || source.height < 1) return false;
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      if (source.width > max || source.height > max) return false;
      const uploadStart = performance.now();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (anisotropy) {
        const limit = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
        gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, limit));
      }
      textureReady = gl.getError() === gl.NO_ERROR;
      if (textureReady) {
        // Uploads are lazy: sample the texture once now (invisibly) so the
        // first genie frame does not pay for the upload and mipmap build.
        if (!cssWidth) resize();
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform2f(uViewport, cssWidth || 1, cssHeight || 1);
        gl.uniform1f(uAlpha, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, (ROWS + 1) * 2);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      try {
        performance.measure?.("brief-genie:upload", { start: uploadStart });
      } catch {
        /* diagnostics only */
      }
      return textureReady;
    },
    hasTexture: () => textureReady && !lost,
    resize,
    draw(panel, anchor, progress, alpha = 1) {
      if (lost || !textureReady) return;
      if (!cssWidth) resize();
      for (let i = 0; i <= ROWS; i++) {
        const t = i / ROWS;
        const row = briefGenieRow(panel, anchor, t, progress);
        const o = i * 8;
        vertices[o] = row.left;
        vertices[o + 1] = row.y;
        vertices[o + 2] = 0;
        vertices[o + 3] = t;
        vertices[o + 4] = row.left + row.width;
        vertices[o + 5] = row.y;
        vertices[o + 6] = 1;
        vertices[o + 7] = t;
      }
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
      gl.useProgram(program);
      gl.uniform2f(uViewport, cssWidth, cssHeight);
      gl.uniform1f(uAlpha, alpha);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, (ROWS + 1) * 2);
    },
    dispose() {
      textureReady = false;
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
