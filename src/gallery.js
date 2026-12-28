// Projects on a 3D ring, turned by the page scroll.
// Without this script (or with reduced motion, or on very short screens) the
// same cards are a normal row that scrolls sideways; see .projects in style.css.
const STEP = 38 // degrees between two cards
const RADIUS = 1.5 // ring radius, in card widths
const HOLD = 0.28 // share of each step where a card rests at the front

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export function createGallery({ calm, scrollTo, onLayout }) {
  const gallery = document.querySelector('.gallery')
  const list = gallery.querySelector('.projects')
  const cards = [...list.children]
  const count = gallery.querySelector('.count')
  const [prev, next] = gallery.querySelectorAll('.turn')
  const last = cards.length - 1
  const tall = matchMedia('(min-height: 540px)')
  let is3d = false
  let active = -1

  gallery.style.setProperty('--steps', last)

  const setActive = (i) => {
    if (i === active) return
    active = i
    count.textContent = `${i + 1} of ${cards.length}`
    prev.disabled = i === 0
    next.disabled = i === last
    cards.forEach((card, n) => {
      card.classList.toggle('is-front', n === i)
      if (n !== i) card.querySelector('video')?.pause()
    })
  }

  // Where the gallery is, from 0 (first card) to `last`, resting at whole numbers
  const position = () => {
    const travel = gallery.offsetHeight - innerHeight
    const raw = clamp(-gallery.getBoundingClientRect().top / travel, 0, 1) * last
    const i = Math.floor(raw)
    const t = clamp((raw - i - HOLD) / (1 - 2 * HOLD), 0, 1)
    return i + t * t * (3 - 2 * t)
  }

  const draw = () => {
    if (!is3d) return
    const p = position()
    const r = cards[0].offsetWidth * RADIUS
    cards.forEach((card, i) => {
      const d = i - p
      const away = Math.abs(d)
      card.style.transform = `translateZ(${-r}px) rotateY(${d * STEP}deg) translateZ(${r}px)`
      card.style.zIndex = 100 - Math.round(away * 10)
      card.style.visibility = away * STEP < 85 ? 'visible' : 'hidden'
      card.style.setProperty('--away', Math.min(away, 1).toFixed(3))
    })
    setActive(Math.round(p))
  }

  const goTo = (i) => {
    i = clamp(i, 0, last)
    if (is3d) {
      const top = gallery.getBoundingClientRect().top + scrollY
      scrollTo(top + (i / last) * (gallery.offsetHeight - innerHeight))
    } else {
      const c = cards[i]
      list.scrollTo({ left: c.offsetLeft - (list.clientWidth - c.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' })
    }
  }

  const layout = () => {
    const want = !calm && tall.matches
    if (want !== is3d) {
      is3d = want
      gallery.classList.toggle('is-3d', is3d)
      if (!is3d) cards.forEach((c) => c.removeAttribute('style'))
      onLayout()
    }
    is3d ? draw() : rowScroll()
  }

  const rowScroll = () => {
    if (is3d) return
    const mid = list.scrollLeft + list.clientWidth / 2
    const dist = cards.map((c) => Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid))
    setActive(dist.indexOf(Math.min(...dist)))
  }

  prev.addEventListener('click', () => goTo(active - 1))
  next.addEventListener('click', () => goTo(active + 1))
  list.addEventListener('scroll', rowScroll, { passive: true })

  // Tabbing to a link in another card brings that card to the front
  list.addEventListener('focusin', (e) => {
    const i = cards.indexOf(e.target.closest('.project'))
    if (is3d && i !== active && e.target.matches(':focus-visible')) goTo(i)
  })

  // Click a side card to bring it forward; swipe or drag to turn the ring
  let start = null
  let swiped = false
  list.addEventListener('pointerdown', (e) => {
    swiped = false
    start = is3d && e.isPrimary && !e.target.closest('.is-front video') ? { x: e.clientX, y: e.clientY } : null
  })
  addEventListener('pointerup', (e) => {
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    start = null
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return
    swiped = true
    goTo(active + (dx < 0 ? 1 : -1))
  })
  addEventListener('pointercancel', () => { start = null })
  list.addEventListener('dragstart', (e) => { if (is3d) e.preventDefault() })
  list.addEventListener('click', (e) => {
    if (!is3d) return
    const i = cards.indexOf(e.target.closest('.project'))
    if (!swiped && (i < 0 || i === active)) return
    e.preventDefault()
    e.stopPropagation()
    if (!swiped) goTo(i)
    swiped = false
  }, true)

  // If scrolling stops between two cards, finish the turn to the nearest one
  let touching = false
  let timer
  const settle = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!is3d || touching) return
      const p = position()
      if (Math.abs(p - Math.round(p)) > 0.01) goTo(Math.round(p))
    }, 180)
  }
  addEventListener('touchstart', () => { touching = true }, { passive: true })
  for (const type of ['touchend', 'touchcancel']) {
    addEventListener(type, (e) => { touching = e.touches.length > 0; settle() }, { passive: true })
  }

  addEventListener('scroll', () => { draw(); settle() }, { passive: true })
  addEventListener('resize', layout)
  tall.addEventListener('change', layout)
  layout()
}
