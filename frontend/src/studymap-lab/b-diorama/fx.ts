import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

// WebGL post stack: MSAA scene -> GTAO (params from hex-map-wfc PostFX.js) -> tilt-shift blur + vignette -> tone/colour out.
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uCream: { value: new THREE.Color() }, uBlur: { value: 1.6 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform vec3 uCream; uniform float uBlur; varying vec2 vUv;
    void main(){
      // cheap tilt-shift DOF: blur grows toward top/bottom edges
      float k = smoothstep(0.28, 0.62, abs(vUv.y - 0.5)) * uBlur;
      vec2 px = k / uRes; vec4 c = texture2D(tDiffuse, vUv)*0.2;
      for (int i=0;i<8;i++){ float a=float(i)*0.785398; c += texture2D(tDiffuse, vUv + vec2(cos(a),sin(a))*px*1.5)*0.1; }
      // vignette (hex-map-wfc formula 1 - clamp(len(uv-.5)*1.4)^1.5), faded toward cream instead of black
      float v = 1.0 - pow(clamp(length(vUv-0.5)*1.4, 0.0, 1.0), 1.5);
      gl_FragColor = vec4(mix(uCream, c.rgb, mix(0.55, 1.0, v)), 1.0);
    }`,
};

export function makeFx(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, cream: THREE.Color, w: number, h: number) {
  const dpr = renderer.getPixelRatio();
  // target created at CSS size, then composer.setPixelRatio scales it: otherwise a later composer.setSize(w,h)
  // would silently drop the passes to CSS resolution on dpr>1 screens (blurry live render vs dpr 1 screenshots)
  const floatOK = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
  const rt = new THREE.WebGLRenderTarget(w, h, { type: floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(dpr);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, w, h);
  ao.updateGtaoMaterial({ radius: 1, distanceExponent: 1, thickness: 1, scale: 1.5, samples: 16, distanceFallOff: 0.1, screenSpaceRadius: false });
  ao.blendIntensity = 0.85;
  composer.addPass(ao);
  const out = new OutputPass(); composer.addPass(out);
  const fin = new ShaderPass(FinishShader); fin.uniforms.uCream.value.copy(cream).convertLinearToSRGB(); fin.uniforms.uRes.value.set(w * dpr, h * dpr);
  composer.addPass(fin);
  // sprites would render as opaque slabs in GTAO's normal/depth pass, so hide them there
  const aoRender = ao.render.bind(ao); let hide: THREE.Object3D[] = [];
  ao.render = (...a: Parameters<typeof ao.render>) => { hide.forEach((o) => (o.visible = false)); aoRender(...a); hide.forEach((o) => (o.visible = true)); };
  return {
    hideDuringAO(o: THREE.Object3D[]) { hide = o; },
    composer, setSize(w: number, h: number) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); fin.uniforms.uRes.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio()); },
  };
}
