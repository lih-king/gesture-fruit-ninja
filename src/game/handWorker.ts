import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision'

interface InitMessage {
  type: 'init'
  wasmSources: string[]
  modelSources: string[]
}

interface DetectMessage {
  type: 'detect'
  id: number
  timestamp: number
  bitmap: ImageBitmap
}

interface CloseMessage {
  type: 'close'
}

type WorkerRequest = InitMessage | DetectMessage | CloseMessage

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage: (message: unknown) => void
}

let landmarker: HandLandmarker | null = null

async function createLandmarker(wasmSources: string[], modelSources: string[]): Promise<HandLandmarker | null> {
  for (const wasm of wasmSources) {
    let vision
    try {
      // Module workers need the ES module WASM loader.
      vision = await FilesetResolver.forVisionTasks(wasm, true)
    } catch {
      continue
    }
    for (const model of modelSources) {
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          return await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: model,
              delegate,
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.2,
            minHandPresenceConfidence: 0.2,
            minTrackingConfidence: 0.18,
          })
        } catch {
          // Try the next delegate, model mirror, or WASM source.
        }
      }
    }
  }
  return null
}

workerScope.onmessage = (event) => {
  const message = event.data
  if (message.type === 'init') {
    void createLandmarker(message.wasmSources, message.modelSources).then((created) => {
      landmarker = created
      workerScope.postMessage(created ? { type: 'ready' } : { type: 'init-failed' })
    })
    return
  }

  if (message.type === 'close') {
    try {
      landmarker?.close()
    } catch {
      // Closing a failed graph should stay silent.
    }
    landmarker = null
    return
  }

  if (message.type !== 'detect') return
  const bitmap = message.bitmap
  if (!landmarker) {
    bitmap.close()
    workerScope.postMessage({ type: 'result', id: message.id, landmarks: null })
    return
  }

  let result: HandLandmarkerResult | null = null
  try {
    result = landmarker.detectForVideo(bitmap, message.timestamp)
  } catch {
    result = null
  }
  bitmap.close()
  const hands = (result?.landmarks ?? []).slice(0, 2).map((hand, index) => ({
    landmarks: hand.map((lm) => ({ x: lm.x, y: lm.y, z: lm.z, visibility: lm.visibility })),
    handedness: result?.handednesses?.[index]?.[0]?.categoryName ?? '',
  }))
  workerScope.postMessage({
    type: 'result',
    id: message.id,
    hands,
  })
}
