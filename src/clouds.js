import * as THREE from 'three'

const DETAIL = 0.6 // clouds are soft, so they are drawn small and scaled up. Raise for sharper, slower clouds

// Draws the sky between night and day: deep blue, then azure, then cloud.
// It fills the .dawn and .dusk sections and is anchored to the page, so you scroll through it.
export function createClouds(time) {
  const uniforms = {
    time,
    res: { value: new THREE.Vector2(1, 1) }, // canvas size in CSS pixels
    ratio: { value: 1 },
    band: { value: new THREE.Vector2() }, // section top and height, in CSS pixels
    flip: { value: 0 }, // 0: night to day, 1: day to night
  }
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
      vertexShader: `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec2 res, band; uniform float time, ratio, flip;

        float hash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                     mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        const mat2 turn = mat2(1.6, 1.2, -1.2, 1.6);
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 6; i++) { v += a * noise(p); p = turn * p + 7.3; a *= 0.5; }
          return v;
        }
        // Rounded puffs with soft, broken edges
        float cloud(vec2 p) {
          float base = fbm(p);
          float puff = noise(p * 2.3 + base * 0.8);
          return base * 0.84 + puff * 0.14;
        }
        void layer(inout vec3 col, vec2 p, float cover, float haze) {
          float d = cloud(p);
          float edge = mix(0.72, 0.12, cover);
          float a = smoothstep(edge, edge + 0.2, d);
          if (a <= 0.0) return;
          // Compare with the cloud nearer the sun to find lit tops and shaded bases
          float light = clamp(0.62 + (d - cloud(p + vec2(0.07, 0.16))) * 2.6, 0.0, 1.0);
          vec3 c = mix(vec3(0.56, 0.71, 0.88), vec3(1.0), light);
          col = mix(col, mix(c, col, haze), a * 0.96);
        }
        void main() {
          vec2 px = vec2(gl_FragCoord.x, res.y * ratio - gl_FragCoord.y) / ratio;
          float t = (px.y - band.x) / band.y;
          vec2 p = vec2(px.x, band.x - px.y) / max(res.y, res.x * 0.55);
          t = min(mix(t, 1.0 - t, flip), 1.0);
          if (t < 0.0) discard;

          vec3 col = mix(vec3(0.02, 0.07, 0.15), vec3(0.04, 0.27, 0.60), smoothstep(0.0, 0.32, t));
          col = mix(col, vec3(0.22, 0.58, 0.91), smoothstep(0.25, 0.55, t));
          col = mix(col, vec3(0.66, 0.85, 0.97), smoothstep(0.5, 0.9, t));

          float cover = smoothstep(0.2, 1.0, t);
          float drift = time * 0.012;
          // Far clouds are smaller, hazier and slower than near ones
          layer(col, p * vec2(3.4, 5.2) + vec2(drift, 9.0 + flip * 47.0), cover * 0.72, 0.4);
          layer(col, p * vec2(1.7, 2.7) + vec2(drift * 1.8, 3.0 + flip * 47.0), cover, 0.0);

          col = mix(col, vec3(0.933, 0.965, 0.992), smoothstep(0.8, 0.98, t)); // --day
          gl_FragColor = vec4(col, smoothstep(0.0, 0.26, t));
        }`,
    }),
  )
  sky.frustumCulled = false
  const scene = new THREE.Scene().add(sky)
  const camera = new THREE.Camera()
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { map: { value: target.texture } },
      transparent: true, depthTest: false, depthWrite: false,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = 10
  return {
    mesh,
    resize(w, h) {
      uniforms.res.value.set(w, h)
      uniforms.ratio.value = DETAIL
      target.setSize(Math.ceil(w * DETAIL), Math.ceil(h * DETAIL))
    },
    // Show whichever section is on screen (they are never visible together)
    update(renderer, dawn, dusk, vh) {
      const rect = dawn.bottom > 0 ? dawn : dusk
      mesh.visible = rect.top < vh && rect.bottom > 0
      uniforms.band.value.set(rect.top, rect.height)
      uniforms.flip.value = rect === dusk ? 1 : 0
      if (!mesh.visible) return
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
    },
  }
}
