# Credits (ideas and ported snippets, read from untrusted clones, nothing run)

- felixturner/hex-map-wfc, MIT. https://github.com/felixturner/hex-map-wfc
  Article: https://felixturner.github.io/hex-map-wfc/article/
  Ported from TSL/WebGPU to plain GLSL/WebGL: coast wave bands with animated break noise and caustic
  sparkle (src/hexmap/effects/Water.js, parameters kept), AO parameters (GTAO radius 1, scale 1.5,
  thickness 1, soft AO) via three's GTAOPass (PostFX.js), vignette formula (PostFX.js), shadow
  setup idea (ortho light, 0.0005 bias, big map). Their DOF is replaced by a cheap tilt-shift blur.
  Their mask-RT wave pipeline is replaced by a CPU-built coast distance texture.
- Alexander Ameye, stylised water recipe, https://ameye.dev/notes/stylized-water-shader/
  (no licence stated; technique only, own code): depth gradient, noisy foam line, fresnel tint.
- gunyakov/three-hex-map, MPL-2.0: ideas only (InstancedMesh per tile type, fog-of-war layer ->
  our mist sprites over locked tiles). No files copied.
- Bunkerbewohner/threejs-hex-map, MIT: read for tile blending; not ported (shader terrain blending
  is overkill here), soft colour mixing by mastery done per instance instead.
- HextoryWorld/ProceduralHexTerrainGenerator, MIT: only skimmed, nothing copied.
- three.js examples (MIT): MapControls/OrbitControls, EffectComposer, GTAOPass, OutputPass, webgl_shadow setup.
- Polish round: EffectComposer pixel-ratio handling follows three.js EffectComposer.setPixelRatio docs; dynamic road ribbon
  y-update and view-offset camera shift (PerspectiveCamera/OrthographicCamera.setViewOffset, three.js, MIT) are own code.
