import { GameAudio } from './audio'
import {
  ALL_FRUIT_KINDS,
  FRUIT_JUICE,
  FRUIT_KINDS,
  FRUIT_SCALE,
  drawFruitHalf,
  drawWholeFruit,
  ensureFruitSprites,
} from './fruits'
import { HAND_CONNECTIONS, HandTracker, type TrackedHand } from './handTracker'
import {
  BladeSmoother,
  getComfortZone,
  mapComfortX,
  mapComfortY,
  setComfortSensitivity,
} from './oneEuro'
import type { CameraStatus, FruitKind, GameMode, HudState, RankId, Screen, Sensitivity } from './types'

const BEST_CLASSIC = 'gesture-fruit-ninja:best:classic'
const BEST_FRENZY = 'gesture-fruit-ninja:best:frenzy'
const MUTED_KEY = 'gesture-fruit-ninja:muted'
const SENSITIVITY_KEY = 'gesture-fruit-ninja:sensitivity'

interface Fruit {
  id: number
  kind: FruitKind
  x: number
  y: number
  vx: number
  vy: number
  r: number
  rotation: number
  spin: number
  sliced: boolean
  bonus: boolean
  hits: number
  lastHitAt: number
}

interface Half {
  kind: FruitKind
  x: number
  y: number
  vx: number
  vy: number
  r: number
  rotation: number
  spin: number
  cutAngle: number
  side: 1 | -1
  life: number
}

interface Bomb {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  r: number
  rotation: number
  spin: number
  fuse: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
  gravity: number
  kind: 'juice' | 'spark' | 'smoke' | 'ember'
}

interface Splatter {
  x: number
  y: number
  r: number
  color: string
  life: number
  maxLife: number
  blobs: Array<{ dx: number; dy: number; r: number }>
}

interface TrailPoint {
  x: number
  y: number
  t: number
  speed: number
}

interface FlashLine {
  x1: number
  y1: number
  x2: number
  y2: number
  life: number
}

interface Floater {
  x: number
  y: number
  text: string
  life: number
  color: string
}

interface MissMark {
  x: number
  life: number
  maxLife: number
}

interface Blade {
  active: boolean
  x: number
  y: number
  px: number
  py: number
  speed: number
  trail: TrailPoint[]
}

interface PathPoint {
  x: number
  y: number
  t: number
}

interface HandSlot {
  smoother: BladeSmoother
  blade: Blade
  lastRealAt: number
  lastRealX: number
  lastRealY: number
  hasReal: boolean
  seenReal: boolean
}

type BladeStyle = 'silver' | 'cyan' | 'crimson' | 'gold' | 'fever'

interface Burst {
  x: number
  y: number
  life: number
  maxLife: number
  kind: 'star' | 'ring' | 'nova'
}

const MAX_PARTICLES = 220
const MAX_GOLDEN_FRUITS = 18
const FRUIT_HIT_MARGIN = 1.15
const BOMB_HIT_MARGIN = 0.86
const POME_HITS = 5
const POME_HIT_GAP_MS = 70

function readBest(key: string): number {
  try {
    const raw = localStorage.getItem(key)
    const value = raw ? Number(raw) : 0
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

function writeBest(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Private mode can block storage; the session still plays.
  }
}

function readSensitivity(): Sensitivity {
  try {
    return localStorage.getItem(SENSITIVITY_KEY) === 'high' ? 'high' : 'standard'
  } catch {
    return 'standard'
  }
}

function rankFor(mode: GameMode, score: number): { rank: RankId; title: string } {
  const cuts = mode === 'frenzy' ? [20, 40, 70] : [8, 18, 32]
  if (score >= (cuts[2] ?? 32)) return { rank: 'S+', title: '剑圣' }
  if (score >= (cuts[1] ?? 18)) return { rank: 'S', title: '宗师' }
  if (score >= (cuts[0] ?? 8)) return { rank: 'A', title: '达人' }
  return { rank: 'B', title: '见习' }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1'
  } catch {
    return false
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function isSpecialKind(kind: FruitKind): boolean {
  return kind === 'goldenApple' || kind === 'freezeBanana' || kind === 'pomegranate'
}

function compactInPlace<T>(items: T[], keep: (item: T) => boolean): void {
  let write = 0
  for (let read = 0; read < items.length; read++) {
    const item = items[read]
    if (item !== undefined && keep(item)) {
      if (write !== read) items[write] = item
      write += 1
    }
  }
  items.length = write
}

function segmentHitsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const r2 = radius * radius
  if (len2 < 0.25) {
    const ox = cx - x1
    const oy = cy - y1
    return ox * ox + oy * oy <= r2
  }
  let t = ((cx - x1) * dx + (cy - y1) * dy) / len2
  t = clamp(t, 0, 1)
  const px = x1 + t * dx
  const py = y1 + t * dy
  const ox = cx - px
  const oy = cy - py
  return ox * ox + oy * oy <= r2
}

export class FruitGame {
  private readonly canvas: HTMLCanvasElement
  private readonly pipCanvas: HTMLCanvasElement
  private readonly pipCtx: CanvasRenderingContext2D | null
  private readonly video: HTMLVideoElement
  private readonly onHud: (hud: HudState) => void
  private readonly ctx: CanvasRenderingContext2D
  private readonly audio = new GameAudio()
  private readonly tracker = new HandTracker()
  private readonly handSlots: [HandSlot, HandSlot] = [this.makeSlot(), this.makeSlot()]
  private wood: HTMLCanvasElement | null = null
  private freezeGradient: CanvasGradient | null = null
  private dangerGradient: CanvasGradient | null = null
  private raf = 0
  private lastNow = 0
  private width = 0
  private height = 0
  private dpr = 1
  private pipWidth = 0
  private pipHeight = 0
  private pipDpr = 1
  private pipDirty = true
  private lastPipVideoTime = -1
  private lastPipHandVersion = -1
  private running = false
  private screen: Screen = 'menu'
  private mode: GameMode = 'classic'
  private score = 0
  private lives = 3
  private timeLeft = 60
  private lastCountdownTick = 6
  private elapsed = 0
  private spawnTimer = 0.6
  private nextId = 1
  private fruits: Fruit[] = []
  private halves: Half[] = []
  private bombs: Bomb[] = []
  private particles: Particle[] = []
  private splatters: Splatter[] = []
  private flashes: FlashLine[] = []
  private floaters: Floater[] = []
  private missMarks: MissMark[] = []
  private pointer: Blade = this.emptyBlade()
  private bursts: Burst[] = []
  private pointerDown = false
  private activePointerId: number | null = null
  private lastPointerTime = 0
  private pointerPath: PathPoint[] = []
  private bombSprite: HTMLCanvasElement | null = null
  private lastHandVersion = -1
  private sensitivity: Sensitivity = readSensitivity()
  private goldUntil = 0
  private freezeUntil = 0
  private pomeSlowUntil = 0
  private feverUntil = 0
  private speedlineUntil = 0
  private goldShowerAt = 0
  private pausedAt = 0
  private needsPausedDraw = false
  private eggsTriggered = 0
  private rank: RankId = 'B'
  private rankTitle = '见习'
  private notice: string | null = null
  private noticeKey = 0
  private noticeUntil = 0
  private fruitsSliced = 0
  private maxCombo = 0
  private newBest = false
  private comboCount = 0
  private lastSliceAt = 0
  private comboText: string | null = null
  private comboKey = 0
  private comboUntil = 0
  private hitStop = 0
  private shake = 0
  private flash = 0
  private overReason = ''
  private bestClassic = readBest(BEST_CLASSIC)
  private bestFrenzy = readBest(BEST_FRENZY)
  private pip = false
  private attract: Fruit[] = []
  private lastHud: HudState | null = null
  private hudDirty = true
  private destroyed = false
  private reducedMotionQuery: MediaQueryList | null = null
  private reducedMotion = false

  // Reusable ribbon buffers to avoid redundant Math.hypot across passes.
  private readonly ribbonX: number[] = []
  private readonly ribbonY: number[] = []
  private readonly ribbonNx: number[] = []
  private readonly ribbonNy: number[] = []
  private readonly ribbonHalf: number[] = []

  constructor(
    canvas: HTMLCanvasElement,
    pipCanvas: HTMLCanvasElement,
    video: HTMLVideoElement,
    onHud: (hud: HudState) => void,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas unsupported')
    this.canvas = canvas
    this.pipCanvas = pipCanvas
    this.pipCtx = pipCanvas.getContext('2d', { alpha: false })
    this.video = video
    this.onHud = onHud
    this.ctx = ctx
    this.audio.setMuted(readMuted())
    this.reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
    this.reducedMotion = this.reducedMotionQuery?.matches ?? false
    this.tracker.setStatusListener(this.onTrackerStatus)
    ensureFruitSprites()
    this.bombSprite = this.bakeBomb()
    this.applySensitivity(this.sensitivity)
    this.resize()
    this.bind()
    this.seedAttract()
    this.pushHud(true)
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.lastNow = performance.now()
    const loop = (now: number) => {
      if (!this.running) return
      this.frame(now)
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  destroy(): void {
    this.destroyed = true
    this.running = false
    cancelAnimationFrame(this.raf)
    this.tracker.setStatusListener(null)
    this.unbind()
    this.tracker.stop()
    this.audio.dispose()
  }

  async enableCamera(): Promise<void> {
    await this.audio.unlock()
    if (this.destroyed) return
    const status = await this.tracker.start(this.video)
    if (this.destroyed) return
    if (status === 'no-hand' || status === 'tracking') {
      this.pip = true
      this.pipWidth = 0
      this.pipHeight = 0
      this.pipDirty = true
    }
    if (this.screen !== 'menu' && (status === 'denied' || status === 'unavailable' || status === 'error')) {
      this.showNotice(this.tracker.message, 3000)
    }
    this.hudDirty = true
    this.pushHud(true)
  }

  togglePip(): void {
    void this.audio.unlock()
    const status = this.tracker.status
    if (status === 'starting') return
    if (status === 'idle' || status === 'denied' || status === 'unavailable' || status === 'error') {
      void this.enableCamera()
      return
    }
    this.pip = !this.pip
    if (this.pip) {
      this.pipWidth = 0
      this.pipHeight = 0
      this.pipDirty = true
    }
    this.hudDirty = true
    this.pushHud(true)
  }

  toggleGestureCamera(): void {
    void this.audio.unlock()
    const status = this.tracker.status
    if (status === 'starting') return
    if (status === 'tracking' || status === 'no-hand') {
      this.tracker.stop()
      this.pip = false
      this.resetHandSlots()
      this.hudDirty = true
      this.pushHud(true)
      return
    }
    void this.enableCamera()
  }

  toggleMute(): void {
    const muted = !this.audio.isMuted()
    this.audio.setMuted(muted)
    try {
      localStorage.setItem(MUTED_KEY, muted ? '1' : '0')
    } catch {
      // Ignore storage failures.
    }
    if (!muted) void this.audio.unlock()
    this.hudDirty = true
    this.pushHud(true)
  }

  startMode(mode: GameMode): void {
    void this.audio.unlock()
    this.mode = mode
    this.screen = 'playing'
    this.score = 0
    this.lives = 3
    this.timeLeft = 60
    this.lastCountdownTick = 6
    this.elapsed = 0
    this.spawnTimer = 0.45
    this.fruits = []
    this.halves = []
    this.bombs = []
    this.particles = []
    this.splatters = []
    this.flashes = []
    this.floaters = []
    this.missMarks = []
    this.bursts = []
    this.comboCount = 0
    this.comboText = null
    this.comboUntil = 0
    this.lastSliceAt = 0
    this.notice = null
    this.noticeUntil = 0
    this.fruitsSliced = 0
    this.maxCombo = 0
    this.newBest = false
    this.hitStop = 0
    this.shake = 0
    this.flash = 0
    this.overReason = ''
    this.pointerDown = false
    this.activePointerId = null
    this.pointerPath.length = 0
    this.pointer = this.emptyBlade()
    this.resetHandSlots()
    this.goldUntil = 0
    this.freezeUntil = 0
    this.pomeSlowUntil = 0
    this.feverUntil = 0
    this.speedlineUntil = 0
    this.goldShowerAt = 0
    this.pausedAt = 0
    this.needsPausedDraw = false
    this.eggsTriggered = 0
    this.rank = 'B'
    this.rankTitle = '见习'
    this.lastNow = performance.now()
    this.audio.stopFuse()
    this.hudDirty = true
    this.pushHud(true)
  }

  setSensitivity(sensitivity: Sensitivity): void {
    this.sensitivity = sensitivity
    try {
      localStorage.setItem(SENSITIVITY_KEY, sensitivity)
    } catch {
      // Ignore storage failures.
    }
    this.applySensitivity(sensitivity)
    this.pipDirty = true
    this.hudDirty = true
    this.pushHud(true)
  }

  togglePause(): void {
    const now = performance.now()
    if (this.screen === 'playing') {
      this.enterPause(now)
    } else if (this.screen === 'paused') {
      this.resumeFromPause(now)
    } else {
      return
    }
    this.hudDirty = true
    this.pushHud(true)
  }

  backToMenu(): void {
    this.screen = 'menu'
    this.fruits = []
    this.halves = []
    this.bombs = []
    this.particles = []
    this.splatters = []
    this.flashes = []
    this.floaters = []
    this.missMarks = []
    this.bursts = []
    this.comboCount = 0
    this.comboText = null
    this.comboUntil = 0
    this.lastSliceAt = 0
    this.notice = null
    this.noticeUntil = 0
    this.pointerDown = false
    this.activePointerId = null
    this.pointerPath.length = 0
    this.pointer = this.emptyBlade()
    this.resetHandSlots()
    this.audio.stopFuse()
    this.goldUntil = 0
    this.freezeUntil = 0
    this.pomeSlowUntil = 0
    this.feverUntil = 0
    this.speedlineUntil = 0
    this.goldShowerAt = 0
    this.pausedAt = 0
    this.needsPausedDraw = false
    this.hitStop = 0
    this.shake = 0
    this.flash = 0
    this.lastNow = performance.now()
    this.seedAttract()
    this.hudDirty = true
    this.pushHud(true)
  }

  private enterPause(now: number): void {
    this.pausedAt = now
    this.screen = 'paused'
    this.pointerDown = false
    this.activePointerId = null
    this.pointer.active = false
    this.pointerPath.length = 0
    this.audio.stopFuse()
    this.needsPausedDraw = true
  }

  private resumeFromPause(now: number): void {
    if (this.pausedAt > 0) {
      const delta = Math.max(0, now - this.pausedAt)
      if (this.goldUntil > 0) this.goldUntil += delta
      if (this.freezeUntil > 0) this.freezeUntil += delta
      if (this.pomeSlowUntil > 0) this.pomeSlowUntil += delta
      if (this.feverUntil > 0) this.feverUntil += delta
      if (this.speedlineUntil > 0) this.speedlineUntil += delta
      if (this.goldShowerAt > 0) this.goldShowerAt += delta
      if (this.lastSliceAt > 0) this.lastSliceAt += delta
      if (this.comboUntil > 0) this.comboUntil += delta
      if (this.noticeUntil > 0) this.noticeUntil += delta
      this.pausedAt = 0
    }
    this.screen = 'playing'
    this.lastNow = now
    this.pointer.trail.length = 0
    this.resetHandSlots()
    this.needsPausedDraw = false
  }

  private showNotice(message: string, durationMs: number): void {
    this.notice = message
    this.noticeKey += 1
    this.noticeUntil = performance.now() + durationMs
    this.hudDirty = true
  }

  private onTrackerStatus = (): void => {
    if (this.destroyed) return
    const status = this.tracker.status
    if ((status === 'unavailable' || status === 'error') && !this.tracker.hasActiveStream()) {
      const wasPipOpen = this.pip
      this.pip = false
      this.resetHandSlots()
      if (wasPipOpen && this.screen !== 'menu') {
        this.showNotice(this.tracker.message, 3200)
      }
    }
    this.pipDirty = true
    this.hudDirty = true
    this.pushHud(false)
  }

  private emptyBlade(): Blade {
    return { active: false, x: 0, y: 0, px: 0, py: 0, speed: 0, trail: [] }
  }

  private bind(): void {
    window.addEventListener('resize', this.resize)
    window.visualViewport?.addEventListener('resize', this.resize)
    document.addEventListener('visibilitychange', this.onVisibilityChange)
    this.reducedMotionQuery?.addEventListener('change', this.onReducedMotionChange)
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.canvas.addEventListener('pointercancel', this.onPointerUp)
    this.canvas.addEventListener('lostpointercapture', this.onPointerUp)
  }

  private unbind(): void {
    window.removeEventListener('resize', this.resize)
    window.visualViewport?.removeEventListener('resize', this.resize)
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    this.reducedMotionQuery?.removeEventListener('change', this.onReducedMotionChange)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerUp)
    this.canvas.removeEventListener('lostpointercapture', this.onPointerUp)
  }

  private onReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches
  }

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.audio.stopFuse()
      this.tracker.stopSampling()
      if (this.screen === 'playing') {
        this.enterPause(performance.now())
        this.hudDirty = true
        this.pushHud(true)
      }
      return
    }
    this.lastNow = performance.now()
    if (
      this.tracker.hasActiveStream() &&
      (this.tracker.status === 'tracking' || this.tracker.status === 'no-hand')
    ) {
      this.tracker.startSampling()
    }
    if (this.screen === 'paused') {
      this.needsPausedDraw = true
    }
    this.pipDirty = true
  }

  private resize = (): void => {
    const rect = this.canvas.getBoundingClientRect()
    const nextW = Math.max(1, Math.round(rect.width))
    const nextH = Math.max(1, Math.round(rect.height))
    const nextDpr = Math.min(2, window.devicePixelRatio || 1)
    if (nextW === this.width && nextH === this.height && nextDpr === this.dpr && this.wood) {
      this.measurePip()
      return
    }
    this.width = nextW
    this.height = nextH
    this.dpr = nextDpr
    this.canvas.width = Math.round(this.width * this.dpr)
    this.canvas.height = Math.round(this.height * this.dpr)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    this.wood = this.paintWood(this.width, this.height)
    this.rebuildGradients()
    this.measurePip()
    if (this.screen === 'paused') {
      this.needsPausedDraw = true
    }
  }

  private rebuildGradients(): void {
    const cx = this.width / 2
    const cy = this.height / 2
    const inner = Math.min(this.width, this.height) * 0.28
    const outer = Math.max(this.width, this.height) * 0.72

    const fg = this.ctx.createRadialGradient(cx, cy, inner, cx, cy, outer)
    fg.addColorStop(0, 'rgba(140, 210, 255, 0)')
    fg.addColorStop(1, 'rgba(90, 180, 230, 0.38)')
    this.freezeGradient = fg

    const dg = this.ctx.createRadialGradient(cx, cy, inner * 1.15, cx, cy, outer)
    dg.addColorStop(0, 'rgba(196, 36, 28, 0)')
    dg.addColorStop(1, 'rgba(210, 32, 24, 0.52)')
    this.dangerGradient = dg
  }

  private measurePip(): void {
    if (!this.pip) {
      this.pipWidth = 0
      this.pipHeight = 0
      return
    }
    const width = Math.round(this.pipCanvas.clientWidth)
    const height = Math.round(this.pipCanvas.clientHeight)
    if (width <= 0 || height <= 0) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (width !== this.pipWidth || height !== this.pipHeight || dpr !== this.pipDpr) {
      this.pipWidth = width
      this.pipHeight = height
      this.pipDpr = dpr
      this.pipCanvas.width = Math.round(width * dpr)
      this.pipCanvas.height = Math.round(height * dpr)
      this.pipDirty = true
    }
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (this.screen === 'paused' || this.screen === 'over') return
    if (this.activePointerId !== null) return
    event.preventDefault()
    void this.audio.unlock()
    this.activePointerId = event.pointerId
    try {
      this.canvas.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic or cancelled pointers may reject pointer capture.
    }
    const point = this.eventPoint(event)
    const now = performance.now()
    this.lastPointerTime = event.timeStamp || now
    this.pointerDown = true
    this.pointer.active = true
    this.pointer.x = point.x
    this.pointer.y = point.y
    this.pointer.px = point.x
    this.pointer.py = point.y
    this.pointer.speed = 0
    this.pointer.trail = [{ x: point.x, y: point.y, t: now, speed: 0 }]
    this.pointerPath.length = 0
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.pointerDown || event.pointerId !== this.activePointerId) return
    event.preventDefault()
    const events = event.getCoalescedEvents?.()
    const list = events && events.length > 0 ? events : [event]
    const now = performance.now()
    for (const item of list) {
      const point = this.eventPoint(item)
      this.pointerPath.push({ x: point.x, y: point.y, t: item.timeStamp || now })
    }
    this.consumePointerPath(now)
  }

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.pointerDown || event.pointerId !== this.activePointerId) return
    event.preventDefault()
    try {
      if (this.canvas.hasPointerCapture(event.pointerId)) {
        this.canvas.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Ignore capture release errors on detached pointers.
    }
    this.consumePointerPath(performance.now())
    this.pointerDown = false
    this.activePointerId = null
    this.pointer.active = false
    this.pointerPath.length = 0
    this.endComboIfIdle()
  }

  private eventPoint(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  private frame(now: number): void {
    if (this.destroyed) return
    if (this.screen === 'paused') {
      if (this.needsPausedDraw) {
        this.draw(this.pausedAt || now)
        this.needsPausedDraw = false
      }
      if (this.pip) this.drawPip()
      if (this.hudDirty) this.pushHud(false)
      return
    }

    let dt = (now - this.lastNow) / 1000
    this.lastNow = now
    dt = clamp(dt, 0, 0.05)

    if (this.hitStop > 0) {
      this.hitStop -= dt
      dt *= 0.18
    }

    this.updateGesture(now)
    if (this.pointerDown) this.consumePointerPath(now)

    if (this.screen === 'playing') this.updatePlay(dt, now)
    else if (this.screen === 'menu') this.updateAttract(dt)

    this.updateFx(dt, now)
    this.draw(now)
    if (this.pip) this.drawPip()

    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.4)
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 3.2)

    if (this.comboText && now > this.comboUntil) {
      this.comboText = null
      this.hudDirty = true
    }

    if (this.notice && now > this.noticeUntil) {
      this.notice = null
      this.hudDirty = true
    }

    this.pushHud(false, now)
  }

  private updateGesture(now: number): void {
    const status = this.tracker.status
    if (status !== 'tracking' && status !== 'no-hand') {
      for (const slot of this.handSlots) {
        if (slot.blade.active || slot.hasReal) this.clearSlot(slot)
      }
      return
    }

    const version = this.tracker.getHandVersion()
    if (version !== this.lastHandVersion) {
      this.lastHandVersion = version
      this.assignHands(this.tracker.getLastHands(), now)
    }

    for (const slot of this.handSlots) {
      if (slot.lastRealAt > 0 && now - slot.lastRealAt > 260) {
        this.clearSlot(slot)
        continue
      }
      if (slot.seenReal) continue
      const visual = slot.smoother.visualSample(now, this.width, this.height)
      if (!visual || !slot.blade.active) continue
      slot.blade.px = slot.blade.x
      slot.blade.py = slot.blade.y
      slot.blade.x = visual.x
      slot.blade.y = visual.y
      slot.blade.speed = Math.hypot(visual.vx, visual.vy)
      this.pushTrail(slot.blade, now)
    }
    for (const slot of this.handSlots) slot.seenReal = false
  }

  private assignHands(hands: TrackedHand[], now: number): void {
    const tips = hands.map((hand) => ({
      x: clamp(mapComfortX(1 - hand.tipX) * this.width, 0, this.width),
      y: clamp(mapComfortY(hand.tipY) * this.height, 0, this.height),
    }))
    const assigned: Array<{ x: number; y: number } | null> = [null, null]

    const [t0, t1] = tips
    const [s0, s1] = this.handSlots
    if (t0 && t1 && s0.hasReal && s1.hasReal) {
      const d00 = Math.hypot(t0.x - s0.lastRealX, t0.y - s0.lastRealY)
      const d11 = Math.hypot(t1.x - s1.lastRealX, t1.y - s1.lastRealY)
      const d01 = Math.hypot(t1.x - s0.lastRealX, t1.y - s0.lastRealY)
      const d10 = Math.hypot(t0.x - s1.lastRealX, t0.y - s1.lastRealY)
      if (d00 + d11 <= d01 + d10) {
        assigned[0] = t0
        assigned[1] = t1
      } else {
        assigned[0] = t1
        assigned[1] = t0
      }
    } else {
      const used = new Set<number>()
      for (let slotIndex = 0; slotIndex < 2; slotIndex++) {
        const slot = this.handSlots[slotIndex]
        if (!slot?.hasReal) continue
        let best = -1
        let bestDist = Number.POSITIVE_INFINITY
        tips.forEach((tip, tipIndex) => {
          if (used.has(tipIndex)) return
          const dist = Math.hypot(tip.x - slot.lastRealX, tip.y - slot.lastRealY)
          if (dist < bestDist) {
            bestDist = dist
            best = tipIndex
          }
        })
        if (best >= 0 && (bestDist < this.width * 0.55 || tips.length === 1)) {
          assigned[slotIndex] = tips[best] ?? null
          used.add(best)
        }
      }

      tips.forEach((tip, tipIndex) => {
        if (used.has(tipIndex)) return
        const free = assigned[0] ? 1 : 0
        if (assigned[free]) return
        assigned[free] = tip
        used.add(tipIndex)
      })
    }

    for (let slotIndex = 0; slotIndex < 2; slotIndex++) {
      const slot = this.handSlots[slotIndex]
      const tip = assigned[slotIndex]
      if (!slot || !tip) continue
      slot.smoother.observe(tip.x, tip.y, now)
      const real = slot.smoother.sample(now)
      if (!real) continue
      this.applyRealGesture(slot, real.x, real.y, real.vx, real.vy, now)
      slot.seenReal = true
    }
  }

  private applyRealGesture(
    slot: HandSlot,
    x: number,
    y: number,
    vx: number,
    vy: number,
    now: number,
  ): void {
    const gap = slot.lastRealAt > 0 ? now - slot.lastRealAt : Number.POSITIVE_INFINITY
    const fromX = slot.hasReal ? slot.lastRealX : x
    const fromY = slot.hasReal ? slot.lastRealY : y
    const jump = Math.hypot(x - fromX, y - fromY)
    const withinBridge = slot.hasReal && gap <= 260 && jump <= this.width * 0.75

    if (!withinBridge) {
      slot.blade.trail.length = 0
      slot.blade.px = x
      slot.blade.py = y
      slot.blade.x = x
      slot.blade.y = y
      slot.blade.speed = Math.hypot(vx, vy)
      slot.blade.active = true
      this.pushTrail(slot.blade, now)
    } else if (!slot.blade.active || jump > 28) {
      this.bridgeGesture(slot, fromX, fromY, x, y, gap, now)
    } else {
      slot.blade.px = fromX
      slot.blade.py = fromY
      slot.blade.x = x
      slot.blade.y = y
      slot.blade.speed = Math.hypot(vx, vy)
      slot.blade.active = true
      this.pushTrail(slot.blade, now)
      this.sliceAlong(slot.blade, now)
    }

    slot.lastRealAt = now
    slot.lastRealX = x
    slot.lastRealY = y
    slot.hasReal = true
  }

  private clearSlot(slot: HandSlot): void {
    slot.blade.active = false
    slot.blade.trail.length = 0
    slot.smoother.reset()
    slot.hasReal = false
    slot.seenReal = false
    this.endComboIfIdle()
  }

  private bridgeGesture(
    slot: HandSlot,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    gapMs: number,
    now: number,
  ): void {
    const dist = Math.hypot(toX - fromX, toY - fromY)
    const gapSec = Math.max(0.016, gapMs / 1000)
    const speed = dist / gapSec
    const steps = Math.max(2, Math.ceil(dist / 22))
    const cx = (fromX + toX) / 2
    const cy = (fromY + toY) / 2 - Math.min(18, dist * 0.04)
    slot.blade.active = true
    slot.blade.px = fromX
    slot.blade.py = fromY
    slot.blade.x = fromX
    slot.blade.y = fromY
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const u = 1 - t
      const x = u * u * fromX + 2 * u * t * cx + t * t * toX
      const y = u * u * fromY + 2 * u * t * cy + t * t * toY
      slot.blade.px = slot.blade.x
      slot.blade.py = slot.blade.y
      slot.blade.x = x
      slot.blade.y = y
      slot.blade.speed = speed
      this.pushTrail(slot.blade, now)
      this.sliceAlong(slot.blade, now)
    }
  }

  private makeSlot(): HandSlot {
    return {
      smoother: new BladeSmoother(),
      blade: this.emptyBlade(),
      lastRealAt: 0,
      lastRealX: 0,
      lastRealY: 0,
      hasReal: false,
      seenReal: false,
    }
  }

  private resetHandSlots(): void {
    for (const slot of this.handSlots) this.clearSlot(slot)
  }

  private applySensitivity(sensitivity: Sensitivity): void {
    const high = sensitivity === 'high'
    setComfortSensitivity(high)
    for (const slot of this.handSlots) slot.smoother.setBeta(high ? 0.22 : 0.09)
  }

  private consumePointerPath(now: number): void {
    if (this.pointerPath.length === 0) return
    for (const point of this.pointerPath) {
      const rawDt = (point.t - this.lastPointerTime) / 1000
      const dt = Math.max(0.008, Number.isFinite(rawDt) && rawDt > 0 ? rawDt : 0.008)
      this.lastPointerTime = point.t
      this.pointer.px = this.pointer.x
      this.pointer.py = this.pointer.y
      this.pointer.x = point.x
      this.pointer.y = point.y
      const moved = Math.hypot(this.pointer.x - this.pointer.px, this.pointer.y - this.pointer.py)
      const instantSpeed = moved / dt
      this.pointer.speed = this.pointer.speed * 0.35 + instantSpeed * 0.65
      this.pointer.active = true
      this.pushTrail(this.pointer, now)
      this.sliceAlong(this.pointer, now)
    }
    this.pointerPath.length = 0
  }

  private pushTrail(blade: Blade, now: number): void {
    const last = blade.trail[blade.trail.length - 1]
    if (!last || Math.hypot(blade.x - last.x, blade.y - last.y) > 1.5) {
      blade.trail.push({ x: blade.x, y: blade.y, t: now, speed: blade.speed })
    }
    compactInPlace(blade.trail, (point) => now - point.t < 320)
  }

  private updatePlay(dt: number, now: number): void {
    this.elapsed += dt
    if (this.mode === 'frenzy') {
      this.timeLeft = Math.max(0, this.timeLeft - dt)
      const secs = Math.ceil(this.timeLeft)
      if (secs <= 5 && secs >= 1 && secs < this.lastCountdownTick) {
        this.lastCountdownTick = secs
        this.audio.tick(secs <= 3)
      }
      if (this.timeLeft <= 0) {
        this.finish('时间到')
        return
      }
    }

    this.spawnTimer -= dt
    if (this.spawnTimer <= 0) {
      this.spawnWave()
      this.spawnTimer = this.nextSpawnDelay()
    }
    if (now < this.goldUntil && now >= this.goldShowerAt) {
      if (this.fruits.length < MAX_GOLDEN_FRUITS) this.spawnFruit(true)
      if (this.fruits.length < MAX_GOLDEN_FRUITS && Math.random() < 0.45) this.spawnFruit(true)
      this.goldShowerAt = now + 260
    }

    const scale = this.physicsScale(now)
    const step = dt * scale
    const gravity = this.height * 1.28
    for (const fruit of this.fruits) {
      fruit.vy += gravity * step
      fruit.x += fruit.vx * step
      fruit.y += fruit.vy * step
      fruit.rotation += fruit.spin * step
    }
    for (const bomb of this.bombs) {
      bomb.vy += gravity * step
      bomb.x += bomb.vx * step
      bomb.y += bomb.vy * step
      bomb.rotation += bomb.spin * step
      bomb.fuse += step
      if (Math.random() < 0.7) this.spawnFuseSpark(bomb, now)
    }
    for (const half of this.halves) {
      half.vy += gravity * 1.05 * step
      half.x += half.vx * step
      half.y += half.vy * step
      half.rotation += half.spin * step
      half.life -= dt
    }

    const missed: Fruit[] = []
    compactInPlace(this.fruits, (fruit) => {
      if (fruit.y - fruit.r > this.height + 8 && fruit.vy > 0) {
        if (!fruit.bonus && !(fruit.kind === 'pomegranate' && fruit.hits > 0)) missed.push(fruit)
        return false
      }
      return fruit.y < this.height + fruit.r * 3
    })
    compactInPlace(this.bombs, (bomb) => bomb.y < this.height + bomb.r * 3)
    compactInPlace(this.halves, (half) => half.life > 0 && half.y < this.height + 80)

    if (this.bombs.length > 0) this.audio.startFuse()
    else this.audio.stopFuse()

    if (missed.length > 0 && this.mode === 'classic') {
      for (const fruit of missed) {
        this.missMarks.push({
          x: clamp(fruit.x, 34, Math.max(34, this.width - 34)),
          life: 1.1,
          maxLife: 1.1,
        })
      }
      this.lives -= missed.length
      this.audio.miss()
      this.shake = Math.max(this.shake, 0.35)
      this.hudDirty = true
      if (this.lives <= 0) {
        this.lives = 0
        this.finish('生命耗尽')
      }
    }

    const bladeSpeed = Math.max(
      this.pointer.speed,
      this.handSlots[0].blade.speed,
      this.handSlots[1].blade.speed,
    )
    if (bladeSpeed > 700) this.audio.whoosh(bladeSpeed, now)

    if (now - this.lastSliceAt > this.comboWindow(now)) this.endComboIfIdle()
  }

  private updateAttract(dt: number): void {
    const gravity = this.height * 1.1
    for (const fruit of this.attract) {
      fruit.vy += gravity * dt
      fruit.x += fruit.vx * dt
      fruit.y += fruit.vy * dt
      fruit.rotation += fruit.spin * dt
      if (fruit.y - fruit.r > this.height + 20) this.relaunch(fruit, true)
    }
  }

  private updateFx(dt: number, now: number): void {
    for (const particle of this.particles) {
      particle.vy += particle.gravity * dt
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
      particle.life -= dt
    }
    compactInPlace(this.particles, (particle) => particle.life > 0)

    for (const splatter of this.splatters) splatter.life -= dt
    compactInPlace(this.splatters, (splatter) => splatter.life > 0)

    for (const flash of this.flashes) flash.life -= dt
    compactInPlace(this.flashes, (flash) => flash.life > 0)

    for (const floater of this.floaters) {
      floater.y -= 36 * dt
      floater.life -= dt
    }
    compactInPlace(this.floaters, (floater) => floater.life > 0)

    for (const mark of this.missMarks) mark.life -= dt
    compactInPlace(this.missMarks, (mark) => mark.life > 0)

    compactInPlace(this.pointer.trail, (point) => now - point.t < 320)
    for (const slot of this.handSlots) {
      compactInPlace(slot.blade.trail, (point) => now - point.t < 360)
    }

    for (const burst of this.bursts) burst.life -= dt
    compactInPlace(this.bursts, (burst) => burst.life > 0)
  }

  private nextSpawnDelay(): number {
    if (this.mode === 'frenzy') return 0.34 + Math.random() * 0.22
    const ramp = clamp(this.elapsed / 80, 0, 1)
    return 1.35 - ramp * 0.62 + Math.random() * 0.28
  }

  private spawnWave(): void {
    if (this.fruits.length + this.bombs.length > 14) return
    let count = 1
    if (this.mode === 'frenzy') count = 2 + Math.floor(Math.random() * 3)
    else if (this.elapsed > 18) count = Math.random() < 0.55 ? 2 : 1
    if (this.mode === 'classic' && this.elapsed > 40 && Math.random() < 0.35) count += 1

    for (let i = 0; i < count; i++) this.spawnFruit(false)

    if (this.mode === 'classic' && this.elapsed > 7) {
      const chance = clamp(0.08 + this.elapsed / 220, 0.08, 0.24)
      if (Math.random() < chance) this.spawnBomb()
    }
  }

  private spawnFruit(bonus = false): void {
    const kind = this.pickFruitKind()
    const fruit = this.makeFruit(kind, false, bonus || isSpecialKind(kind))
    this.fruits.push(fruit)
  }

  private pickFruitKind(): FruitKind {
    const roll = Math.random()
    if (roll < 0.05) return 'goldenApple'
    if (roll < 0.1) return 'freezeBanana'
    if (roll < 0.14) return 'pomegranate'
    return FRUIT_KINDS[Math.floor(Math.random() * FRUIT_KINDS.length)] ?? 'watermelon'
  }

  private spawnBomb(): void {
    const r = this.baseRadius() * 0.78
    const launched = this.launchBody(r)
    this.bombs.push({
      id: this.nextId++,
      ...launched,
      r,
      rotation: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 4,
      fuse: 0,
    })
  }

  private makeFruit(kind: FruitKind, attract: boolean, bonus = false): Fruit {
    const r = this.baseRadius() * FRUIT_SCALE[kind]
    const launched = this.launchBody(r, attract)
    return {
      id: this.nextId++,
      kind,
      ...launched,
      r,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 6,
      sliced: false,
      bonus,
      hits: 0,
      lastHitAt: 0,
    }
  }

  private launchBody(r: number, gentle = false): { x: number; y: number; vx: number; vy: number } {
    const margin = Math.max(r * 1.25, this.width * 0.14)
    const span = Math.max(1, this.width - margin * 2)
    const x = Math.min(this.width - r, Math.max(r, margin + Math.random() * span))
    const y = this.height + r
    const peak = this.height * (gentle ? 0.28 + Math.random() * 0.2 : 0.16 + Math.random() * 0.22)
    const rise = Math.max(40, y - peak)
    const gravity = this.height * 1.28
    const vy = -Math.sqrt(2 * gravity * rise) * (gentle ? 0.82 : 1)
    const towardCenter = (this.width * 0.5 - x) * (0.18 + Math.random() * 0.22)
    const rawVx = towardCenter + (Math.random() - 0.5) * this.width * 0.18
    const airTime = Math.max(0.85, (-2 * vy) / gravity)
    const pad = Math.min(this.width * 0.28, r * 1.2 + 10)
    const minVx = (pad - x) / airTime
    const maxVx = (this.width - pad - x) / airTime
    const vx = clamp(rawVx, Math.min(minVx, maxVx), Math.max(minVx, maxVx))
    return { x, y, vx, vy }
  }

  private relaunch(fruit: Fruit, attract: boolean): void {
    const launched = this.launchBody(fruit.r, attract)
    fruit.x = launched.x
    fruit.y = launched.y
    fruit.vx = launched.vx
    fruit.vy = launched.vy
    fruit.spin = (Math.random() - 0.5) * 5
  }

  private seedAttract(): void {
    this.attract = ALL_FRUIT_KINDS.map((kind) => {
      const fruit = this.makeFruit(kind, true, true)
      fruit.y = this.height * (0.35 + Math.random() * 0.4)
      return fruit
    })
  }

  private baseRadius(): number {
    return clamp(Math.min(this.width, this.height) * 0.074, 30, 62)
  }

  private sliceAlong(blade: Blade, now: number): void {
    if (this.screen !== 'playing' || !blade.active) return
    const moved = Math.hypot(blade.x - blade.px, blade.y - blade.py)
    if (moved < 0.8) return
    const gestureBlade = this.handSlots.some((slot) => slot.blade === blade)
    if (gestureBlade && blade.speed < 70 && moved < 3) return

    for (const bomb of this.bombs) {
      if (segmentHitsCircle(blade.px, blade.py, blade.x, blade.y, bomb.x, bomb.y, bomb.r * BOMB_HIT_MARGIN)) {
        this.explodeBomb(bomb)
        return
      }
    }

    const fruitCount = this.fruits.length
    let anySliced = false
    for (let i = 0; i < fruitCount; i++) {
      const fruit = this.fruits[i]
      if (!fruit || fruit.sliced) continue
      if (!segmentHitsCircle(blade.px, blade.py, blade.x, blade.y, fruit.x, fruit.y, fruit.r * FRUIT_HIT_MARGIN)) {
        continue
      }
      if (fruit.kind === 'pomegranate') this.hitPomegranate(fruit, blade, now)
      else this.sliceFruit(fruit, blade, now)
      if (fruit.sliced) anySliced = true
    }
    if (anySliced) {
      compactInPlace(this.fruits, (fruit) => !fruit.sliced)
    }
  }

  private sliceFruit(fruit: Fruit, blade: Blade, now: number): void {
    fruit.sliced = true
    const angle = Math.atan2(blade.y - blade.py, blade.x - blade.px)
    const nx = Math.cos(angle + Math.PI / 2)
    const ny = Math.sin(angle + Math.PI / 2)
    const kick = 180 + Math.min(220, blade.speed * 0.12)
    this.halves.push(
      this.makeHalf(fruit, angle, 1, nx * kick, ny * kick - 40),
      this.makeHalf(fruit, angle, -1, -nx * kick, -ny * kick - 40),
    )
    this.spawnJuice(fruit, angle)
    this.addSplatter(fruit.x, fruit.y, FRUIT_JUICE[fruit.kind])
    this.flashes.push({
      x1: fruit.x - Math.cos(angle) * fruit.r * 1.3,
      y1: fruit.y - Math.sin(angle) * fruit.r * 1.3,
      x2: fruit.x + Math.cos(angle) * fruit.r * 1.3,
      y2: fruit.y + Math.sin(angle) * fruit.r * 1.3,
      life: 0.12,
    })
    const gained = this.scoreMul(now)
    this.score += gained
    this.fruitsSliced += 1
    this.floaters.push({
      x: fruit.x,
      y: fruit.y - fruit.r,
      text: `+${gained}`,
      life: 0.6,
      color: now < this.goldUntil ? '#ffe08a' : '#fff4d2',
    })
    this.registerCombo(now, fruit.x, fruit.y)
    this.audio.slice(this.comboCount)
    this.shake = Math.max(this.shake, 0.12)
    if (fruit.kind === 'goldenApple') this.triggerGold(now, fruit.x, fruit.y)
    if (fruit.kind === 'freezeBanana') this.triggerFreeze(now, fruit.x, fruit.y)
    this.hudDirty = true
  }

  private hitPomegranate(fruit: Fruit, blade: Blade, now: number): void {
    if (now - fruit.lastHitAt < POME_HIT_GAP_MS) return
    fruit.lastHitAt = now
    fruit.hits += 1
    const angle = Math.atan2(blade.y - blade.py, blade.x - blade.px)
    this.audio.pomegranateHit(fruit.hits)
    this.spawnJuice(fruit, angle)
    this.floaters.push({
      x: fruit.x,
      y: fruit.y - fruit.r,
      text: `${fruit.hits}/${POME_HITS}`,
      life: 0.45,
      color: '#ffd0d8',
    })
    // Keep any ongoing combo alive without inflating combo count or clobbering the banner.
    if (this.comboCount > 0) this.lastSliceAt = now
    if (fruit.hits === 1) {
      this.pomeSlowUntil = now + 900
      this.eggsTriggered += 1
      this.announce('秘传石榴 · 连斩中', now, 1200)
    }
    if (fruit.hits >= POME_HITS) {
      fruit.sliced = true
      this.fruitsSliced += 1
      const bonus = 15 * this.scoreMul(now)
      this.score += bonus
      this.registerCombo(now, fruit.x, fruit.y, false)
      this.announce(`秘传石榴 · 虹彩爆汁 +${bonus}`, now, 1300)
      this.floaters.push({
        x: fruit.x,
        y: fruit.y - fruit.r * 1.4,
        text: `虹彩爆汁 +${bonus}`,
        life: 0.9,
        color: '#ffe7a8',
      })
      this.bursts.push({ x: fruit.x, y: fruit.y, life: 0.55, maxLife: 0.55, kind: 'nova' })
      this.spawnRainbowNova(fruit)
      this.addSplatter(fruit.x, fruit.y, '#ff6b9a')
      this.hitStop = Math.max(this.hitStop, 0.06)
      this.shake = Math.max(this.shake, 0.55)
      this.flash = Math.max(this.flash, 0.28)
    }
    this.hudDirty = true
  }

  private triggerGold(now: number, x: number, y: number): void {
    this.goldUntil = now + 6000
    this.goldShowerAt = now
    this.eggsTriggered += 1
    this.audio.golden()
    this.announce('黄金狂热 · 双倍得分 6 秒', now, 1400)
    this.floaters.push({ x, y: y - 36, text: '黄金狂热', life: 0.9, color: '#ffe08a' })
    for (let i = 0; i < 3; i++) {
      if (this.fruits.length < MAX_GOLDEN_FRUITS) this.spawnFruit(true)
    }
  }

  private triggerFreeze(now: number, x: number, y: number): void {
    this.freezeUntil = now + 4000
    this.eggsTriggered += 1
    this.audio.freeze()
    this.announce('寒冰慢放 · 4 秒', now, 1400)
    this.floaters.push({ x, y: y - 36, text: '寒冰慢放', life: 0.9, color: '#b8f0ff' })
  }

  private announce(text: string, now: number, hold: number): void {
    this.comboText = text
    this.comboKey += 1
    this.comboUntil = now + hold
    this.hudDirty = true
  }

  private scoreMul(now: number): number {
    return now < this.goldUntil ? 2 : 1
  }

  private physicsScale(now: number): number {
    let scale = 1
    if (now < this.freezeUntil) scale = Math.min(scale, 0.45)
    if (now < this.pomeSlowUntil) scale = Math.min(scale, 0.5)
    return scale
  }

  private comboWindow(now: number): number {
    return now < this.freezeUntil ? 520 : 240
  }

  private makeHalf(fruit: Fruit, cutAngle: number, side: 1 | -1, vx: number, vy: number): Half {
    return {
      kind: fruit.kind,
      x: fruit.x,
      y: fruit.y,
      vx: fruit.vx + vx,
      vy: fruit.vy + vy,
      r: fruit.r,
      rotation: fruit.rotation,
      spin: fruit.spin + side * 6,
      cutAngle,
      side,
      life: 1.6,
    }
  }

  private registerCombo(now: number, x: number, y: number, showCallout = true): void {
    if (now - this.lastSliceAt <= this.comboWindow(now)) this.comboCount += 1
    else this.comboCount = 1
    this.maxCombo = Math.max(this.maxCombo, this.comboCount)
    this.lastSliceAt = now
    this.hudDirty = true
    if (this.comboCount < 3) return

    const mul = this.scoreMul(now)
    let bonus = 3
    let text = '3 连切! +3'
    if (this.comboCount === 4) {
      bonus = 5
      text = '4 连斩! 无双 +5'
      this.bursts.push({ x, y, life: 0.38, maxLife: 0.38, kind: 'ring' })
      this.shake = Math.max(this.shake, 0.42)
    } else if (this.comboCount >= 5) {
      bonus = 8
      text = '神之连切!! +8'
      this.bursts.push({ x, y, life: 0.42, maxLife: 0.42, kind: 'star' })
      this.hitStop = Math.max(this.hitStop, 0.04)
      this.feverUntil = now + 780
      this.speedlineUntil = now + 280
      this.shake = Math.max(this.shake, 0.5)
    } else {
      this.bursts.push({ x, y, life: 0.34, maxLife: 0.34, kind: 'star' })
    }
    bonus *= mul
    text = text.replace(/\+\d+/, `+${bonus}`)
    this.score += bonus
    if (showCallout) {
      this.comboText = text
      this.comboKey += 1
      this.comboUntil = now + 1300
    }
    this.audio.combo(this.comboCount)
    this.floaters.push({
      x,
      y: y - 24,
      text: `+${bonus}`,
      life: 0.7,
      color: '#ffe08a',
    })
  }

  private endComboIfIdle(): void {
    const now = performance.now()
    if (this.comboCount > 0 && now - this.lastSliceAt > this.comboWindow(now)) {
      this.comboCount = 0
      this.hudDirty = true
    }
  }

  private explodeBomb(bomb: Bomb): void {
    compactInPlace(this.bombs, (item) => item.id !== bomb.id)
    this.audio.explode()
    this.hitStop = Math.max(this.hitStop, 0.06)
    this.flash = 1
    this.shake = 1
    for (let i = 0; i < 46; i++) {
      const angle = Math.random() * Math.PI * 2
      const speed = 80 + Math.random() * 420
      this.pushParticle({
        x: bomb.x,
        y: bomb.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.45 + Math.random() * 0.4,
        maxLife: 0.8,
        size: 3 + Math.random() * 7,
        color: i % 3 === 0 ? '#fff4c8' : i % 3 === 1 ? '#ff9a2a' : '#ff4d2a',
        gravity: 180,
        kind: i % 4 === 0 ? 'smoke' : 'ember',
      })
    }
    this.finish('切到炸弹了')
  }

  private finish(reason: string): void {
    if (this.screen !== 'playing') return
    this.screen = 'over'
    this.overReason = reason
    this.pointerDown = false
    this.activePointerId = null
    this.pointer.active = false
    this.pointerPath.length = 0
    this.audio.stopFuse()
    this.newBest = false
    if (this.mode === 'classic' && this.score > this.bestClassic) {
      this.bestClassic = this.score
      this.newBest = this.score > 0
      writeBest(BEST_CLASSIC, this.score)
    }
    if (this.mode === 'frenzy' && this.score > this.bestFrenzy) {
      this.bestFrenzy = this.score
      this.newBest = this.score > 0
      writeBest(BEST_FRENZY, this.score)
    }
    if (this.newBest) {
      this.audio.newRecord()
    }
    const ranked = rankFor(this.mode, this.score)
    this.rank = ranked.rank
    this.rankTitle = ranked.title
    this.hudDirty = true
    this.pushHud(true)
  }

  private spawnJuice(fruit: Fruit, angle: number): void {
    const color = FRUIT_JUICE[fruit.kind]
    for (let i = 0; i < 22; i++) {
      const spread = angle + Math.PI / 2 + (Math.random() - 0.5) * 1.6
      const dir = i % 2 === 0 ? 1 : -1
      const speed = 120 + Math.random() * 340
      this.pushParticle({
        x: fruit.x,
        y: fruit.y,
        vx: Math.cos(spread) * speed * dir + fruit.vx * 0.2,
        vy: Math.sin(spread) * speed * dir - 60,
        life: 0.4 + Math.random() * 0.4,
        maxLife: 0.8,
        size: 3.2 + Math.random() * 6,
        color,
        gravity: this.height * 1.1,
        kind: 'juice',
      })
    }
  }

  private spawnFuseSpark(bomb: Bomb, now: number): void {
    const sway = Math.sin(now / 90 + bomb.fuse * 8) * bomb.r * 0.18
    const lx = sway * 0.4
    const ly = -bomb.r * 1.62
    const cos = Math.cos(bomb.rotation)
    const sin = Math.sin(bomb.rotation)
    const fx = bomb.x + lx * cos - ly * sin
    const fy = bomb.y + lx * sin + ly * cos
    this.pushParticle({
      x: fx,
      y: fy,
      vx: (Math.random() - 0.5) * 40,
      vy: -20 - Math.random() * 40,
      life: 0.18 + Math.random() * 0.12,
      maxLife: 0.3,
      size: 1.4 + Math.random() * 1.8,
      color: Math.random() < 0.5 ? '#ffe08a' : '#ff9a2a',
      gravity: 40,
      kind: 'spark',
    })
  }

  private spawnRainbowNova(fruit: Fruit): void {
    const colors = ['#ff5d73', '#ffd36a', '#7dffb0', '#7ad7ff', '#d7a6ff', '#fff4d2']
    for (let i = 0; i < 48; i++) {
      const angle = (i / 48) * Math.PI * 2
      const speed = 160 + Math.random() * 380
      this.pushParticle({
        x: fruit.x,
        y: fruit.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.45 + Math.random() * 0.4,
        maxLife: 0.85,
        size: 3.4 + Math.random() * 6,
        color: colors[i % colors.length] ?? '#fff4d2',
        gravity: this.height * 0.7,
        kind: 'juice',
      })
    }
  }

  private pushParticle(particle: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
    this.particles.push(particle)
  }

  private addSplatter(x: number, y: number, color: string): void {
    const blobs = Array.from({ length: 5 }, () => ({
      dx: (Math.random() - 0.5) * 36,
      dy: (Math.random() - 0.5) * 28,
      r: 12 + Math.random() * 22,
    }))
    this.splatters.push({
      x,
      y,
      r: 26 + Math.random() * 20,
      color,
      life: 4.5,
      maxLife: 4.5,
      blobs,
    })
    if (this.splatters.length > 28) this.splatters.shift()
  }

  private draw(now: number): void {
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    const shakeStrength = this.reducedMotion ? 0 : this.shake
    const shakeX = shakeStrength > 0 ? (Math.random() - 0.5) * 16 * shakeStrength : 0
    const shakeY = shakeStrength > 0 ? (Math.random() - 0.5) * 12 * shakeStrength : 0
    ctx.save()
    ctx.translate(shakeX, shakeY)

    if (this.wood) ctx.drawImage(this.wood, 0, 0, this.width, this.height)
    else {
      ctx.fillStyle = '#1a100c'
      ctx.fillRect(0, 0, this.width, this.height)
    }

    this.drawSplatters(ctx)

    const fruits = this.screen === 'menu' ? this.attract : this.fruits
    for (const fruit of fruits) {
      drawWholeFruit(ctx, fruit.kind, fruit.x, fruit.y, fruit.r, fruit.rotation)
      this.drawSpecialAura(ctx, fruit, now)
    }
    for (const half of this.halves) {
      ctx.globalAlpha = clamp(half.life / 0.4, 0, 1)
      drawFruitHalf(ctx, half.kind, half.x, half.y, half.r, half.rotation, half.cutAngle, half.side)
      ctx.globalAlpha = 1
    }
    for (const bomb of this.bombs) this.drawBomb(ctx, bomb, now)

    this.drawParticles(ctx)
    this.drawBursts(ctx)
    this.drawBlade(ctx, this.pointer.trail, this.pointerStyle(now))
    this.drawBlade(ctx, this.handSlots[0].blade.trail, this.slotStyle(0, now))
    this.drawBlade(ctx, this.handSlots[1].blade.trail, this.slotStyle(1, now))
    this.drawReticles(ctx)
    this.drawFlashes(ctx)
    this.drawFloaters(ctx)
    this.drawMissMarks(ctx)
    this.drawSpeedlines(ctx, now)
    this.drawFreezeVignette(ctx, now)
    this.drawDangerVignette(ctx, now)

    if (this.flash > 0) {
      const flashAlpha = this.flash * (this.reducedMotion ? 0.22 : 0.72)
      ctx.fillStyle = `rgba(255, 236, 210, ${flashAlpha})`
      ctx.fillRect(-20, -20, this.width + 40, this.height + 40)
    }
    ctx.restore()
  }

  private pointerStyle(now: number): BladeStyle {
    if (now < this.feverUntil) return 'fever'
    if (now < this.goldUntil) return 'gold'
    return 'silver'
  }

  private slotStyle(index: number, now: number): BladeStyle {
    if (now < this.feverUntil) return 'fever'
    if (now < this.goldUntil) return 'gold'
    return index === 1 ? 'crimson' : 'cyan'
  }

  private drawReticles(ctx: CanvasRenderingContext2D): void {
    if (this.tracker.status !== 'tracking') return
    for (let index = 0; index < 2; index++) {
      const slot = this.handSlots[index]
      if (!slot || !slot.hasReal || !slot.blade.active) continue
      const color = index === 1 ? '#ffb060' : '#7af0ff'
      const glow = index === 1 ? 'rgba(255, 160, 72, 0.24)' : 'rgba(110, 235, 255, 0.24)'
      ctx.save()
      ctx.translate(slot.blade.x, slot.blade.y)
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(0, 0, 14, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = color
      ctx.globalAlpha = 0.78
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.arc(0, 0, 10, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.globalAlpha = 0.92
      ctx.beginPath()
      ctx.arc(0, 0, 2.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }

  private drawMissMarks(ctx: CanvasRenderingContext2D): void {
    if (this.missMarks.length === 0) return
    const y = this.height - 44
    ctx.save()
    ctx.lineCap = 'round'
    for (const mark of this.missMarks) {
      const progress = 1 - mark.life / mark.maxLife
      const alpha = clamp(mark.life / (mark.maxLife * 0.65), 0, 1)
      const scale = progress < 0.14 ? 0.7 + (progress / 0.14) * 0.4 : 1.1 - progress * 0.15
      const size = 13 * scale
      ctx.save()
      ctx.translate(mark.x, y)
      ctx.globalAlpha = alpha
      ctx.strokeStyle = 'rgba(255, 72, 58, 0.36)'
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.moveTo(-size, -size)
      ctx.lineTo(size, size)
      ctx.moveTo(size, -size)
      ctx.lineTo(-size, size)
      ctx.stroke()

      ctx.strokeStyle = '#ff6b5c'
      ctx.lineWidth = 3.6
      ctx.beginPath()
      ctx.moveTo(-size, -size)
      ctx.lineTo(size, size)
      ctx.moveTo(size, -size)
      ctx.lineTo(-size, size)
      ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
  }

  private drawDangerVignette(ctx: CanvasRenderingContext2D, now: number): void {
    if (this.screen !== 'playing' || this.mode !== 'classic' || this.lives !== 1) return
    if (!this.dangerGradient) return
    const pulse = this.reducedMotion ? 0.32 : 0.28 + 0.24 * (0.5 + 0.5 * Math.sin(now / 260))
    ctx.save()
    ctx.globalAlpha = pulse
    ctx.fillStyle = this.dangerGradient
    ctx.fillRect(0, 0, this.width, this.height)
    ctx.restore()
  }

  private drawSpecialAura(ctx: CanvasRenderingContext2D, fruit: Fruit, now: number): void {
    if (fruit.kind === 'goldenApple') {
      ctx.save()
      ctx.translate(fruit.x, fruit.y)
      for (let i = 0; i < 5; i++) {
        const a = now / 280 + (i / 5) * Math.PI * 2
        const d = fruit.r * 1.28
        this.drawStar(ctx, Math.cos(a) * d, Math.sin(a) * d, fruit.r * 0.16, '#ffe7a0')
      }
      ctx.restore()
    } else if (fruit.kind === 'freezeBanana') {
      ctx.save()
      ctx.strokeStyle = 'rgba(180, 236, 255, 0.55)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(fruit.x, fruit.y, fruit.r * 1.18, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    } else if (fruit.kind === 'pomegranate') {
      ctx.save()
      ctx.strokeStyle = fruit.hits > 0 ? 'rgba(255, 214, 120, 0.85)' : 'rgba(255, 120, 140, 0.45)'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.arc(fruit.x, fruit.y, fruit.r * (1.12 + fruit.hits * 0.04), 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }

  private drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = color
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2
      const rad = i % 2 === 0 ? r : r * 0.38
      const px = Math.cos(a) * rad
      const py = Math.sin(a) * rad
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  private drawBursts(ctx: CanvasRenderingContext2D): void {
    for (const burst of this.bursts) {
      const t = 1 - burst.life / burst.maxLife
      const alpha = clamp(burst.life / burst.maxLife, 0, 1)
      ctx.save()
      ctx.translate(burst.x, burst.y)
      ctx.globalAlpha = alpha
      if (burst.kind === 'star') {
        this.drawStar(ctx, 0, 0, 18 + t * 42, '#ffe08a')
        this.drawStar(ctx, 0, 0, 10 + t * 24, '#fff8e0')
      } else if (burst.kind === 'ring') {
        ctx.strokeStyle = `rgba(255, 120, 48, ${0.9 - t * 0.4})`
        ctx.lineWidth = 8 - t * 5
        ctx.beginPath()
        ctx.arc(0, 0, 16 + t * 70, 0, Math.PI * 2)
        ctx.stroke()
        ctx.strokeStyle = 'rgba(255, 220, 120, 0.7)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(0, 0, 10 + t * 48, 0, Math.PI * 2)
        ctx.stroke()
      } else {
        const colors = ['#ff5d73', '#ffd36a', '#7dffb0', '#7ad7ff', '#d7a6ff']
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + t
          ctx.strokeStyle = colors[i % colors.length] ?? '#fff'
          ctx.lineWidth = 3
          ctx.beginPath()
          ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8)
          ctx.lineTo(Math.cos(a) * (30 + t * 90), Math.sin(a) * (30 + t * 90))
          ctx.stroke()
        }
      }
      ctx.restore()
    }
  }

  private drawSpeedlines(ctx: CanvasRenderingContext2D, now: number): void {
    if (now >= this.speedlineUntil) return
    const fade = clamp((this.speedlineUntil - now) / 280, 0, 1)
    ctx.save()
    ctx.translate(this.width / 2, this.height / 2)
    ctx.strokeStyle = `rgba(255, 244, 220, ${(this.reducedMotion ? 0.12 : 0.28) * fade})`
    ctx.lineWidth = 2
    const reach = Math.hypot(this.width, this.height) * 0.55
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * reach * 0.18, Math.sin(a) * reach * 0.18)
      ctx.lineTo(Math.cos(a) * reach, Math.sin(a) * reach)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawFreezeVignette(ctx: CanvasRenderingContext2D, now: number): void {
    if (now >= this.freezeUntil || !this.freezeGradient) return
    const fade = clamp((this.freezeUntil - now) / 400, 0.35, 1)
    ctx.save()
    ctx.globalAlpha = fade
    ctx.fillStyle = this.freezeGradient
    ctx.fillRect(0, 0, this.width, this.height)
    ctx.restore()
  }

  private drawSplatters(ctx: CanvasRenderingContext2D): void {
    for (const splatter of this.splatters) {
      const alpha = clamp(splatter.life / splatter.maxLife, 0, 1) * 0.62
      ctx.globalAlpha = alpha
      ctx.fillStyle = splatter.color
      ctx.beginPath()
      ctx.ellipse(splatter.x, splatter.y, splatter.r, splatter.r * 0.72, 0.3, 0, Math.PI * 2)
      ctx.fill()
      for (const blob of splatter.blobs) {
        ctx.beginPath()
        ctx.arc(splatter.x + blob.dx, splatter.y + blob.dy, blob.r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const particle of this.particles) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1)
      ctx.globalAlpha = alpha
      ctx.fillStyle = particle.color
      ctx.beginPath()
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  private drawBlade(ctx: CanvasRenderingContext2D, trail: TrailPoint[], style: BladeStyle): void {
    if (trail.length < 2) return
    const samples = this.sampleTrail(trail)
    const count = samples.length
    if (count < 2) return

    const rx = this.ribbonX
    const ry = this.ribbonY
    const rnx = this.ribbonNx
    const rny = this.ribbonNy
    const rhalf = this.ribbonHalf
    const denom = count - 1

    for (let i = 0; i < count; i++) {
      const point = samples[i]
      const prev = samples[i > 0 ? i - 1 : 0]
      const next = samples[i < denom ? i + 1 : denom]
      if (!point || !prev || !next) continue
      const dx = next.x - prev.x
      const dy = next.y - prev.y
      const len = Math.hypot(dx, dy) || 1
      const age = i / denom
      const speedBoost = clamp(point.speed / 1800, 0.4, 1.35)
      const tipTaper = age > 0.78 ? 1 - ((age - 0.78) / 0.22) * 0.72 : 1
      rx[i] = point.x
      ry[i] = point.y
      rnx[i] = -dy / len
      rny[i] = dx / len
      rhalf[i] = (1.2 + age * 7.5) * speedBoost * tipTaper
    }

    const fillRibbon = (widthScale: number, color: string) => {
      ctx.beginPath()
      for (let i = 0; i < count; i++) {
        const half = (rhalf[i] ?? 0) * widthScale
        const px = (rx[i] ?? 0) + (rnx[i] ?? 0) * half
        const py = (ry[i] ?? 0) + (rny[i] ?? 0) * half
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      for (let i = denom; i >= 0; i--) {
        const half = (rhalf[i] ?? 0) * widthScale
        const px = (rx[i] ?? 0) - (rnx[i] ?? 0) * half
        const py = (ry[i] ?? 0) - (rny[i] ?? 0) * half
        ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }

    const palette =
      style === 'fever'
        ? ['rgba(255, 120, 180, 0.34)', 'rgba(120, 230, 255, 0.46)', 'rgba(255, 250, 230, 0.95)']
        : style === 'gold'
          ? ['rgba(255, 196, 72, 0.42)', 'rgba(255, 224, 128, 0.56)', 'rgba(255, 255, 240, 0.96)']
          : style === 'crimson'
            ? ['rgba(255, 92, 72, 0.34)', 'rgba(255, 176, 72, 0.46)', 'rgba(255, 244, 220, 0.94)']
            : style === 'silver'
              ? ['rgba(170, 215, 255, 0.3)', 'rgba(220, 240, 255, 0.5)', 'rgba(255, 255, 255, 0.96)']
              : ['rgba(70, 210, 255, 0.32)', 'rgba(90, 230, 255, 0.46)', 'rgba(255, 255, 255, 0.94)']

    ctx.save()
    fillRibbon(2.3, palette[0] ?? 'rgba(170, 215, 255, 0.3)')
    fillRibbon(1.45, palette[1] ?? 'rgba(220, 240, 255, 0.5)')
    fillRibbon(0.55, palette[2] ?? 'rgba(255, 255, 255, 0.96)')
    if (style === 'fever') {
      const tip = samples[denom]
      if (tip) this.drawStar(ctx, tip.x, tip.y, 7, '#ffd6ea')
    }
    ctx.restore()
  }

  private sampleTrail(trail: TrailPoint[]): TrailPoint[] {
    if (trail.length < 3) return trail
    const out: TrailPoint[] = []
    for (let i = 0; i < trail.length - 1; i++) {
      const p0 = trail[Math.max(0, i - 1)]
      const p1 = trail[i]
      const p2 = trail[i + 1]
      const p3 = trail[Math.min(trail.length - 1, i + 2)]
      if (!p0 || !p1 || !p2 || !p3) continue
      const steps = 3
      for (let s = 0; s < steps; s++) {
        const t = s / steps
        out.push({
          x: this.catmull(p0.x, p1.x, p2.x, p3.x, t),
          y: this.catmull(p0.y, p1.y, p2.y, p3.y, t),
          t: p1.t,
          speed: p1.speed + (p2.speed - p1.speed) * t,
        })
      }
    }
    const last = trail[trail.length - 1]
    if (last) out.push(last)
    return out
  }

  private catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const t2 = t * t
    const t3 = t2 * t
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    )
  }

  private drawFlashes(ctx: CanvasRenderingContext2D): void {
    for (const flash of this.flashes) {
      ctx.save()
      ctx.globalAlpha = clamp(flash.life / 0.12, 0, 1)
      ctx.strokeStyle = 'rgba(154, 246, 255, 0.45)'
      ctx.lineWidth = 8
      ctx.beginPath()
      ctx.moveTo(flash.x1, flash.y1)
      ctx.lineTo(flash.x2, flash.y2)
      ctx.stroke()
      ctx.strokeStyle = '#fffef6'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(flash.x1, flash.y1)
      ctx.lineTo(flash.x2, flash.y2)
      ctx.stroke()
      ctx.restore()
    }
  }

  private drawFloaters(ctx: CanvasRenderingContext2D): void {
    ctx.save()
    ctx.font = '700 18px "Noto Sans SC", "PingFang SC", sans-serif'
    ctx.textAlign = 'center'
    for (const floater of this.floaters) {
      ctx.globalAlpha = clamp(floater.life / 0.6, 0, 1)
      ctx.fillStyle = floater.color
      ctx.fillText(floater.text, floater.x, floater.y)
    }
    ctx.restore()
  }

  private drawBomb(ctx: CanvasRenderingContext2D, bomb: Bomb, now: number): void {
    ctx.save()
    ctx.translate(bomb.x, bomb.y)
    ctx.rotate(bomb.rotation)
    const r = bomb.r
    if (this.bombSprite) {
      const size = r * 2.4
      ctx.drawImage(this.bombSprite, -size / 2, -size / 2, size, size)
    } else {
      ctx.fillStyle = '#1a1d24'
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = '#c4a06a'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(0, -r * 1.02)
    const sway = Math.sin(now / 90 + bomb.fuse * 8) * r * 0.18
    ctx.quadraticCurveTo(sway, -r * 1.35, sway * 0.4, -r * 1.62)
    ctx.stroke()
    const spark = 0.55 + Math.sin(now / 40) * 0.45
    ctx.fillStyle = `rgba(255, 210, 90, ${spark})`
    ctx.beginPath()
    ctx.arc(sway * 0.4, -r * 1.62, r * 0.12, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  private drawPip(): void {
    const ctx = this.pipCtx
    if (!ctx) return
    if (this.pipWidth === 0 || this.pipHeight === 0) {
      this.measurePip()
    }
    const width = this.pipWidth
    const height = this.pipHeight
    if (width <= 0 || height <= 0) return

    const video = this.tracker.getVideo()
    const videoReady = Boolean(video && video.readyState >= 2)
    const videoTime = videoReady && video ? video.currentTime : -1
    const handVersion = this.tracker.getHandVersion()

    if (!this.pipDirty && videoTime === this.lastPipVideoTime && handVersion === this.lastPipHandVersion) {
      return
    }
    this.pipDirty = false
    this.lastPipVideoTime = videoTime
    this.lastPipHandVersion = handVersion

    ctx.setTransform(this.pipDpr, 0, 0, this.pipDpr, 0, 0)
    ctx.fillStyle = '#120c09'
    ctx.fillRect(0, 0, width, height)

    if (videoReady && video) {
      ctx.save()
      ctx.translate(width, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(video, 0, 0, width, height)
      ctx.restore()
    }

    this.drawComfortZone(ctx, width, height)

    const hands = this.tracker.getLastHands()
    hands.forEach((hand, index) => this.drawSkeleton(ctx, hand, width, height, index))
  }

  private drawComfortZone(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const zone = getComfortZone()
    const x = zone.x0 * width
    const y = zone.y0 * height
    const w = (zone.x1 - zone.x0) * width
    const h = (zone.y1 - zone.y0) * height
    ctx.save()
    ctx.strokeStyle = 'rgba(255, 224, 138, 0.86)'
    ctx.lineWidth = 1.4
    ctx.setLineDash([5, 4])
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
    ctx.restore()
  }

  private drawSkeleton(
    ctx: CanvasRenderingContext2D,
    hand: TrackedHand,
    width: number,
    height: number,
    index: number,
  ): void {
    const point = (landmarkIndex: number) => {
      const lm = hand.landmarks[landmarkIndex]
      if (!lm) return null
      return { x: (1 - lm.x) * width, y: lm.y * height }
    }
    ctx.lineWidth = 2
    ctx.strokeStyle = index === 1 ? 'rgba(255, 176, 96, 0.92)' : 'rgba(122, 240, 255, 0.9)'
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = point(a)
      const pb = point(b)
      if (!pa || !pb) continue
      ctx.beginPath()
      ctx.moveTo(pa.x, pa.y)
      ctx.lineTo(pb.x, pb.y)
      ctx.stroke()
    }
    for (let i = 0; i < hand.landmarks.length; i++) {
      const p = point(i)
      if (!p) continue
      ctx.beginPath()
      ctx.fillStyle = i === 8 ? (index === 1 ? '#ffb060' : '#ffe08a') : '#f4fbff'
      ctx.arc(p.x, p.y, i === 8 ? 5 : 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  private bakeBomb(): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    if (!ctx) return canvas
    const r = 48
    ctx.translate(64, 64)
    const body = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r)
    body.addColorStop(0, '#6d7380')
    body.addColorStop(0.45, '#2a2e36')
    body.addColorStop(1, '#0c0d10')
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(-r * 0.15, -r * 0.1, r * 0.72, Math.PI * 1.05, Math.PI * 1.55)
    ctx.stroke()
    ctx.fillStyle = '#1a1c22'
    ctx.fillRect(-r * 0.16, -r * 1.05, r * 0.32, r * 0.28)
    return canvas
  }

  private paintWood(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width))
    canvas.height = Math.max(1, Math.round(height))
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return canvas

    const base = ctx.createLinearGradient(0, 0, 0, height)
    base.addColorStop(0, '#3a2418')
    base.addColorStop(0.45, '#24160f')
    base.addColorStop(1, '#140c09')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, width, height)

    for (let x = 0; x < width; x += 7) {
      const shade = 18 + ((x * 13) % 17)
      ctx.strokeStyle = `rgba(${70 + shade}, ${42 + (shade % 10)}, ${24}, 0.28)`
      ctx.lineWidth = 1 + ((x * 7) % 3)
      ctx.beginPath()
      ctx.moveTo(x, 0)
      for (let y = 0; y <= height; y += 16) {
        const wobble = Math.sin(y * 0.035 + x * 0.08) * 3.2 + Math.sin(y * 0.01 + x) * 1.4
        ctx.lineTo(x + wobble, y)
      }
      ctx.stroke()
    }

    for (let i = 0; i < 7; i++) {
      const kx = (((i * 97) % 100) / 100) * width
      const ky = (((i * 53) % 100) / 100) * height
      const knot = ctx.createRadialGradient(kx, ky, 2, kx, ky, 28 + (i % 3) * 10)
      knot.addColorStop(0, 'rgba(20, 10, 6, 0.45)')
      knot.addColorStop(1, 'rgba(20, 10, 6, 0)')
      ctx.fillStyle = knot
      ctx.beginPath()
      ctx.arc(kx, ky, 36, 0, Math.PI * 2)
      ctx.fill()
    }

    const lamp = ctx.createRadialGradient(width * 0.5, height * 0.08, 20, width * 0.5, height * 0.2, height * 0.7)
    lamp.addColorStop(0, 'rgba(255, 186, 92, 0.22)')
    lamp.addColorStop(0.45, 'rgba(255, 140, 60, 0.06)')
    lamp.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = lamp
    ctx.fillRect(0, 0, width, height)

    const vignette = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.2,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    )
    vignette.addColorStop(0, 'rgba(0,0,0,0)')
    vignette.addColorStop(1, 'rgba(0,0,0,0.55)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, width, height)
    return canvas
  }

  private pushHud(force: boolean, now = performance.now()): void {
    const clockNow = this.screen === 'paused' && this.pausedAt > 0 ? this.pausedAt : now
    const timeLeft = Math.max(0, Math.ceil(this.timeLeft))
    const goldLeft = this.goldUntil > clockNow ? Math.ceil((this.goldUntil - clockNow) / 1000) : 0
    const freezeLeft = this.freezeUntil > clockNow ? Math.ceil((this.freezeUntil - clockNow) / 1000) : 0
    const status: CameraStatus = this.tracker.status
    const cameraMessage = this.tracker.message
    const dualBlade = this.handSlots[0].hasReal && this.handSlots[1].hasReal
    const muted = this.audio.isMuted()

    const prev = this.lastHud
    if (
      !force &&
      prev !== null &&
      prev.screen === this.screen &&
      prev.mode === this.mode &&
      prev.score === this.score &&
      prev.bestClassic === this.bestClassic &&
      prev.bestFrenzy === this.bestFrenzy &&
      prev.lives === this.lives &&
      prev.timeLeft === timeLeft &&
      prev.comboText === this.comboText &&
      prev.comboKey === this.comboKey &&
      prev.combo === this.comboCount &&
      prev.sensitivity === this.sensitivity &&
      prev.dualBlade === dualBlade &&
      prev.goldLeft === goldLeft &&
      prev.freezeLeft === freezeLeft &&
      prev.eggsTriggered === this.eggsTriggered &&
      prev.rank === this.rank &&
      prev.rankTitle === this.rankTitle &&
      prev.cameraStatus === status &&
      prev.cameraMessage === cameraMessage &&
      prev.notice === this.notice &&
      prev.noticeKey === this.noticeKey &&
      prev.pip === this.pip &&
      prev.muted === muted &&
      prev.overReason === this.overReason &&
      prev.fruitsSliced === this.fruitsSliced &&
      prev.maxCombo === this.maxCombo &&
      prev.newBest === this.newBest
    ) {
      this.hudDirty = false
      return
    }

    this.hudDirty = false
    const nextHud: HudState = {
      screen: this.screen,
      mode: this.mode,
      score: this.score,
      bestClassic: this.bestClassic,
      bestFrenzy: this.bestFrenzy,
      lives: this.lives,
      timeLeft,
      comboText: this.comboText,
      comboKey: this.comboKey,
      combo: this.comboCount,
      sensitivity: this.sensitivity,
      dualBlade,
      goldLeft,
      freezeLeft,
      eggsTriggered: this.eggsTriggered,
      rank: this.rank,
      rankTitle: this.rankTitle,
      cameraStatus: status,
      cameraMessage,
      notice: this.notice,
      noticeKey: this.noticeKey,
      pip: this.pip,
      muted,
      overReason: this.overReason,
      fruitsSliced: this.fruitsSliced,
      maxCombo: this.maxCombo,
      newBest: this.newBest,
    }
    this.lastHud = nextHud
    this.onHud(nextHud)
  }
}
