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

export class HandTracker {
  private landmarker: HandLandmarker | null = null
  private stream: MediaStream | null = null
  private video: HTMLVideoElement | null = null
  private lastVideoTime = -1
  private lastTimestamp = 0
  private starting: Promise<CameraStatus> | null = null
  status: CameraStatus = 'idle'
  message = '未开启摄像头，可用鼠标或触控游玩'

  async start(video: HTMLVideoElement): Promise<CameraStatus> {
    if (this.status === 'tracking' || this.status === 'no-hand') return this.status
    if (this.starting) return this.starting
    this.starting = this.startInternal(video).finally(() => {
      this.starting = null
    })
    return this.starting
  }

  detect(now: number): { fresh: boolean; hand: TrackedHand | null } {
    const video = this.video
    const landmarker = this.landmarker
    if (!video || !landmarker || video.readyState < 2) return { fresh: false, hand: this.lastHand }
    if (video.currentTime === this.lastVideoTime) return { fresh: false, hand: this.lastHand }
    this.lastVideoTime = video.currentTime

    let timestamp = now
    if (timestamp <= this.lastTimestamp) timestamp = this.lastTimestamp + 1
    this.lastTimestamp = timestamp

    let result: HandLandmarkerResult
    try {
      result = landmarker.detectForVideo(video, timestamp)
    } catch {
      return { fresh: false, hand: this.lastHand }
    }

    const hand = result.landmarks[0]
    if (!hand || hand.length < 9) {
      this.lastHand = null
      if (this.status === 'tracking' || this.status === 'no-hand') {
        this.status = 'no-hand'
        this.message = '未检测到手，请把手伸进画面；也可继续用鼠标或触控'
      }
      return { fresh: true, hand: null }
    }

    const tip = hand[8]
    if (!tip) {
      this.lastHand = null
      return { fresh: true, hand: null }
    }

    this.status = 'tracking'
    this.message = '手势追踪中：移动食指切开水果'
    this.lastHand = {
      landmarks: hand.map((lm) => ({ x: lm.x, y: lm.y, z: lm.z })),
      tipX: tip.x,
      tipY: tip.y,
    }
    return { fresh: true, hand: this.lastHand }
  }

  getLastHand(): TrackedHand | null {
    return this.lastHand
  }

  getVideo(): HTMLVideoElement | null {
    return this.video
  }

  stop(): void {
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    if (this.video) {
      this.video.srcObject = null
    }
    try {
      this.landmarker?.close()
    } catch {
      // Closing a failed graph should not surface to the player.
    }
    this.landmarker = null
    this.lastHand = null
    this.lastVideoTime = -1
    if (this.status === 'tracking' || this.status === 'no-hand' || this.status === 'starting') {
      this.status = 'idle'
      this.message = '未开启摄像头，可用鼠标或触控游玩'
    }
  }

  private lastHand: TrackedHand | null = null

  private async startInternal(video: HTMLVideoElement): Promise<CameraStatus> {
    this.status = 'starting'
    this.message = '正在开启摄像头与手势模型…'
    this.video = video

    if (!navigator.mediaDevices?.getUserMedia) {
      this.status = 'unavailable'
      this.message = '当前环境无法使用摄像头，可用鼠标或触控游玩'
      return this.status
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      })
    } catch (error) {
      this.status = statusFromMediaError(error)
      this.message =
        this.status === 'denied'
          ? '摄像头权限被拒绝，可用鼠标或触控游玩'
          : this.status === 'unavailable'
            ? '未找到摄像头，可用鼠标或触控游玩'
            : '摄像头开启失败，可用鼠标或触控游玩'
      return this.status
    }

    video.srcObject = this.stream
    video.muted = true
    video.playsInline = true
    try {
      await video.play()
    } catch {
      // Autoplay can fail until a gesture; detection simply waits for frames.
    }

    const landmarker = await this.createLandmarker()
    if (!landmarker) {
      this.status = 'error'
      this.message = '手势模型加载失败，可用鼠标或触控游玩'
      return this.status
    }
    this.landmarker = landmarker
    this.status = 'no-hand'
    this.message = '摄像头已开启，请把手伸进画面'
    return this.status
  }

  private async createLandmarker(): Promise<HandLandmarker | null> {
    for (const wasm of WASM_SOURCES) {
      let vision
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
              numHands: 1,
              minHandDetectionConfidence: 0.35,
              minHandPresenceConfidence: 0.35,
              minTrackingConfidence: 0.35,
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
