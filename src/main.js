import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import Lenis from 'lenis'

// The pin on the globe (Guwahati), and where the light trails fly to. [latitude, longitude]
const HOME = [26.14, 91.74]
const PLACES = [
  [28.6, 77.2], [19.1, 72.9], [12.97, 77.6], [1.35, 103.8],
  [25.2, 55.3], [35.7, 139.7], [51.5, -0.1], [-33.9, 151.2],
]

gsap.registerPlugin(ScrollTrigger, SplitText)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

// Dark menu text while clouds or daytime are behind it
ScrollTrigger.create({
  trigger: '.dawn', start: '62% top', endTrigger: '.dusk', end: '38% top',
  toggleClass: { targets: '.nav', className: 'on-day' },
})

if (!calm) {
  const lenis = new Lenis({ anchors: true })
  lenis.on('scroll', ScrollTrigger.update)
  gsap.ticker.add((t) => lenis.raf(t * 1000))
  gsap.ticker.lagSmoothing(0)

  gsap.from('.line > span', { yPercent: 110, duration: 1.3, stagger: 0.12, ease: 'expo.out', delay: 0.2 })
  gsap.from('.hero-foot', { autoAlpha: 0, y: 20, duration: 1, delay: 0.9 })

  document.fonts.ready.then(() => {
    // Words light up as you scroll through the statement
    const { words } = new SplitText('.statement', { type: 'words' })
    gsap.fromTo(words, { opacity: 0.25 }, {
      opacity: 1, stagger: 0.1, ease: 'none',
      scrollTrigger: { trigger: '.about', start: 'top 50%', end: 'top -35%', scrub: true },
    })
    ScrollTrigger.refresh()
  })

  // The kite's string unrolls as you reach it, and the kite sways
  gsap.from('.string', {
    strokeDashoffset: 1, ease: 'none',
    scrollTrigger: { trigger: '.thread-top', start: 'top 60%', end: 'bottom 75%', scrub: 0.6 },
  })
  gsap.fromTo('.kite', { rotation: -4, svgOrigin: '1040 160' }, { rotation: 5, svgOrigin: '1040 160', duration: 2.6, ease: 'sine.inOut', yoyo: true, repeat: -1 })

  gsap.utils.toArray('.art').forEach((el) => {
    gsap.from(el, {
      clipPath: 'inset(100% 0 0 0)', duration: 1.2, ease: 'expo.out',
      scrollTrigger: { trigger: el.parentElement, start: 'top 85%' },
    })
  })
}

// The 3D code is loaded separately so the text appears first
import('./planet.js')
  .then(({ createPlanet }) => createPlanet({
    mount: document.querySelector('#sky'),
    label: document.querySelector('#home-label'),
    home: HOME, places: PLACES, calm,
  }))
  .catch((err) => {
    console.warn('3D scene unavailable, showing the static version', err)
    document.body.classList.add('no-webgl')
  })
