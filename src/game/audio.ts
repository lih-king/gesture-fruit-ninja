export class GameAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  private muted = false
  private fuseNodes: { stop: () => void } | null = null
  private lastWhoosh = 0

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.02)
    }
    if (muted) this.stopFuse()
  }

  isMuted(): boolean {
    return this.muted
  }

  async unlock(): Promise<void> {
    const ctx = this.ensure()
    if (!ctx) return
    const state: string = ctx.state
    if (state !== 'running' && state !== 'closed') {
      try {
        await ctx.resume()
      } catch {
        // Autoplay policies can keep audio locked until a later gesture.
      }
    }
  }

  whoosh(speed: number, now: number): void {
    if (this.muted || now - this.lastWhoosh < 90) return
    const ctx = this.ready()
    if (!ctx || !this.master || !this.noise) return
    this.lastWhoosh = now
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    const intensity = Math.min(1, speed / 2200)
    filter.frequency.setValueAtTime(900 + intensity * 1400, t)
    filter.frequency.exponentialRampToValueAtTime(280, t + 0.16)
    filter.Q.value = 0.8
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.08 + intensity * 0.16, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.master)
    src.start(t)
    src.stop(t + 0.2)
  }

  slice(combo = 1): void {
    const ctx = this.ready()
    if (!ctx || !this.master || !this.noise) return
    const t = ctx.currentTime
    const jitter = 0.9 + Math.random() * 0.2
    const comboBoost = 1 + Math.min(8, Math.max(0, combo - 1)) * 0.045
    const pitch = jitter * comboBoost

    const pop = ctx.createOscillator()
    pop.type = 'triangle'
    pop.frequency.setValueAtTime(420 * pitch, t)
    pop.frequency.exponentialRampToValueAtTime(140 * pitch, t + 0.12)
    const popGain = ctx.createGain()
    popGain.gain.setValueAtTime(0.0001, t)
    popGain.gain.exponentialRampToValueAtTime(0.22, t + 0.01)
    popGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
    pop.connect(popGain)
    popGain.connect(this.master)
    pop.start(t)
    pop.stop(t + 0.15)

    const wet = ctx.createBufferSource()
    wet.buffer = this.noise
    const wetFilter = ctx.createBiquadFilter()
    wetFilter.type = 'highpass'
    wetFilter.frequency.value = 1200 * (0.92 + Math.random() * 0.16)
    const wetGain = ctx.createGain()
    wetGain.gain.setValueAtTime(0.18, t)
    wetGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    wet.connect(wetFilter)
    wetFilter.connect(wetGain)
    wetGain.connect(this.master)
    wet.start(t)
    wet.stop(t + 0.1)
  }

  tick(urgent = false): void {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(urgent ? 1046.5 : 880, t)
    osc.frequency.exponentialRampToValueAtTime(urgent ? 660 : 520, t + 0.05)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(urgent ? 0.13 : 0.09, t + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06)
    osc.connect(gain)
    gain.connect(this.master)
    osc.start(t)
    osc.stop(t + 0.065)
  }

  newRecord(): void {
    const ctx = this.ready()
    const master = this.master
    if (!ctx || !master) return
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5]
    const t0 = ctx.currentTime
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator()
      osc.type = index === notes.length - 1 ? 'triangle' : 'sine'
      osc.frequency.value = freq
      const gain = ctx.createGain()
      const t = t0 + index * 0.075
      const duration = index === notes.length - 1 ? 0.42 : 0.22
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
      osc.connect(gain)
      gain.connect(master)
      osc.start(t)
      osc.stop(t + duration + 0.02)
    })
  }

  combo(count: number): void {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66]
    const steps = Math.min(notes.length, Math.max(3, count))
    const t0 = ctx.currentTime
    for (let i = 0; i < steps; i++) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = notes[i] ?? 523.25
      const gain = ctx.createGain()
      const t = t0 + i * 0.055
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
      osc.connect(gain)
      gain.connect(this.master)
      osc.start(t)
      osc.stop(t + 0.2)
    }
  }

  miss(): void {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(220, t)
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.22)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.12, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24)
    osc.connect(gain)
    gain.connect(this.master)
    osc.start(t)
    osc.stop(t + 0.25)
  }

  startFuse(): void {
    if (this.muted || this.fuseNodes) return
    const ctx = this.ready()
    if (!ctx || !this.master || !this.noise) return
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 2400
    filter.Q.value = 0.7
    const gain = ctx.createGain()
    gain.gain.value = 0.035
    const fadeGain = ctx.createGain()
    const startAt = ctx.currentTime
    fadeGain.gain.setValueAtTime(0.0001, startAt)
    fadeGain.gain.linearRampToValueAtTime(1, startAt + 0.015)
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 18
    const lfoGain = ctx.createGain()
    lfoGain.gain.value = 0.02
    lfo.connect(lfoGain)
    lfoGain.connect(gain.gain)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(fadeGain)
    fadeGain.connect(this.master)
    src.start(startAt)
    lfo.start(startAt)
    let stopped = false
    this.fuseNodes = {
      stop: () => {
        if (stopped) return
        stopped = true
        const cleanup = () => {
          try {
            src.disconnect()
            lfo.disconnect()
            lfoGain.disconnect()
            filter.disconnect()
            gain.disconnect()
            fadeGain.disconnect()
          } catch {
            // Nodes may already be disconnected.
          }
        }
        try {
          const now = ctx.currentTime
          fadeGain.gain.cancelScheduledValues(now)
          fadeGain.gain.setValueAtTime(Math.max(0.0001, fadeGain.gain.value), now)
          fadeGain.gain.linearRampToValueAtTime(0.0001, now + 0.015)
          const stopAt = now + 0.02
          src.stop(stopAt)
          lfo.stop(stopAt)
          window.setTimeout(cleanup, 40)
        } catch {
          cleanup()
        }
      },
    }
  }

  stopFuse(): void {
    this.fuseNodes?.stop()
    this.fuseNodes = null
  }

  explode(): void {
    this.stopFuse()
    const ctx = this.ready()
    if (!ctx || !this.master || !this.noise) return
    const t = ctx.currentTime

    const boom = ctx.createOscillator()
    boom.type = 'sine'
    boom.frequency.setValueAtTime(140, t)
    boom.frequency.exponentialRampToValueAtTime(36, t + 0.55)
    const boomGain = ctx.createGain()
    boomGain.gain.setValueAtTime(0.0001, t)
    boomGain.gain.exponentialRampToValueAtTime(0.55, t + 0.02)
    boomGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.7)
    boom.connect(boomGain)
    boomGain.connect(this.master)
    boom.start(t)
    boom.stop(t + 0.72)

    const blast = ctx.createBufferSource()
    blast.buffer = this.noise
    const blastFilter = ctx.createBiquadFilter()
    blastFilter.type = 'lowpass'
    blastFilter.frequency.setValueAtTime(1800, t)
    blastFilter.frequency.exponentialRampToValueAtTime(180, t + 0.45)
    const blastGain = ctx.createGain()
    blastGain.gain.setValueAtTime(0.4, t)
    blastGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
    blast.connect(blastFilter)
    blastFilter.connect(blastGain)
    blastGain.connect(this.master)
    blast.start(t)
    blast.stop(t + 0.52)
  }

  freeze(): void {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const t = ctx.currentTime
    for (const [freq, delay] of [
      [1318.5, 0],
      [1760, 0.08],
      [2093, 0.16],
    ] as const) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, t + delay)
      gain.gain.exponentialRampToValueAtTime(0.12, t + delay + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.28)
      osc.connect(gain)
      gain.connect(this.master)
      osc.start(t + delay)
      osc.stop(t + delay + 0.3)
    }
  }

  golden(): void {
    const ctx = this.ready()
    const master = this.master
    if (!ctx || !master) return
    const notes = [392, 523.25, 659.25, 783.99, 1046.5]
    const t0 = ctx.currentTime
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.value = freq
      const gain = ctx.createGain()
      const t = t0 + index * 0.07
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.14, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
      osc.connect(gain)
      gain.connect(master)
      osc.start(t)
      osc.stop(t + 0.24)
    })
  }

  pomegranateHit(hit: number): void {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'square'
    osc.frequency.setValueAtTime(280 + hit * 70, t)
    osc.frequency.exponentialRampToValueAtTime(160 + hit * 40, t + 0.08)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.08, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1)
    osc.connect(gain)
    gain.connect(this.master)
    osc.start(t)
    osc.stop(t + 0.11)
  }

  dispose(): void {
    this.stopFuse()
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined)
    }
    this.ctx = null
    this.master = null
    this.noise = null
  }

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        typeof AudioContext !== 'undefined'
          ? AudioContext
          : (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      try {
        const ctx = new AudioCtx()
        const master = ctx.createGain()
        master.gain.value = this.muted ? 0 : 0.9
        master.connect(ctx.destination)
        this.ctx = ctx
        this.master = master
        this.noise = this.makeNoise(ctx)
      } catch {
        return null
      }
    }
    return this.ctx
  }

  private ready(): AudioContext | null {
    if (this.muted) return null
    const ctx = this.ensure()
    if (!ctx) return null
    const state: string = ctx.state
    if (state !== 'running') {
      if (state !== 'closed') {
        void ctx.resume().catch(() => undefined)
      }
      return null
    }
    return ctx
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
    return buffer
  }
}
