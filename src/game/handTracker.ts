import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision'
import type { CameraStatus } from './types'

const WASM_SOURCES = [
  `${import.meta.env.BASE_URL}mediapipe/wasm`,
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm',
  'https://unpkg.com/@mediapipe/tasks-vision@1.5.0/wasm',
]

const MODEL_SOURCES = [
  `${import.meta.env.BASE_URL}mediapipe/hand_landmarker.task`,
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
]

export const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
]

export interface TrackedHand {
  landmarks: Array<{ x: number; y: number; z: number }>
  tipX: number
  tipY: number
  handedness: string
}

interface LandmarkLike {
  x: number
  y: number
  z: number
  visibility?: number
  presence?: number
}

function landmarkUsable(lm: LandmarkLike | undefined): lm is LandmarkLike {
  if (!lm) return false
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false
  if (lm.x < -0.05 || lm.x > 1.05 || lm.y < -0.05 || lm.y > 1.05) return false
  if (typeof lm.visibility === 'number' && lm.visibility > 0 && lm.visibility < 0.25) return false
  if (typeof lm.presence === 'number' && lm.presence > 0 && lm.presence < 0.25) return false
  return true
}

/** Prefer the index tip. Fast travel is kept; only a missing or unusable tip falls back. */
export function resolveBladeTip(landmarks: LandmarkLike[]): { x: number; y: number } | null {
  const tip = landmarks[8]
  const dip = landmarks[7]
  const palm = landmarks[9]
  const wrist = landmarks[0]

  if (landmarkUsable(tip)) return { x: tip.x, y: tip.y }
  if (landmarkUsable(dip)) return { x: dip.x, y: dip.y }

  if (landmarkUsable(palm)) {
    if (landmarkUsable(wrist)) {
      return {
        x: palm.x + (palm.x - wrist.x) * 0.85,
        y: palm.y + (palm.y - wrist.y) * 0.85,
      }
    }
    return { x: palm.x, y: Math.max(0, palm.y - 0.08) }
  }
  return null
}

function statusFromMediaError(error: unknown): CameraStatus {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'denied'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'unavailable'
  }
  return 'error'
}

type VisionFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>

export class HandTracker {
  private landmarker: HandLandmarker | null = null
  private stream: MediaStream | null = null
  private boundTrack: MediaStreamTrack | null = null
  private video: HTMLVideoElement | null = null
  private lastVideoTime = -1
  private lastTimestamp = 0
  private lastDetectAt = 0
  private starting: Promise<CameraStatus> | null = null
  private sessionId = 0
  private sampling = false
  private frameHandle = 0
  private detectCanvas: HTMLCanvasElement | null = null
  private detectCtx: CanvasRenderingContext2D | null = null
  private handVersion = 0
  private worker: Worker | null = null
  private workerReady = false
  private workerBusy = false
  private workerDetectId = 0
  private dtInfer = 0
  private minDetectInterval = 32
  private lastHands: TrackedHand[] = []
  private onStatusChange: (() => void) | null = null
  status: CameraStatus = 'idle'
  message = '未开启摄像头，可用鼠标或触控游玩'

  setStatusListener(listener: (() => void) | null): void {
    this.onStatusChange = listener
  }

  hasActiveStream(): boolean {
    return this.stream !== null && this.stream.getVideoTracks().some((track) => track.readyState === 'live')
  }

  async start(video: HTMLVideoElement): Promise<CameraStatus> {
    if (this.status === 'tracking' || this.status === 'no-hand') return this.status
    if (this.starting) return this.starting
    const run = this.startInternal(video).finally(() => {
      if (this.starting === run) this.starting = null
    })
    this.starting = run
    return run
  }

  /** Run detection off the render loop, at most ~30Hz, only when the camera frame advances. */
  startSampling(): void {
    if (this.sampling) return
    if (!this.hasActiveStream()) return
    this.sampling = true
    this.scheduleSample()
  }

  stopSampling(): void {
    this.sampling = false
    const video = this.video
    if (video && this.frameHandle && 'cancelVideoFrameCallback' in video) {
      video.cancelVideoFrameCallback(this.frameHandle)
    } else if (this.frameHandle) {
      window.clearTimeout(this.frameHandle)
    }
    this.frameHandle = 0
  }

  private detect(now: number): void {
    if (this.workerReady) {
      void this.detectWithWorker(now)
      return
    }
    this.detectOnMain(now)
  }

  private detectOnMain(now: number): void {
    const video = this.video
    const landmarker = this.landmarker
    if (!video || !landmarker || video.readyState < 2) return
    if (video.currentTime === this.lastVideoTime) return
    if (now - this.lastDetectAt < this.minDetectInterval) return
    this.lastVideoTime = video.currentTime
    this.lastDetectAt = now

    const timestamp = this.nextTimestamp(now)
    const source = this.compactFrame(video)
    const started = performance.now()
    let result: HandLandmarkerResult
    try {
      result = landmarker.detectForVideo(source, timestamp)
    } catch {
      return
    }
    this.noteInference(performance.now() - started)
    this.applyHands(
      result.landmarks.slice(0, 2).map((landmarks, index) => ({
        landmarks,
        handedness: result.handednesses[index]?.[0]?.categoryName ?? '',
      })),
    )
  }

  private async detectWithWorker(now: number): Promise<void> {
    const video = this.video
    const worker = this.worker
    if (!video || !worker || !this.workerReady || this.workerBusy || video.readyState < 2) return
    if (video.currentTime === this.lastVideoTime) return
    if (now - this.lastDetectAt < 16) return
    this.lastVideoTime = video.currentTime
    this.lastDetectAt = now
    this.workerBusy = true
    const session = this.sessionId
    const timestamp = this.nextTimestamp(now)
    const source = this.compactFrame(video)
    try {
      const bitmap = await createImageBitmap(source)
      if (session !== this.sessionId || !this.workerReady || this.worker !== worker) {
        bitmap.close()
        this.workerBusy = false
        return
      }
      const id = ++this.workerDetectId
      worker.postMessage({ type: 'detect', id, timestamp, bitmap }, [bitmap])
    } catch {
      this.workerBusy = false
    }
  }

  private nextTimestamp(now: number): number {
    let timestamp = now
    if (timestamp <= this.lastTimestamp) timestamp = this.lastTimestamp + 1
    this.lastTimestamp = timestamp
    return timestamp
  }

  private noteInference(dtInfer: number): void {
    this.dtInfer = dtInfer
    // Keep a render frame free when inference itself is heavy.
    this.minDetectInterval = Math.min(84, Math.max(32, this.dtInfer + 12))
  }

  private applyHands(
    hands: Array<{
      landmarks: Array<{ x: number; y: number; z: number; visibility?: number; presence?: number }>
      handedness: string
    }>,
  ): void {
    const tracked: TrackedHand[] = []
    for (const hand of hands) {
      const tip = resolveBladeTip(hand.landmarks)
      if (!tip) continue
      tracked.push({
        landmarks: hand.landmarks.map((lm) => ({ x: lm.x, y: lm.y, z: lm.z })),
        tipX: tip.x,
        tipY: tip.y,
        handedness: hand.handedness,
      })
    }

    const prevStatus = this.status
    const prevMessage = this.message
    this.lastHands = tracked
    if (tracked.length === 0) {
      if (this.status === 'tracking' || this.status === 'no-hand') {
        this.status = 'no-hand'
        this.message = '未检测到手，请把手伸进画面；也可继续用鼠标或触控'
      }
    } else {
      this.status = 'tracking'
      this.message =
        tracked.length > 1 ? '双刀流：两只手的食指各自成刃' : '手势追踪中：移动食指切开水果'
    }
    this.handVersion += 1
    if (this.status !== prevStatus || this.message !== prevMessage) {
      this.notifyStatus()
    }
  }

  getLastHands(): TrackedHand[] {
    return this.lastHands
  }

  getHandVersion(): number {
    return this.handVersion
  }

  getVideo(): HTMLVideoElement | null {
    return this.video
  }

  stop(): void {
    this.sessionId += 1
    this.starting = null
    this.releaseMedia()
    this.stopWorker()
    this.closeLandmarker()
    this.lastHands = []
    this.lastVideoTime = -1
    this.handVersion += 1
    if (this.status === 'tracking' || this.status === 'no-hand' || this.status === 'starting') {
      this.status = 'idle'
      this.message = '未开启摄像头，可用鼠标或触控游玩'
      this.notifyStatus()
    }
  }

  private notifyStatus(): void {
    this.onStatusChange?.()
  }

  private closeLandmarker(): void {
    try {
      this.landmarker?.close()
    } catch {
      // Closing a failed graph should not surface to the player.
    }
    this.landmarker = null
  }

  private releaseMedia(): void {
    this.stopSampling()
    if (this.boundTrack) {
      this.boundTrack.removeEventListener('ended', this.onTrackEnded)
      this.boundTrack = null
    }
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    if (this.video) {
      this.video.srcObject = null
    }
  }

  private onTrackEnded = (): void => {
    this.sessionId += 1
    this.starting = null
    this.releaseMedia()
    this.stopWorker()
    this.closeLandmarker()
    this.lastHands = []
    this.lastVideoTime = -1
    this.handVersion += 1
    this.status = 'unavailable'
    this.message = '摄像头已断开，已切回鼠标或触控游玩'
    this.notifyStatus()
  }

  private async startInternal(video: HTMLVideoElement): Promise<CameraStatus> {
    const session = ++this.sessionId
    this.status = 'starting'
    this.message = '正在开启摄像头与手势模型…'
    this.video = video
    this.notifyStatus()

    if (!navigator.mediaDevices?.getUserMedia) {
      if (session !== this.sessionId) return this.status
      this.status = 'unavailable'
      this.message = '当前环境无法使用摄像头，可用鼠标或触控游玩'
      this.notifyStatus()
      return this.status
    }

    let stream: MediaStream
    try {
      stream = await this.openCamera()
    } catch (error) {
      if (session !== this.sessionId) return this.status
      this.status = statusFromMediaError(error)
      this.message =
        this.status === 'denied'
          ? '摄像头权限被拒绝，可用鼠标或触控游玩'
          : this.status === 'unavailable'
            ? '未找到摄像头，可用鼠标或触控游玩'
            : '摄像头开启失败，可用鼠标或触控游玩'
      this.notifyStatus()
      return this.status
    }

    if (session !== this.sessionId) {
      stream.getTracks().forEach((track) => track.stop())
      return this.status
    }

    this.stream = stream
    const videoTrack = stream.getVideoTracks()[0] ?? null
    if (videoTrack) {
      this.boundTrack = videoTrack
      videoTrack.addEventListener('ended', this.onTrackEnded)
    }

    video.srcObject = stream
    video.muted = true
    video.playsInline = true
    try {
      await video.play()
    } catch {
      // Autoplay can fail until a gesture; detection simply waits for frames.
    }

    if (session !== this.sessionId) {
      this.releaseMedia()
      return this.status
    }

    const workerStarted = await this.startWorker(session)
    if (session !== this.sessionId) {
      this.stopWorker()
      this.releaseMedia()
      return this.status
    }

    if (!workerStarted) {
      const landmarker = await this.createLandmarker()
      if (session !== this.sessionId) {
        try {
          landmarker?.close()
        } catch {
          // Ignore close failures on stale landmarker.
        }
        this.releaseMedia()
        return this.status
      }
      if (!landmarker) {
        this.releaseMedia()
        this.status = 'error'
        this.message = '手势模型加载失败，可用鼠标或触控游玩'
        this.notifyStatus()
        return this.status
      }
      this.landmarker = landmarker
    }

    this.status = 'no-hand'
    this.message = '摄像头已开启，请把手伸进画面'
    this.notifyStatus()
    this.startSampling()
    return this.status
  }

  private startWorker(session: number): Promise<boolean> {
    if (typeof Worker === 'undefined' || typeof createImageBitmap !== 'function') {
      return Promise.resolve(false)
    }
    this.stopWorker()
    return new Promise((resolve) => {
      let settled = false
      const finish = (ok: boolean) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        if (!ok) this.stopWorker()
        resolve(ok)
      }
      const timer = window.setTimeout(() => finish(false), 12000)
      try {
        const worker = new Worker(new URL('./handWorker.ts', import.meta.url), { type: 'module' })
        this.worker = worker
        worker.onmessage = (event: MessageEvent<{
          type: string
          id?: number
          hands?: Array<{
            landmarks: Array<{ x: number; y: number; z: number; visibility?: number }>
            handedness: string
          }>
        }>) => {
          if (session !== this.sessionId || this.worker !== worker) {
            finish(false)
            return
          }
          const data = event.data
          if (data.type === 'ready') {
            this.workerReady = true
            finish(true)
            return
          }
          if (data.type === 'init-failed') {
            finish(false)
            return
          }
          if (data.type === 'result') {
            this.workerBusy = false
            if (data.id !== this.workerDetectId) return
            this.applyHands(data.hands ?? [])
          }
        }
        worker.onmessageerror = () => {
          this.workerBusy = false
        }
        worker.onerror = () => {
          this.workerBusy = false
          if (session !== this.sessionId) {
            finish(false)
            return
          }
          if (!this.workerReady) {
            finish(false)
            return
          }
          this.stopWorker()
          void this.createLandmarker().then((landmarker) => {
            if (session !== this.sessionId) {
              try {
                landmarker?.close()
              } catch {
                // Ignore close errors on stale landmarker.
              }
              return
            }
            if (landmarker) {
              if (!this.landmarker) this.landmarker = landmarker
              return
            }
            this.releaseMedia()
            this.lastHands = []
            this.handVersion += 1
            this.status = 'error'
            this.message = '手势追踪意外中断，已切回鼠标或触控游玩'
            this.notifyStatus()
          })
        }
        worker.postMessage({
          type: 'init',
          wasmSources: WASM_SOURCES.map((source) => new URL(source, window.location.href).href),
          modelSources: MODEL_SOURCES.map((source) => new URL(source, window.location.href).href),
        })
      } catch {
        finish(false)
      }
    })
  }

  private stopWorker(): void {
    this.workerReady = false
    this.workerBusy = false
    if (!this.worker) return
    try {
      this.worker.postMessage({ type: 'close' })
    } catch {
      // The worker may already be gone.
    }
    this.worker.terminate()
    this.worker = null
  }

  private scheduleSample(): void {
    if (!this.sampling) return
    const video = this.video
    const run = (now: number) => {
      if (!this.sampling) return
      this.detect(now)
      this.scheduleSample()
    }
    if (video && 'requestVideoFrameCallback' in video) {
      this.frameHandle = video.requestVideoFrameCallback((now) => run(now))
      return
    }
    this.frameHandle = window.setTimeout(() => run(performance.now()), 33)
  }

  private compactFrame(video: HTMLVideoElement): HTMLCanvasElement | HTMLVideoElement {
    const vw = video.videoWidth
    const vh = video.videoHeight
    if (!vw || !vh) return video
    const maxDim = 320
    const scale = Math.min(1, maxDim / Math.max(vw, vh))
    const width = Math.max(2, Math.round(vw * scale))
    const height = Math.max(2, Math.round(vh * scale))
    if (!this.detectCanvas) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      this.detectCanvas = canvas
      this.detectCtx = canvas.getContext('2d', { alpha: false })
    } else if (this.detectCanvas.width !== width || this.detectCanvas.height !== height) {
      this.detectCanvas.width = width
      this.detectCanvas.height = height
    }
    const ctx = this.detectCtx
    if (!ctx || !this.detectCanvas) return video
    ctx.drawImage(video, 0, 0, width, height)
    return this.detectCanvas
  }

  private async openCamera(): Promise<MediaStream> {
    const attempts: Array<MediaTrackConstraints | boolean> = [
      {
        facingMode: { ideal: 'user' },
        width: { ideal: 480 },
        height: { ideal: 360 },
        frameRate: { ideal: 60, min: 30 },
      },
      {
        facingMode: { ideal: 'user' },
        width: { ideal: 320 },
        height: { ideal: 240 },
        frameRate: { ideal: 60, min: 30 },
      },
      {
        facingMode: { ideal: 'user' },
        width: { ideal: 480 },
        height: { ideal: 360 },
        frameRate: { ideal: 30 },
      },
      true,
    ]
    let lastError: unknown = null
    for (let i = 0; i < attempts.length; i++) {
      const video = attempts[i]
      if (video === undefined) continue
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: false, video })
      } catch (error) {
        lastError = error
        const name = error instanceof DOMException ? error.name : ''
        if (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'SecurityError' ||
          name === 'NotFoundError' ||
          name === 'DevicesNotFoundError'
        ) {
          throw error
        }
        if (
          name !== 'OverconstrainedError' &&
          name !== 'ConstraintNotSatisfiedError' &&
          i === attempts.length - 1
        ) {
          throw error
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('camera unavailable')
  }

  private async createLandmarker(): Promise<HandLandmarker | null> {
    for (const wasm of WASM_SOURCES) {
      let vision: VisionFileset
      try {
        vision = await FilesetResolver.forVisionTasks(wasm)
      } catch {
        continue
      }
      for (const model of MODEL_SOURCES) {
        for (const delegate of ['GPU', 'CPU'] as const) {
          try {
            return await HandLandmarker.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: model,
                delegate,
              },
              runningMode: 'VIDEO',
              numHands: 2,
              minHandDetectionConfidence: 0.35,
              minHandPresenceConfidence: 0.3,
              minTrackingConfidence: 0.22,
            })
          } catch {
            // Try the next delegate, model mirror, or WASM source.
          }
        }
      }
    }
    return null
  }
}
