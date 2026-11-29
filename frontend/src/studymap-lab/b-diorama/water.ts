import * as THREE from "three";

// Water plane. Wave bands + break noise + sparkle ported from felixturner/hex-map-wfc (MIT) Water.js (TSL -> GLSL);
// depth gradient / foam / fresnel after Alexander Ameye's stylised water recipe. See CREDITS.md.
export type Coast = { cx: number; cz: number; half: number; points: { x: number; z: number }[] };

export function makeWater(coast: Coast, cream: THREE.Color) {
  const N = 256, MAXD = 4;
  const data = new Uint8Array(N * N * 4);
  const { cx, cz, half, points } = coast;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = cx - half + ((i + 0.5) / N) * half * 2, z = cz - half + ((j + 0.5) / N) * half * 2;
    let m = 1e9;
    for (const p of points) { const d = Math.hypot(p.x - x, p.z - z); if (d < m) m = d; }
    const d = Math.min(MAXD, Math.max(0, m - 0.93));
    const o = (j * N + i) * 4; data[o] = Math.round((d / MAXD) * 255); data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;

  const uniforms = {
    uTime: { value: 0 }, uDist: { value: tex }, uMaxD: { value: MAXD },
    uBox: { value: new THREE.Vector3(cx - half, cz - half, half * 2) },
    uCenter: { value: new THREE.Vector2(cx, cz) }, uFade: { value: new THREE.Vector2(half * 0.75, half * 1.5) },
    uShallow: { value: new THREE.Color(0x8fd3c8) }, uDeep: { value: new THREE.Color(0x4a9aa8) },
    uCream: { value: cream.clone() }, uSky: { value: new THREE.Color(0xf4f0e0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: false, depthWrite: true,
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vW;
      uniform float uTime, uMaxD; uniform sampler2D uDist; uniform vec3 uBox; uniform vec2 uCenter, uFade;
      uniform vec3 uShallow, uDeep, uCream, uSky;
      float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
      float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){
        vec2 uv = (vW.xz - uBox.xy)/uBox.z;
        float d = texture2D(uDist, uv).r * uMaxD;
        float t = uTime;
        float n = vn(vec3(vW.xz*0.9, t*0.25));
        // depth gradient (Ameye)
        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 2.6, d));
        // soft large-scale colour variation
        col *= 0.94 + 0.10*vn(vec3(vW.xz*0.25, t*0.05));
        // sparkle (hex-map-wfc: threshold 0.29, contrast 17.5, opacity ~0.1)
        float sp = clamp((vn(vec3(vW.xz*5.0 + t*0.08, t*0.35)) - 0.70)*17.5, 0., 1.);
        col += vec3(sp*0.07);
        // wave bands outward from the coast (hex-map-wfc Water.js)
        float ld = clamp((d-0.30)/1.9, 0., 1.);
        float ph = sin(ld*3.*6.2831853 - t*2.0)*.5+.5;
        float band = clamp((ph - mix(0.61, 0.99, ld))*40., 0., 1.);
        float brk = 0.6*(vn(vec3(vW.xz*3.0, t*.15))) + 0.4*(vn(vec3(vW.xz*.6, t*.08)));
        band *= clamp((brk - 0.40)*20., 0., 1.) * clamp(ld*8.,0.,1.) * clamp((1.-ld)*5.,0.,1.) * clamp(d*3.,0.,1.);
        col += vec3(band*0.32);
        // shore foam (Ameye): noisy threshold on distance to land
        float foam = 1. - smoothstep(0.0, 0.16, d + (n-0.5)*0.22 + sin(t*1.4 + d*9.)*0.03);
        col = mix(col, vec3(1.), clamp(foam,0.,1.)*0.85);
        // fresnel-ish tint using a noise-perturbed normal
        vec3 N = normalize(vec3((vn(vec3(vW.xz*1.3+3., t*.2))-.5)*.5, 1., (vn(vec3(vW.xz*1.3-7., t*.2))-.5)*.5));
        vec3 V = normalize(cameraPosition - vW);
        col = mix(col, uSky, pow(1. - clamp(dot(N,V),0.,1.), 3.)*0.35);
        // dissolve into the cream backdrop
        col = mix(col, uCream, smoothstep(uFade.x, uFade.y, length(vW.xz-uCenter)));
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const geo = new THREE.PlaneGeometry(half * 4, half * 4); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat); mesh.position.set(cx, 0.05, cz); mesh.name = "water";
  return { mesh, uniforms };
}
