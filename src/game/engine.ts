import { GameAudio } from './audio'
import {
  FRUIT_JUICE,
  FRUIT_KINDS,
  FRUIT_SCALE,
  drawFruitHalf,
  drawWholeFruit,
  ensureFruitSprites,
} from './fruits'
import { HAND_CONNECTIONS, HandTracker, type TrackedHand } from './handTracker'
import { BladeSmoother, COMFORT_ZONE, mapComfortX, mapComfortY } from './oneEuro'
import type { CameraStatus, FruitKind, GameMode, HudState, Screen } from './types'

const BEST_CLASSIC = 'gesture-fruit-ninja:best:classic'
const BEST_FRENZY = 'gesture-fruit-ninja:best:frenzy'
const MUTED_KEY = 'gesture-fruit-ninja:muted'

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

const MAX_PARTICLES = 160
const HIT_MARGIN = 1.15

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
  if (len2 < 0.25) {
    return Math.hypot(cx - x1, cy - y1) <= radius
  }
  let t = ((cx - x1) * dx + (cy - y1) * dy) / len2
  t = clamp(t, 0, 1)
  const px = x1 + t * dx
  const py = y1 + t * dy
  return Math.hypot(cx - px, cy - py) <= radius
}

function sweptHitsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const dist = Math.hypot(x2 - x1, y2 - y1)
  const steps = Math.max(1, Math.ceil(dist / Math.max(6, radius * 0.35)))
  let px = x1
  let py = y1
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const nx = x1 + (x2 - x1) * t
    const ny = y1 + (y2 - y1) * t
    if (segmentHitsCircle(px, py, nx, ny, cx, cy, radius)) return true
    px = nx
    py = ny
  }
  return false
}

export class FruitGame {
  private readonly canvas: HTMLCanvasElement
  private readonly pipCanvas: HTMLCanvasElement
  private readonly video: HTMLVideoElement
  private readonly onHud: (hud: HudState) => void
  private readonly ctx: CanvasRenderingContext2D
  private readonly audio = new GameAudio()
  private readonly tracker = new HandTracker()
  private readonly handBlade = new BladeSmoother()
  private wood: HTMLCanvasElement | null = null
  private raf = 0
  private lastNow = 0
  private width = 0
  private height = 0
  private dpr = 1
  private running = false
  private screen: Screen = 'menu'
  private mode: GameMode = 'classic'
  private score = 0
  private lives = 3
  private timeLeft = 60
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
  private pointer: Blade = this.emptyBlade()
  private gesture: Blade = this.emptyBlade()
  private pointerDown = false
  private pointerPath: PathPoint[] = []
  private bombSprite: HTMLCanvasElement | null = null
  private lastHandVersion = -1
  private lastRealHandDetectedAt = 0
  private lastRealX = 0
  private lastRealY = 0
  private hasRealPoint = false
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
  private hudDirty = true
  private lastHudPush = 0
  private destroyed = false

  constructor(
    canvas: HTMLCanvasElement,
    pipCanvas: HTMLCanvasElement,
    video: HTMLVideoElement,
    onHud: (hud: HudState) => void,
  ) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unsupported')
    this.canvas = canvas
    this.pipCanvas = pipCanvas
    this.video = video
    this.onHud = onHud
    this.ctx = ctx
    this.audio.setMuted(readMuted())
    ensureFruitSprites()
    this.bombSprite = this.bakeBomb()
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
    this.unbind()
    this.tracker.stop()
    this.audio.dispose()
  }

  async enableCamera(): Promise<void> {
    await this.audio.unlock()
    const status = await this.tracker.start(this.video)
    if (status === 'no-hand' || status === 'tracking') this.pip = true
    if (this.screen !== 'menu' && (status === 'denied' || status === 'unavailable' || status === 'error')) {
      this.notice = this.tracker.message
      this.noticeKey += 1
      this.noticeUntil = performance.now() + 3000
    }
    this.hudDirty = true
    this.pushHud(true)
  }

  togglePip(): void {
    void this.audio.unlock()
    if (this.tracker.status === 'idle' || this.tracker.status === 'denied' || this.tracker.status === 'unavailable' || this.tracker.status === 'error') {
      void this.enableCamera()
      return
    }
    this.pip = !this.pip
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
      this.gesture = this.emptyBlade()
      this.handBlade.reset()
      this.lastRealHandDetectedAt = 0
      this.hasRealPoint = false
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
    this.elapsed = 0
    this.spawnTimer = 0.45
    this.fruits = []
    this.halves = []
    this.bombs = []
    this.particles = []
    this.flashes = []
    this.floaters = []
    this.comboCount = 0
    this.comboText = null
    this.fruitsSliced = 0
    this.maxCombo = 0
    this.newBest = false
    this.hitStop = 0
    this.shake = 0
    this.flash = 0
    this.overReason = ''
    this.pointer = this.emptyBlade()
    this.gesture = this.emptyBlade()
    this.lastRealHandDetectedAt = 0
    this.hasRealPoint = false
    this.hudDirty = true
    this.pushHud(true)
  }

  togglePause(): void {
    if (this.screen === 'playing') {
      this.screen = 'paused'
      this.pointerDown = false
      this.pointer.active = false
      this.audio.stopFuse()
    } else if (this.screen === 'paused') {
      this.screen = 'playing'
      this.lastNow = performance.now()
      this.lastRealHandDetectedAt = 0
      this.hasRealPoint = false
      this.gesture = this.emptyBlade()
      this.handBlade.reset()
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
    this.audio.stopFuse()
    this.seedAttract()
    this.hudDirty = true
    this.pushHud(true)
  }

  private emptyBlade(): Blade {
    return { active: false, x: 0, y: 0, px: 0, py: 0, speed: 0, trail: [] }
  }

  private bind(): void {
    window.addEventListener('resize', this.resize)
    window.visualViewport?.addEventListener('resize', this.resize)
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.canvas.addEventListener('pointercancel', this.onPointerUp)
  }

  private unbind(): void {
    window.removeEventListener('resize', this.resize)
    window.visualViewport?.removeEventListener('resize', this.resize)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerUp)
  }

  private resize = (): void => {
    const rect = this.canvas.getBoundingClientRect()
    this.width = Math.max(1, rect.width)
    this.height = Math.max(1, rect.height)
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.canvas.width = Math.round(this.width * this.dpr)
    this.canvas.height = Math.round(this.height * this.dpr)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    this.wood = this.paintWood(this.width, this.height)
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (this.screen === 'paused' || this.screen === 'over') return
    event.preventDefault()
    void this.audio.unlock()
    this.canvas.setPointerCapture(event.pointerId)
    const point = this.eventPoint(event)
    this.pointerDown = true
    this.pointer.active = true
    this.pointer.x = point.x
    this.pointer.y = point.y
    this.pointer.px = point.x
    this.pointer.py = point.y
    this.pointer.speed = 0
    this.pointer.trail = [{ x: point.x, y: point.y, t: performance.now(), speed: 0 }]
    this.pointerPath = [{ x: point.x, y: point.y, t: performance.now() }]
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.pointerDown) return
    event.preventDefault()
    const events = event.getCoalescedEvents?.() ?? [event]
    const now = performance.now()
    for (const item of events) {
      const point = this.eventPoint(item)
      this.pointerPath.push({ x: point.x, y: point.y, t: now })
    }
    this.consumePointerPath(now)
  }

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.pointerDown) return
    event.preventDefault()
    this.consumePointerPath(performance.now())
    this.pointerDown = false
    this.pointer.active = false
    this.pointerPath = []
    this.endComboIfIdle()
  }

  private eventPoint(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  private frame(now: number): void {
    if (this.destroyed) return
    let dt = (now - this.lastNow) / 1000
    this.lastNow = now
    dt = clamp(dt, 0, 0.05)

    if (this.hitStop > 0) {
      this.hitStop -= dt
      dt *= 0.18
    }

    if (this.screen !== 'paused') {
      this.updateGesture(now)
      if (this.pointerDown) this.consumePointerPath(now)
    }

    if (this.screen === 'playing') this.updatePlay(dt, now)
    else if (this.screen === 'menu') this.updateAttract(dt)

    if (this.screen !== 'paused') this.updateFx(dt, now)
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

    if (this.hudDirty || now - this.lastHudPush > 120) this.pushHud(false)
  }

  private updateGesture(now: number): void {
    const status = this.tracker.status
    if (status !== 'tracking' && status !== 'no-hand') {
      if (this.gesture.active || this.hasRealPoint) this.clearGestureStroke()
      return
    }

    const hand = this.tracker.getLastHand()
    const version = this.tracker.getHandVersion()
    if (version !== this.lastHandVersion) {
      this.lastHandVersion = version
      if (hand) {
        const x = clamp(mapComfortX(1 - hand.tipX) * this.width, 0, this.width)
        const y = clamp(mapComfortY(hand.tipY) * this.height, 0, this.height)
        this.handBlade.observe(x, y, now)
        const real = this.handBlade.sample(now)
        if (real) this.applyRealGesture(real.x, real.y, real.vx, real.vy, now)
        return
      }
    }

    if (this.lastRealHandDetectedAt > 0 && now - this.lastRealHandDetectedAt > 260) {
      this.clearGestureStroke()
      return
    }

    const visual = this.handBlade.visualSample(now, this.width, this.height)
    if (!visual || !this.gesture.active) return
    this.gesture.px = this.gesture.x
    this.gesture.py = this.gesture.y
    this.gesture.x = visual.x
    this.gesture.y = visual.y
    this.gesture.speed = Math.hypot(visual.vx, visual.vy)
    this.pushTrail(this.gesture, now)
  }

  private applyRealGesture(x: number, y: number, vx: number, vy: number, now: number): void {
    const gap = this.lastRealHandDetectedAt > 0 ? now - this.lastRealHandDetectedAt : Number.POSITIVE_INFINITY
    const fromX = this.hasRealPoint ? this.lastRealX : x
    const fromY = this.hasRealPoint ? this.lastRealY : y
    const jump = Math.hypot(x - fromX, y - fromY)
    const withinBridge = this.hasRealPoint && gap <= 260 && jump <= this.width * 0.75

    if (!withinBridge) {
      this.gesture.trail = []
      this.gesture.px = x
      this.gesture.py = y
      this.gesture.x = x
      this.gesture.y = y
      this.gesture.speed = Math.hypot(vx, vy)
      this.gesture.active = true
      this.pushTrail(this.gesture, now)
    } else if (!this.gesture.active || jump > 28) {
      this.bridgeGesture(fromX, fromY, x, y, now)
    } else {
      this.gesture.px = fromX
      this.gesture.py = fromY
      this.gesture.x = x
      this.gesture.y = y
      this.gesture.speed = Math.hypot(vx, vy)
      this.gesture.active = true
      this.pushTrail(this.gesture, now)
      this.sliceAlong(this.gesture, now, true)
    }

    this.lastRealHandDetectedAt = now
    this.lastRealX = x
    this.lastRealY = y
    this.hasRealPoint = true
  }

  private clearGestureStroke(): void {
    this.gesture.active = false
    this.gesture.trail = []
    this.handBlade.reset()
    this.hasRealPoint = false
    this.endComboIfIdle()
  }

  private bridgeGesture(fromX: number, fromY: number, toX: number, toY: number, now: number): void {
    const dist = Math.hypot(toX - fromX, toY - fromY)
    if (dist > this.width * 0.75) {
      this.gesture.trail = []
      this.gesture.px = toX
      this.gesture.py = toY
      this.gesture.x = toX
      this.gesture.y = toY
      this.gesture.active = true
      this.pushTrail(this.gesture, now)
      return
    }
    const steps = Math.max(2, Math.ceil(dist / 22))
    const cx = (fromX + toX) / 2
    const cy = (fromY + toY) / 2 - Math.min(18, dist * 0.04)
    this.gesture.active = true
    this.gesture.px = fromX
    this.gesture.py = fromY
    this.gesture.x = fromX
    this.gesture.y = fromY
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const u = 1 - t
      const x = u * u * fromX + 2 * u * t * cx + t * t * toX
      const y = u * u * fromY + 2 * u * t * cy + t * t * toY
      this.gesture.px = this.gesture.x
      this.gesture.py = this.gesture.y
      this.gesture.x = x
      this.gesture.y = y
      this.gesture.speed = dist / 0.016
      this.pushTrail(this.gesture, now)
      this.sliceAlong(this.gesture, now, true)
    }
  }

  private consumePointerPath(now: number): void {
    if (this.pointerPath.length === 0) return
    for (const point of this.pointerPath) {
      const dt = Math.max(0.001, (point.t - (this.pointer.trail[this.pointer.trail.length - 1]?.t ?? point.t)) / 1000)
      this.pointer.px = this.pointer.x
      this.pointer.py = this.pointer.y
      this.pointer.x = point.x
      this.pointer.y = point.y
      this.pointer.speed = Math.hypot(this.pointer.x - this.pointer.px, this.pointer.y - this.pointer.py) / dt
      this.pointer.active = true
      this.pushTrail(this.pointer, point.t || now)
      this.sliceAlong(this.pointer, now, true)
    }
    const last = this.pointerPath[this.pointerPath.length - 1]
    this.pointerPath = last ? [last] : []
  }

  private pushTrail(blade: Blade, now: number): void {
    const last = blade.trail[blade.trail.length - 1]
    if (!last || Math.hypot(blade.x - last.x, blade.y - last.y) > 1.5) {
      blade.trail.push({ x: blade.x, y: blade.y, t: now, speed: blade.speed })
    }
    blade.trail = blade.trail.filter((point) => now - point.t < 320)
  }

  private updatePlay(dt: number, now: number): void {
    this.elapsed += dt
    if (this.mode === 'frenzy') {
      this.timeLeft = Math.max(0, this.timeLeft - dt)
      this.hudDirty = true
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

    const gravity = this.height * 1.28
    for (const fruit of this.fruits) {
      fruit.vy += gravity * dt
      fruit.x += fruit.vx * dt
      fruit.y += fruit.vy * dt
      fruit.rotation += fruit.spin * dt
    }
    for (const bomb of this.bombs) {
      bomb.vy += gravity * dt
      bomb.x += bomb.vx * dt
      bomb.y += bomb.vy * dt
      bomb.rotation += bomb.spin * dt
      bomb.fuse += dt
      if (Math.random() < 0.7) this.spawnFuseSpark(bomb)
    }
    for (const half of this.halves) {
      half.vy += gravity * 1.05 * dt
      half.x += half.vx * dt
      half.y += half.vy * dt
      half.rotation += half.spin * dt
      half.life -= dt
    }

    // Pointer and hand slices are resolved as soon as input arrives.

    const missed: Fruit[] = []
    this.fruits = this.fruits.filter((fruit) => {
      if (fruit.y - fruit.r > this.height + 8 && fruit.vy > 0) {
        missed.push(fruit)
        return false
      }
      return fruit.y < this.height + fruit.r * 3
    })
    this.bombs = this.bombs.filter((bomb) => bomb.y < this.height + bomb.r * 3)
    this.halves = this.halves.filter((half) => half.life > 0 && half.y < this.height + 80)

    if (this.bombs.length > 0) this.audio.startFuse()
    else this.audio.stopFuse()

    if (missed.length > 0 && this.mode === 'classic') {
      this.lives -= missed.length
      this.audio.miss()
      this.shake = Math.max(this.shake, 0.35)
      this.hudDirty = true
      if (this.lives <= 0) {
        this.lives = 0
        this.finish('生命耗尽')
      }
    }

    if (this.pointer.speed > 700 || this.gesture.speed > 700) {
      this.audio.whoosh(Math.max(this.pointer.speed, this.gesture.speed), now)
    }

    if (now - this.lastSliceAt > 240) this.endComboIfIdle()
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
    this.particles = this.particles.filter((particle) => particle.life > 0)
    for (const splatter of this.splatters) splatter.life -= dt
    this.splatters = this.splatters.filter((splatter) => splatter.life > 0)
    for (const flash of this.flashes) flash.life -= dt
    this.flashes = this.flashes.filter((flash) => flash.life > 0)
    for (const floater of this.floaters) {
      floater.y -= 36 * dt
      floater.life -= dt
    }
    this.floaters = this.floaters.filter((floater) => floater.life > 0)
    this.pointer.trail = this.pointer.trail.filter((point) => now - point.t < 320)
    this.gesture.trail = this.gesture.trail.filter((point) => now - point.t < 320)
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

    for (let i = 0; i < count; i++) this.spawnFruit()

    if (this.mode === 'classic' && this.elapsed > 7) {
      const chance = clamp(0.08 + this.elapsed / 220, 0.08, 0.24)
      if (Math.random() < chance) this.spawnBomb()
    }
  }

  private spawnFruit(): void {
    const kind = FRUIT_KINDS[Math.floor(Math.random() * FRUIT_KINDS.length)] ?? 'watermelon'
    const fruit = this.makeFruit(kind, false)
    this.fruits.push(fruit)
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

  private makeFruit(kind: FruitKind, attract: boolean): Fruit {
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
    }
  }

  private launchBody(r: number, gentle = false): { x: number; y: number; vx: number; vy: number } {
    const margin = this.width * 0.14
    const x = margin + Math.random() * Math.max(1, this.width - margin * 2)
    const y = this.height + r
    const peak = this.height * (gentle ? 0.28 + Math.random() * 0.2 : 0.16 + Math.random() * 0.22)
    const rise = Math.max(40, y - peak)
    const gravity = this.height * 1.28
    const vy = -Math.sqrt(2 * gravity * rise) * (gentle ? 0.82 : 1)
    const towardCenter = (this.width * 0.5 - x) * (0.18 + Math.random() * 0.22)
    const vx = towardCenter + (Math.random() - 0.5) * this.width * 0.18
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
    this.attract = FRUIT_KINDS.map((kind) => {
      const fruit = this.makeFruit(kind, true)
      fruit.y = this.height * (0.35 + Math.random() * 0.4)
      return fruit
    })
  }

  private baseRadius(): number {
    return clamp(Math.min(this.width, this.height) * 0.074, 30, 62)
  }

  private sliceAlong(blade: Blade, now: number, armed: boolean): void {
    if (this.screen !== 'playing' || !armed || !blade.active) return
    const moved = Math.hypot(blade.x - blade.px, blade.y - blade.py)
    if (moved < 0.8) return
    if (blade === this.gesture && blade.speed < 70 && moved < 3) return

    for (const bomb of this.bombs) {
      if (sweptHitsCircle(blade.px, blade.py, blade.x, blade.y, bomb.x, bomb.y, bomb.r * HIT_MARGIN)) {
        this.explodeBomb(bomb)
        return
      }
    }

    for (const fruit of this.fruits) {
      if (fruit.sliced) continue
      if (!sweptHitsCircle(blade.px, blade.py, blade.x, blade.y, fruit.x, fruit.y, fruit.r * HIT_MARGIN)) {
        continue
      }
      this.sliceFruit(fruit, blade, now)
    }
    this.fruits = this.fruits.filter((fruit) => !fruit.sliced)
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
    this.score += 1
    this.fruitsSliced += 1
    this.floaters.push({ x: fruit.x, y: fruit.y - fruit.r, text: '+1', life: 0.6, color: '#fff4d2' })
    this.audio.slice()
    this.shake = Math.max(this.shake, 0.12)
    this.registerCombo(now, fruit.x, fruit.y)
    this.hudDirty = true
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

  private registerCombo(now: number, x: number, y: number): void {
    if (now - this.lastSliceAt <= 240) this.comboCount += 1
    else this.comboCount = 1
    this.maxCombo = Math.max(this.maxCombo, this.comboCount)
    this.lastSliceAt = now
    if (this.comboCount >= 3) {
      const bonus = this.comboCount
      this.score += bonus
      this.comboText = `${this.comboCount} 连切! +${bonus}`
      this.comboKey += 1
      this.comboUntil = now + 1300
      this.hitStop = 0.04
      this.audio.combo(this.comboCount)
      this.floaters.push({
        x,
        y: y - 24,
        text: `+${bonus}`,
        life: 0.7,
        color: '#ffe08a',
      })
      this.hudDirty = true
    }
  }

  private endComboIfIdle(): void {
    if (performance.now() - this.lastSliceAt > 240) this.comboCount = 0
  }

  private explodeBomb(bomb: Bomb): void {
    this.bombs = this.bombs.filter((item) => item.id !== bomb.id)
    this.audio.explode()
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

  private spawnFuseSpark(bomb: Bomb): void {
    const fx = bomb.x + Math.cos(bomb.rotation - 0.8) * bomb.r * 0.2
    const fy = bomb.y - bomb.r * 1.15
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
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * 16 * this.shake : 0
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * 12 * this.shake : 0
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
    }
    for (const half of this.halves) {
      ctx.globalAlpha = clamp(half.life / 0.4, 0, 1)
      drawFruitHalf(ctx, half.kind, half.x, half.y, half.r, half.rotation, half.cutAngle, half.side)
      ctx.globalAlpha = 1
    }
    for (const bomb of this.bombs) this.drawBomb(ctx, bomb, now)

    this.drawParticles(ctx)
    this.drawBlade(ctx, this.pointer.trail)
    this.drawBlade(ctx, this.gesture.trail)
    this.drawFlashes(ctx)
    this.drawFloaters(ctx)

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255, 236, 210, ${this.flash * 0.72})`
      ctx.fillRect(-20, -20, this.width + 40, this.height + 40)
    }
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

  private drawBlade(ctx: CanvasRenderingContext2D, trail: TrailPoint[]): void {
    if (trail.length < 2) return
    const samples = this.sampleTrail(trail)
    if (samples.length < 2) return

    const fillRibbon = (widthScale: number, color: string) => {
      ctx.beginPath()
      for (let i = 0; i < samples.length; i++) {
        const point = samples[i]
        const prev = samples[Math.max(0, i - 1)]
        const next = samples[Math.min(samples.length - 1, i + 1)]
        if (!point || !prev || !next) continue
        const dx = next.x - prev.x
        const dy = next.y - prev.y
        const len = Math.hypot(dx, dy) || 1
        const age = i / (samples.length - 1)
        const speedBoost = clamp(point.speed / 1800, 0.4, 1.35)
        const tipTaper = age > 0.78 ? 1 - ((age - 0.78) / 0.22) * 0.72 : 1
        const half = (1.2 + age * 7.5) * widthScale * speedBoost * tipTaper
        const ox = (-dy / len) * half
        const oy = (dx / len) * half
        if (i === 0) ctx.moveTo(point.x + ox, point.y + oy)
        else ctx.lineTo(point.x + ox, point.y + oy)
      }
      for (let i = samples.length - 1; i >= 0; i--) {
        const point = samples[i]
        const prev = samples[Math.max(0, i - 1)]
        const next = samples[Math.min(samples.length - 1, i + 1)]
        if (!point || !prev || !next) continue
        const dx = next.x - prev.x
        const dy = next.y - prev.y
        const len = Math.hypot(dx, dy) || 1
        const age = i / (samples.length - 1)
        const speedBoost = clamp(point.speed / 1800, 0.4, 1.35)
        const tipTaper = age > 0.78 ? 1 - ((age - 0.78) / 0.22) * 0.72 : 1
        const half = (1.2 + age * 7.5) * widthScale * speedBoost * tipTaper
        const ox = (-dy / len) * half
        const oy = (dx / len) * half
        ctx.lineTo(point.x - ox, point.y - oy)
      }
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }

    ctx.save()
    fillRibbon(2.3, 'rgba(255, 196, 72, 0.28)')
    fillRibbon(1.45, 'rgba(90, 230, 255, 0.42)')
    fillRibbon(0.55, 'rgba(255, 255, 255, 0.92)')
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
    return 0.5 * (
      2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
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
    const canvas = this.pipCanvas
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const width = canvas.clientWidth || 168
    const height = canvas.clientHeight || 126
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = '#120c09'
    ctx.fillRect(0, 0, width, height)

    const video = this.tracker.getVideo()
    if (video && video.readyState >= 2) {
      ctx.save()
      ctx.translate(width, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(video, 0, 0, width, height)
      ctx.restore()
    }

    this.drawComfortZone(ctx, width, height)

    const hand = this.tracker.getLastHand()
    if (hand) this.drawSkeleton(ctx, hand, width, height)
  }

  private drawComfortZone(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const x = COMFORT_ZONE.x0 * width
    const y = COMFORT_ZONE.y0 * height
    const w = (COMFORT_ZONE.x1 - COMFORT_ZONE.x0) * width
    const h = (COMFORT_ZONE.y1 - COMFORT_ZONE.y0) * height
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
  ): void {
    const point = (index: number) => {
      const lm = hand.landmarks[index]
      if (!lm) return null
      return { x: (1 - lm.x) * width, y: lm.y * height }
    }
    ctx.lineWidth = 2
    ctx.strokeStyle = 'rgba(122, 240, 255, 0.9)'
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
      ctx.fillStyle = i === 8 ? '#ffe08a' : '#f4fbff'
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
    const ctx = canvas.getContext('2d')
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
      const kx = ((i * 97) % 100) / 100 * width
      const ky = ((i * 53) % 100) / 100 * height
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

  private pushHud(force: boolean): void {
    const now = performance.now()
    if (!force && !this.hudDirty && now - this.lastHudPush < 120) return
    this.lastHudPush = now
    this.hudDirty = false
    const status: CameraStatus = this.tracker.status
    this.onHud({
      screen: this.screen,
      mode: this.mode,
      score: this.score,
      bestClassic: this.bestClassic,
      bestFrenzy: this.bestFrenzy,
      lives: this.lives,
      timeLeft: this.timeLeft,
      comboText: this.comboText,
      comboKey: this.comboKey,
      cameraStatus: status,
      cameraMessage: this.tracker.message,
      notice: this.notice,
      noticeKey: this.noticeKey,
      pip: this.pip,
      muted: this.audio.isMuted(),
      overReason: this.overReason,
      flash: this.flash,
      fruitsSliced: this.fruitsSliced,
      maxCombo: this.maxCombo,
      newBest: this.newBest,
    })
  }
}
