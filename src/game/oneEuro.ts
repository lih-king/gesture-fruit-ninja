class LowPass {
  private hat: number | null = null

  filter(value: number, alpha: number): number {
    if (this.hat === null) this.hat = value
    else this.hat = alpha * value + (1 - alpha) * this.hat
    return this.hat
  }

  reset(): void {
    this.hat = null
  }
}

function smoothingAlpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dt)
}

/** One-Euro filter: steady when the hand is still, responsive on fast swipes. */
export class OneEuroFilter {
  private readonly value = new LowPass()
  private readonly derivative = new LowPass()
  private lastTime: number | null = null
  private lastRaw: number | null = null
  private readonly minCutoff: number
  private readonly beta: number
  private readonly dCutoff: number

  constructor(minCutoff = 1.7, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff
    this.beta = beta
    this.dCutoff = dCutoff
  }

  filter(raw: number, timestampMs: number): number {
    if (this.lastTime === null || this.lastRaw === null) {
      this.lastTime = timestampMs
      this.lastRaw = raw
      this.value.filter(raw, 1)
      this.derivative.filter(0, 1)
      return raw
    }

    let dt = (timestampMs - this.lastTime) / 1000
    if (dt <= 1e-4) dt = 1 / 60
    this.lastTime = timestampMs

    const dx = (raw - this.lastRaw) / dt
    this.lastRaw = raw
    const edx = this.derivative.filter(dx, smoothingAlpha(this.dCutoff, dt))
    const cutoff = this.minCutoff + this.beta * Math.abs(edx)
    return this.value.filter(raw, smoothingAlpha(cutoff, dt))
  }

  reset(): void {
    this.value.reset()
    this.derivative.reset()
    this.lastTime = null
    this.lastRaw = null
  }
}

const GRACE_MS = 260
const PREDICT_HORIZON_MS = 36

export class BladeSmoother {
  private fx: OneEuroFilter
  private fy: OneEuroFilter
  private x = 0
  private y = 0
  private vx = 0
  private vy = 0
  private lastSeen = 0
  private active = false

  constructor(beta = 0.09) {
    this.fx = new OneEuroFilter(1.8, beta, 1.0)
    this.fy = new OneEuroFilter(1.8, beta, 1.0)
  }

  setBeta(beta: number): void {
    this.fx = new OneEuroFilter(1.8, beta, 1.0)
    this.fy = new OneEuroFilter(1.8, beta, 1.0)
    this.reset()
  }

  observe(rawX: number, rawY: number, now: number): void {
    const x = this.fx.filter(rawX, now)
    const y = this.fy.filter(rawY, now)
    if (this.active) {
      const dt = Math.max(0.001, (now - this.lastSeen) / 1000)
      const nvx = (x - this.x) / dt
      const nvy = (y - this.y) / dt
      this.vx = this.vx * 0.25 + nvx * 0.75
      this.vy = this.vy * 0.25 + nvy * 0.75
    } else {
      this.vx = 0
      this.vy = 0
    }
    this.x = x
    this.y = y
    this.lastSeen = now
    this.active = true
  }

  /** Last real smoothed landmark. Collision must use this, never a predicted point. */
  sample(now: number): { x: number; y: number; vx: number; vy: number; predicted: boolean } | null {
    if (!this.active) return null
    if (now - this.lastSeen > GRACE_MS) {
      this.reset()
      return null
    }
    return { x: this.x, y: this.y, vx: this.vx, vy: this.vy, predicted: false }
  }

  /** Short visual lead only. Never used for slice collision. */
  visualSample(
    now: number,
    width: number,
    height: number,
  ): { x: number; y: number; vx: number; vy: number; predicted: boolean } | null {
    if (!this.active) return null
    const gap = now - this.lastSeen
    if (gap > GRACE_MS) {
      this.reset()
      return null
    }
    const horizon = Math.min(Math.max(0, gap), PREDICT_HORIZON_MS)
    let x = this.x
    let y = this.y
    let vx = this.vx
    let vy = this.vy
    if (horizon > 0) {
      const dt = horizon / 1000
      const damp = Math.exp(-horizon / 180)
      x = this.x + this.vx * dt * damp
      y = this.y + this.vy * dt * damp
      vx = this.vx * damp
      vy = this.vy * damp
    }
    return {
      x: clampPoint(x, width),
      y: clampPoint(y, height),
      vx,
      vy,
      predicted: horizon > 0,
    }
  }

  reset(): void {
    this.fx.reset()
    this.fy.reset()
    this.active = false
    this.vx = 0
    this.vy = 0
  }

  isActive(): boolean {
    return this.active
  }
}

export interface ComfortZone {
  x0: number
  x1: number
  y0: number
  y1: number
}

/** Active camera region that maps onto the full playfield. */
export const COMFORT_ZONE: ComfortZone = {
  x0: 0.16,
  x1: 0.84,
  y0: 0.14,
  y1: 0.68,
}

/** Smaller wrist travel covers the whole playfield. */
export const HIGH_COMFORT_ZONE: ComfortZone = {
  x0: 0.24,
  x1: 0.76,
  y0: 0.22,
  y1: 0.58,
}

let activeZone: ComfortZone = COMFORT_ZONE

export function setComfortSensitivity(high: boolean): void {
  activeZone = high ? HIGH_COMFORT_ZONE : COMFORT_ZONE
}

export function getComfortZone(): ComfortZone {
  return activeZone
}

function mapRange(normalized: number, start: number, end: number): number {
  const mapped = (normalized - start) / (end - start)
  if (mapped < 0) return 0
  if (mapped > 1) return 1
  return mapped
}

/** Horizontal comfort mapping: camera x 16%–84% covers the full screen width. */
export function mapComfortX(normalized: number): number {
  return mapRange(normalized, activeZone.x0, activeZone.x1)
}

/**
 * Vertical comfort mapping shifted upward.
 * Camera y 14%–68% covers the full screen height, so the blade can reach
 * the bottom while the wrist is still inside the webcam frame.
 */
export function mapComfortY(normalized: number): number {
  return mapRange(normalized, activeZone.y0, activeZone.y1)
}

function clampPoint(value: number, size: number): number {
  if (value < 0) return 0
  if (value > size) return size
  return value
}
