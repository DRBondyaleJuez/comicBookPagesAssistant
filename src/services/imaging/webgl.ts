import type { Adjustment, AdjustmentType } from '@core/model';
import {
  activeAdjustments,
  colorKeys,
  keyMasks,
  numParam,
  prepareKeys,
  prepareSelective,
  type PreparedKey,
} from '@core/imaging';
import {
  BLUR_H,
  BLUR_V,
  HALFTONE,
  KEY_OUT,
  MORPH,
  OUTPUT,
  RESAMPLE,
  SELECTIVE,
  SHARPEN,
  VERTEX,
  halftoneUniforms,
  hasPixelShader,
  pixelShader,
  pixelUniforms,
} from './shaders';

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

interface Program {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

/**
 * Computes contiguous key regions from the pixels at that point of the stack
 * (top row first); one bit per key. The pipeline runs it in a Worker.
 */
export type MaskProvider = (
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  keys: PreparedKey[],
) => Promise<Uint8Array>;

const localMasks: MaskProvider = async (pixels, width, height, keys) =>
  keyMasks({ width, height, data: pixels }, keys);

/** Below this sigma (px) a blur changes nothing visible. */
const MIN_SIGMA = 0.05;

/**
 * Runs adjustment stacks on the GPU: one shader pass per adjustment (blur
 * and sharpen take two or three), ping-ponging between 8-bit framebuffers.
 */
export class WebGLAdjuster {
  private readonly programs = new Map<string, Program>();
  private targets: Target[] = [];
  private size = { width: 0, height: 0 };
  private readonly quad: WebGLBuffer;
  /** Runs are async (masks); one at a time, since they share the framebuffers. */
  private lock: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly gl: WebGL2RenderingContext,
  ) {
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  }

  /** A GPU adjuster, or null when WebGL2 is not available. */
  static create(): WebGLAdjuster | null {
    if (typeof OffscreenCanvas === 'undefined') return null;
    const canvas = new OffscreenCanvas(1, 1);
    const gl = canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    return gl ? new WebGLAdjuster(canvas, gl) : null;
  }

  get maxSize(): number {
    return this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number;
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const next = this.lock.then(job, job);
    this.lock = next.catch(() => undefined);
    return next;
  }

  /** Renders the stack and returns the result as an upright ImageBitmap. */
  render(
    source: TexImageSource,
    width: number,
    height: number,
    adjustments: readonly Adjustment[],
    scale = 1,
    masks: MaskProvider = localMasks,
  ): Promise<ImageBitmap> {
    return this.exclusive(async () => {
      const result = await this.run(source, width, height, adjustments, scale, masks);
      const gl = this.gl;
      this.canvas.width = width;
      this.canvas.height = height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.pass(OUTPUT, [result.tex]);
      return this.canvas.transferToImageBitmap();
    });
  }

  /** Renders the stack and reads the pixels back (top row first), for tests and baking. */
  renderPixels(
    source: TexImageSource,
    width: number,
    height: number,
    adjustments: readonly Adjustment[],
    scale = 1,
    masks: MaskProvider = localMasks,
  ): Promise<Uint8ClampedArray> {
    return this.exclusive(async () => {
      const result = await this.run(source, width, height, adjustments, scale, masks);
      return this.read(result, width, height);
    });
  }

  private read(target: Target, width: number, height: number): Uint8ClampedArray {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    const out = new Uint8ClampedArray(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }

  dispose() {
    const gl = this.gl;
    for (const t of this.targets) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    for (const p of this.programs.values()) gl.deleteProgram(p.program);
    gl.deleteBuffer(this.quad);
    this.targets = [];
    this.programs.clear();
  }

  private async run(
    source: TexImageSource,
    width: number,
    height: number,
    adjustments: readonly Adjustment[],
    scale: number,
    masks: MaskProvider,
  ): Promise<Target> {
    const gl = this.gl;
    if (width > this.maxSize || height > this.maxSize) throw new Error('image-too-large');
    this.ensureTargets(width, height);
    const input = this.upload(source);
    // Bring the source to the target size (and into a framebuffer texture).
    let cur = this.targets[0]!;
    this.draw(RESAMPLE, cur, [input], [], { uSize: [width, height] });
    gl.deleteTexture(input);
    const free = () => this.targets.filter((t) => t !== cur);

    for (const adj of activeAdjustments(adjustments)) {
      if (adj.type === 'blur' || adj.type === 'sharpen') {
        const sigma = numParam(adj, 'radius') * scale;
        if (sigma < MIN_SIGMA) continue;
        const [a, b, c] = free();
        const half = Math.ceil(3 * sigma);
        this.draw(BLUR_H, a!, [cur.tex], [sigma, half]);
        this.draw(BLUR_V, b!, [a!.tex], [sigma, half]);
        if (adj.type === 'blur') {
          cur = b!;
        } else {
          this.draw(
            SHARPEN,
            c!,
            [cur.tex, b!.tex],
            [numParam(adj, 'amount') / 100, numParam(adj, 'threshold') / 255],
          );
          cur = c!;
        }
      } else if (adj.type === 'colorToTransparent') {
        const keys = prepareKeys(colorKeys(adj));
        const mask = keys.some((k) => k.contiguous)
          ? await masks(this.read(cur, width, height), width, height, keys)
          : null;
        const maskTex = this.maskTexture(mask, width, height);
        const keyData = new Float32Array(16);
        const keyParams = new Float32Array(16);
        keys.forEach((k, i) => {
          keyData.set([...k.lab, k.contiguous ? 2 : 1], i * 4);
          keyParams.set([k.d0, k.d1, 0, 0], i * 4);
        });
        let next = free()[0]!;
        this.draw(
          KEY_OUT,
          next,
          [cur.tex, maskTex],
          [numParam(adj, 'despill') / 100],
          {
            uKeys: keyData,
            uKeyP: keyParams,
          },
          ['uTex', 'uMask'],
        );
        gl.deleteTexture(maskTex);
        cur = next;
        const choke = numParam(adj, 'choke');
        const n = Math.round(Math.abs(choke) * scale);
        if (n >= 1) {
          const erode = choke > 0 ? 1 : 0;
          next = free()[0]!;
          this.draw(MORPH, next, [cur.tex], [n, erode, 1, 0]);
          cur = next;
          next = free()[0]!;
          this.draw(MORPH, next, [cur.tex], [n, erode, 0, 1]);
          cur = next;
        }
      } else if (adj.type === 'halftone') {
        const next = free()[0]!;
        this.draw(HALFTONE, next, [cur.tex], halftoneUniforms(adj, scale));
        cur = next;
      } else if (adj.type === 'selectiveColor') {
        const sel = prepareSelective(adj);
        const next = free()[0]!;
        this.draw(
          SELECTIVE,
          next,
          [cur.tex],
          [...sel.target, sel.mode, sel.amount, sel.contrast, sel.transparent ? 1 : 0, 0],
          {
            uSelT: [sel.hue, sel.sat, sel.light, 0],
            uSelR: [sel.hueRange, sel.hueSoft, sel.satTol, sel.lightTol],
            uSelF: [...sel.fill, sel.soft],
          },
        );
        cur = next;
      } else if (hasPixelShader(adj.type)) {
        const next = free()[0]!;
        this.draw(pixelKey(adj.type), next, [cur.tex], pixelUniforms(adj));
        cur = next;
      }
    }
    return cur;
  }

  private ensureTargets(width: number, height: number) {
    if (this.size.width === width && this.size.height === height && this.targets.length) return;
    const gl = this.gl;
    for (const t of this.targets) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    this.targets = [0, 1, 2, 3].map(() => {
      const tex = this.texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    });
    this.size = { width, height };
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /** Contiguous-region bits as an integer texture (a 1×1 empty one when unused). */
  private maskTexture(mask: Uint8Array | null, width: number, height: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (mask)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, width, height, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, mask);
    else
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, 1, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, new Uint8Array(1));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return tex;
  }

  private upload(source: TexImageSource): WebGLTexture {
    const gl = this.gl;
    const tex = this.texture();
    // Rows stay top-first and colors straight (unpremultiplied).
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return tex;
  }

  private draw(
    shader: string,
    target: Target,
    textures: WebGLTexture[],
    params: number[],
    extra: Record<string, ArrayLike<number>> = {},
    names?: string[],
  ) {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target.fbo);
    this.pass(shader, textures, params, extra, names);
  }

  /** Draws a full-screen pass into the bound framebuffer. */
  private pass(
    shader: string,
    textures: WebGLTexture[],
    params: number[] = [],
    extra: Record<string, ArrayLike<number>> = {},
    names = ['uTex', 'uBlur'],
  ) {
    const gl = this.gl;
    const prog = this.program(shader);
    gl.useProgram(prog.program);
    const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    if (fb) gl.viewport(0, 0, this.size.width, this.size.height);
    else gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    textures.forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.uniform(prog, names[i]!), i);
    });
    const p = [...params, 0, 0, 0, 0, 0, 0, 0, 0];
    gl.uniform4f(this.uniform(prog, 'uP0'), p[0]!, p[1]!, p[2]!, p[3]!);
    gl.uniform4f(this.uniform(prog, 'uP1'), p[4]!, p[5]!, p[6]!, p[7]!);
    for (const [name, v] of Object.entries(extra)) {
      if (v.length === 2) gl.uniform2f(this.uniform(prog, name), v[0]!, v[1]!);
      else gl.uniform4fv(this.uniform(prog, name), Array.from(v));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const loc = gl.getAttribLocation(prog.program, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private uniform(prog: Program, name: string): WebGLUniformLocation | null {
    if (!prog.uniforms.has(name)) prog.uniforms.set(name, this.gl.getUniformLocation(prog.program, name));
    return prog.uniforms.get(name)!;
  }

  private program(source: string): Program {
    const key = source;
    let prog = this.programs.get(key);
    if (prog) return prog;
    const gl = this.gl;
    const fragment = source.startsWith('pixel:') ? pixelShader(source.slice(6) as AdjustmentType) : source;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(`Shader failed to compile: ${gl.getShaderInfoLog(s) ?? ''}`);
      }
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Shader failed to link: ${gl.getProgramInfoLog(program) ?? ''}`);
    }
    prog = { program, uniforms: new Map() };
    this.programs.set(key, prog);
    return prog;
  }
}

const pixelKey = (type: AdjustmentType) => `pixel:${type}`;
