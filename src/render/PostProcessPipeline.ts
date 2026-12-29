import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const COLOR_GRADING_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uContrast: { value: 1.07 },
    uVibrance: { value: 1.06 },
    uVignette: { value: 0.18 },
    uGrain: { value: 0.016 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uContrast;
    uniform float uVibrance;
    uniform float uVignette;
    uniform float uGrain;

    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = clamp(texel.rgb, 0.0, 1.0);

      // Luminance for balanced split-toning & vibrance protection.
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = smoothstep(0.58, 0.04, luma);
      float highlightMask = smoothstep(0.45, 0.96, luma);

      // Subtle coastal filmic split-tone: cool sea-teal shadows, warm amber sun highlights.
      col += vec3(-0.018, 0.008, 0.022) * shadowMask;
      col += vec3(0.026, 0.010, -0.016) * highlightMask;

      // Filmic contrast S-curve centered around mid-grey without clipping midtones.
      vec3 centered = col - 0.5;
      col = 0.5 + centered * uContrast;
      col = clamp(col, 0.0, 1.0);

      // Gentle vibrance boost favoring desaturated surfaces while protecting skin/pink tones.
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float sat = maxC - minC;
      float vibAmt = (1.0 - sat) * (uVibrance - 1.0);
      float newLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(newLuma), col, 1.0 + vibAmt);

      // Soft outer-corner vignette.
      vec2 vPos = (vUv - 0.5) * 1.4142;
      float vig = 1.0 - smoothstep(0.48, 1.15, length(vPos)) * uVignette;
      col *= vig;

      // Subtle monochrome film grain animated by time.
      float grain = (hash12(vUv * 1024.0 + fract(uTime * 1.73) * 127.0) - 0.5) * uGrain;
      col = clamp(col + grain, 0.0, 1.0);

      gl_FragColor = vec4(col, texel.a);
    }
  `,
};

/**
 * Renders the world scene and viewmodel scene into a single HDR render target
 * with a depth-buffer clear between them so weapon geometry never clips walls
 * while recording accurate combined draw calls and triangles before post-FX.
 */
class DualSceneRenderPass extends Pass {
  public lastCalls = 0;
  public lastTriangles = 0;

  constructor(
    private readonly worldScene: THREE.Scene,
    private readonly worldCamera: THREE.Camera,
    private readonly viewmodelScene: THREE.Scene,
    private readonly viewmodelCamera: THREE.Camera,
  ) {
    super();
    this.needsSwap = false;
    this.clear = true;
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const prevAutoClear = renderer.autoClear;
    const prevAutoReset = renderer.info.autoReset;
    renderer.autoClear = false;
    renderer.info.autoReset = false;
    renderer.info.reset();

    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clear();
    renderer.render(this.worldScene, this.worldCamera);
    renderer.clearDepth();
    renderer.render(this.viewmodelScene, this.viewmodelCamera);

    this.lastCalls = renderer.info.render.calls;
    this.lastTriangles = renderer.info.render.triangles;
    renderer.info.autoReset = prevAutoReset;
    renderer.autoClear = prevAutoClear;
  }
}

/**
 * Unified HDR post-processing pipeline (Steps 11 & 12):
 * DualSceneRenderPass -> UnrealBloomPass (selective HDR bloom, threshold > 1.0)
 * -> OutputPass (ACESFilmic tone mapping + sRGB) -> ColorGradingPass
 * (coastal teal/amber split-tone, filmic contrast, vibrance, vignette, grain).
 */
export class PostProcessPipeline {
  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly composer: EffectComposer;
  private readonly renderPass: DualSceneRenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;
  private readonly colorGradingPass: ShaderPass;

  private bloomEnabled = true;
  private colorGradingEnabled = true;
  private resolutionScale = 0.5;
  private reduceFlash = false;
  private logicalWidth: number;
  private logicalHeight: number;
  private pixelRatio = 1;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    worldScene: THREE.Scene,
    worldCamera: THREE.Camera,
    viewmodelScene: THREE.Scene,
    viewmodelCamera: THREE.Camera,
    width: number,
    height: number,
  ) {
    this.logicalWidth = Math.max(1, width);
    this.logicalHeight = Math.max(1, height);
    this.pixelRatio = renderer.getPixelRatio();

    const rtW = Math.max(1, Math.floor(this.logicalWidth * this.pixelRatio));
    const rtH = Math.max(1, Math.floor(this.logicalHeight * this.pixelRatio));
    const samples = 0;

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples,
    });

    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.logicalWidth, this.logicalHeight);

    this.renderPass = new DualSceneRenderPass(
      worldScene,
      worldCamera,
      viewmodelScene,
      viewmodelCamera,
    );
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        Math.max(1, Math.floor(this.logicalWidth * this.resolutionScale)),
        Math.max(1, Math.floor(this.logicalHeight * this.resolutionScale)),
      ),
      0.34,
      0.42,
      1.08,
    );
    this.outputPass = new OutputPass();
    this.colorGradingPass = new ShaderPass(COLOR_GRADING_SHADER);

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.colorGradingPass);
  }

  public setSettings(
    bloomEnabled: boolean,
    resolutionScale: number,
    reduceFlash: boolean,
    colorGradingEnabled = true,
  ): void {
    this.bloomEnabled = bloomEnabled;
    this.colorGradingEnabled = colorGradingEnabled;
    this.resolutionScale = Math.max(0.25, Math.min(1.0, resolutionScale || 0.5));
    this.reduceFlash = reduceFlash;

    this.bloomPass.enabled = bloomEnabled;
    this.bloomPass.strength = reduceFlash ? 0.14 : 0.34;
    this.bloomPass.threshold = reduceFlash ? 1.25 : 1.08;
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(this.logicalWidth * this.resolutionScale)),
      Math.max(1, Math.floor(this.logicalHeight * this.resolutionScale)),
    );

    this.colorGradingPass.enabled = colorGradingEnabled;
    this.colorGradingPass.uniforms.uGrain.value = reduceFlash ? 0.008 : 0.016;
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    this.logicalWidth = Math.max(1, width);
    this.logicalHeight = Math.max(1, height);
    this.pixelRatio = Math.max(0.5, pixelRatio);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.logicalWidth, this.logicalHeight);
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(this.logicalWidth * this.resolutionScale)),
      Math.max(1, Math.floor(this.logicalHeight * this.resolutionScale)),
    );
    this.bloomPass.strength = this.reduceFlash ? 0.14 : 0.34;
  }

  public isEnabled(): boolean {
    return this.bloomEnabled || this.colorGradingEnabled;
  }

  public getLastRenderStats(): { calls: number; triangles: number } {
    return {
      calls: this.renderPass.lastCalls,
      triangles: this.renderPass.lastTriangles,
    };
  }

  /**
   * Renders via EffectComposer when bloom or color grading is enabled; returns
   * false when both are off so Game.ts executes direct forward rendering.
   */
  public render(timeSec = 0): boolean {
    if (!this.isEnabled()) return false;
    this.colorGradingPass.uniforms.uTime.value = timeSec;
    this.renderer.setRenderTarget(null);
    this.composer.render();
    return true;
  }

  public dispose(): void {
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.colorGradingPass.dispose();
    this.renderPass.dispose();
    this.composer.dispose();
    this.renderTarget.dispose();
  }
}
