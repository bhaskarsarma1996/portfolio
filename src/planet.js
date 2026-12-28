import * as THREE from 'three'
import { feature } from 'topojson-client'
import land from 'world-atlas/land-110m.json'
import { createClouds } from './clouds.js'

const ATMOSPHERE = 1.32 // glow radius, planet = 1
const rad = Math.PI / 180

const toVec = ([lat, lon], r = 1) => new THREE.Vector3(
  Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad), Math.cos(lat * rad) * Math.cos(lon * rad),
).multiplyScalar(r)

// Paint the continents on a small canvas, so any lat/lon can be tested for land
function landTest() {
  const w = 1440, h = 720
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h })
    .getContext('2d', { willReadFrequently: true })
  const geo = feature(land, land.objects.land)
  ctx.beginPath()
  for (const f of geo.features ?? [geo]) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    for (const ring of polys.flat()) {
      // Unwrap coastlines that cross the date line, so they don't smear across the map
      const pts = []
      for (const [lon, lat] of ring) {
        const prev = pts.length ? pts.at(-1)[0] : lon
        pts.push([lon - Math.round((lon - prev) / 360) * 360, lat])
      }
      // Antarctica circles the pole: close it along the bottom edge
      if (Math.abs(pts.at(-1)[0] - pts[0][0]) > 180) pts.push([pts.at(-1)[0], -90], [pts[0][0], -90])
      for (const shift of [-180, 180, 540]) {
        pts.forEach(([lon, lat], i) => ctx[i ? 'lineTo' : 'moveTo']((lon + shift) * 4, (90 - lat) * 4))
        ctx.closePath()
      }
    }
  }
  ctx.fill('evenodd')
  const { data } = ctx.getImageData(0, 0, w, h)
  return (lat, lon) => {
    const x = Math.min(w - 1, Math.floor((lon + 180) * 4))
    const y = Math.min(h - 1, Math.floor((90 - lat) * 4))
    return data[(y * w + x) * 4 + 3] > 127
  }
}

function dotGeometry(count) {
  const isLand = landTest()
  const pos = [], seed = []
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count
    const lat = Math.asin(y) / rad
    const lon = (((i * golden) / rad) % 360) - 180
    if (!isLand(lat, lon)) continue
    const v = toVec([lat, lon], 1.003)
    pos.push(v.x, v.y, v.z)
    seed.push(Math.random())
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1))
  return g
}

export function createPlanet({ mount, label, home, places, calm }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  mount.append(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50)
  camera.position.z = 5

  const u = {
    sun: { value: new THREE.Vector3() },
    center: { value: new THREE.Vector3() },
    radius: { value: 1 },
    time: { value: 0 },
    build: { value: calm ? 1 : 0 },
    dots: { value: 1 },
    px: { value: 1 },
    azure: { value: new THREE.Color('#3d9be9') },
    white: { value: new THREE.Color('#d8f0ff') },
    deep: { value: new THREE.Color('#0b4db5') },
  }
  // Raw display colours are used on purpose, so they match the CSS palette
  for (const k of ['azure', 'white', 'deep']) u[k].value.convertLinearToSRGB()

  const body = new THREE.Group() // position and scale
  const globe = new THREE.Group() // spin
  body.add(globe)
  scene.add(body)

  const worldVert = /* glsl */ `
    varying vec3 vPos; varying vec3 vN;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vPos = w.xyz; vN = normalize(mat3(modelMatrix) * position);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`
  const palette = /* glsl */ `
    uniform vec3 sun, azure, white, deep;
    // Light wraps around the whole edge once the sun is behind the planet
    float eclipse() { return max(-sun.z - 0.5, 0.0) * 1.3; }
    vec3 skyColor(float s) {
      return mix(mix(deep, azure, smoothstep(-0.55, 0.15, s)), white, smoothstep(0.35, 0.95, s));
    }`

  body.add(new THREE.Mesh(
    new THREE.SphereGeometry(1, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: u, vertexShader: worldVert,
      fragmentShader: /* glsl */ `
        varying vec3 vPos; varying vec3 vN; ${palette}
        void main() {
          vec3 n = normalize(vN);
          float s = dot(n, sun) + eclipse();
          float rim = 1.0 - max(dot(n, normalize(cameraPosition - vPos)), 0.0);
          float lit = smoothstep(-0.5, 0.6, s);
          vec3 c = vec3(0.012, 0.045, 0.10) + deep * 0.10 * lit;
          c += skyColor(s) * (pow(rim, 3.0) * 0.55 + pow(rim, 9.0) * 0.6) * lit;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  ))

  // Glow: how closely each view ray passes the planet decides its brightness
  body.add(new THREE.Mesh(
    new THREE.SphereGeometry(ATMOSPHERE, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: u, vertexShader: worldVert, side: THREE.BackSide,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      fragmentShader: /* glsl */ `
        varying vec3 vPos; varying vec3 vN; uniform vec3 center; uniform float radius; ${palette}
        void main() {
          vec3 d = normalize(vPos - cameraPosition);
          vec3 near = cameraPosition + d * dot(center - cameraPosition, d) - center;
          float b = length(near) / radius;
          float h = clamp((${ATMOSPHERE.toFixed(2)} - b) / ${(ATMOSPHERE - 1).toFixed(2)}, 0.0, 1.0);
          float s = dot(normalize(near), sun) + eclipse();
          float glow = (pow(h, 3.5) * 0.65 + pow(h, 16.0) * 0.6) * smoothstep(-0.6, 0.5, s);
          gl_FragColor = vec4(skyColor(s) * glow, glow);
        }`,
    }),
  ))

  globe.add(new THREE.Points(
    dotGeometry(innerWidth < 760 ? 32000 : 52000),
    new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, depthTest: false, // far side is faded in the shader
      vertexShader: /* glsl */ `
        attribute float seed; uniform vec3 sun; uniform float build, time, px, radius;
        varying float vA; varying float vS;
        void main() {
          float t = smoothstep(seed * 0.5, seed * 0.5 + 0.5, build);
          vec3 p = position * (1.0 + (1.0 - t) * (0.25 + seed * 0.9));
          vec4 w = modelMatrix * vec4(p, 1.0);
          vec3 n = normalize(mat3(modelMatrix) * position);
          float facing = max(dot(n, normalize(cameraPosition - w.xyz)), 0.0);
          vS = dot(n, sun);
          float twinkle = 0.85 + 0.15 * sin(time * 1.5 + seed * 40.0);
          vA = t * twinkle * (0.32 + 0.68 * smoothstep(-0.4, 0.7, vS)) * smoothstep(0.0, 0.35, facing);
          gl_Position = projectionMatrix * viewMatrix * w;
          gl_PointSize = px * pow(radius, 0.6) * 0.0095 / gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 white; uniform float dots; varying float vA; varying float vS;
        void main() {
          float a = smoothstep(0.5, 0.32, length(gl_PointCoord - 0.5));
          vec3 c = mix(vec3(0.52, 0.74, 0.98), mix(white, vec3(1.0), 0.45), smoothstep(0.0, 0.8, vS));
          gl_FragColor = vec4(c, a * vA * dots);
        }`,
    }),
  ))

  // Light trails from home to each place
  const from = toVec(home, 1.004)
  places.forEach((place, i) => {
    const to = toVec(place, 1.004)
    const lift = 1 + from.distanceTo(to) * 0.42
    const mid = (k) => from.clone().lerp(to, k).normalize().multiplyScalar(lift)
    const curve = new THREE.CubicBezierCurve3(from, mid(0.3), mid(0.7), to)
    globe.add(new THREE.Mesh(
      new THREE.TubeGeometry(curve, 64, 0.0026, 5),
      new THREE.ShaderMaterial({
        uniforms: { ...u, offset: { value: i * 0.37 } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `varying float vT; void main() { vT = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float time, offset, build, dots; uniform vec3 azure, white; varying float vT;
          void main() {
            float head = fract(time * 0.13 + offset) * 1.7;
            float d = head - vT;
            float trail = step(0.0, d) * smoothstep(0.6, 0.0, d);
            float a = (trail + 0.13) * smoothstep(0.8, 1.0, build) * dots;
            gl_FragColor = vec4(mix(azure, white, trail), a);
          }`,
      }),
    ))
  })

  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffd36b' }))
  pin.position.copy(from)
  globe.add(pin)

  const starPos = []
  for (let i = 0; i < 500; i++) {
    starPos.push((Math.random() - 0.5) * 34, (Math.random() - 0.5) * 18, -10 - Math.random() * 5)
  }
  const starGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3))
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: '#bcd9ff', size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0.45,
  })))

  const clouds = createClouds(u.time)
  scene.add(clouds.mesh)
  document.body.classList.add('has-clouds')

  // Three poses: hero, horizon (about), eclipse (contact)
  let poses
  function resize() {
    const w = mount.clientWidth, h = mount.clientHeight
    const ratio = Math.min(devicePixelRatio, 2)
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h)
    clouds.resize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    const tan = Math.tan(17.5 * rad)
    u.px.value = (h * ratio) / tan
    const H = tan * 5, W = H * camera.aspect // half the visible height and width
    const wide = camera.aspect > 1
    poses = [
      wide
        ? { x: W * 0.42, y: -H * 0.06, s: Math.min(H * 0.86, W * 0.62), dots: 1, sun: [0.55, 0.75, 0.25] }
        : { x: W * 0.3, y: H * 0.3, s: W * 0.98, dots: 1, sun: [0.45, 0.8, 0.25] },
      { x: 0, y: -H * 0.25 - (wide ? 2 : 1.6), s: wide ? 2 : 1.6, dots: 0.5, sun: [-0.35, 0.9, -0.1] },
      { x: 0, y: 0, s: Math.min(H * 0.72, W * 0.86), dots: 0.12, sun: [0.1, 0.2, -0.97] },
    ]
  }
  resize()
  addEventListener('resize', resize)

  const about = document.querySelector('.about')
  const dawn = document.querySelector('.dawn')
  const dusk = document.querySelector('.dusk')
  const contact = document.querySelector('.contact')
  const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp
  const ease = (t) => t * t * (3 - 2 * t)
  const mixPose = (a, b, t) => ({
    x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), s: lerp(a.s, b.s, t), dots: lerp(a.dots, b.dots, t),
    sun: a.sun.map((v, i) => lerp(v, b.sun[i], t)),
  })

  const pointer = { x: 0, y: 0 }, look = { x: 0, y: 0 }
  if (!calm) addEventListener('pointermove', (e) => {
    pointer.x = e.clientX / innerWidth - 0.5
    pointer.y = e.clientY / innerHeight - 0.5
  }, { passive: true })

  const v = new THREE.Vector3(), c = new THREE.Vector3()
  let last = performance.now(), smooth = null

  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.1)
    last = now
    const vh = innerHeight
    const dawnRect = dawn.getBoundingClientRect(), duskRect = dusk.getBoundingClientRect()
    const duskTop = duskRect.top
    // The daytime sections cover the canvas completely, so skip the work
    if (dawnRect.bottom < 0 && duskTop > vh) return

    const toAbout = ease(clamp(1 - about.getBoundingClientRect().top / vh, 0, 1))
    const target = duskTop < vh ? 2 : toAbout
    // Ease between poses, but switch instantly while hidden by daylight
    smooth = smooth === null || calm || Math.abs(target - smooth) > 0.99 ? target : lerp(smooth, target, 1 - Math.exp(-dt * 6))
    const p = smooth > 1 ? poses[2] : mixPose(poses[0], poses[1], smooth)

    if (!calm) {
      u.time.value += dt
      u.build.value = Math.min(1, u.build.value + dt / 2.6)
    }
    look.x += (pointer.x - look.x) * (1 - Math.exp(-dt * 3))
    look.y += (pointer.y - look.y) * (1 - Math.exp(-dt * 3))

    clouds.update(renderer, dawnRect, duskRect, vh)

    // In the last section the planet rises into view together with the text
    const rise = smooth > 1 ? (contact.getBoundingClientRect().top / vh) * 2 * Math.tan(17.5 * rad) * 5 : 0
    body.position.set(p.x, p.y - rise, 0)
    body.scale.setScalar(p.s)
    // Sway around home instead of spinning away from it
    globe.rotation.y = -home[1] * rad + Math.sin(u.time.value * 0.12) * 0.3 + look.x * 0.35 + smooth * 0.5
    globe.rotation.x = home[0] * rad * 0.55 + look.y * 0.2 + smooth * 0.35
    u.center.value.copy(body.position)
    u.radius.value = p.s
    u.dots.value = p.dots
    u.sun.value.set(...p.sun).normalize()
    pin.visible = smooth <= 1

    pin.getWorldPosition(v)
    c.copy(v).sub(body.position).normalize()
    const facing = c.dot(camera.position.clone().sub(v).normalize())
    v.project(camera)
    const labelX = Math.min(((v.x + 1) / 2) * mount.clientWidth + 12, mount.clientWidth - label.offsetWidth - 14)
    label.style.transform = `translate(${labelX}px, ${((1 - v.y) / 2) * mount.clientHeight - 34}px)`
    label.style.opacity = clamp(facing * 5, 0, 1) * clamp(1 - smooth * 3, 0, 1) * clamp(u.build.value * 5 - 4, 0, 1)

    renderer.render(scene, camera)
  })
}
