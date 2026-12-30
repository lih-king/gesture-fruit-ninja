export type GameMode = 'classic' | 'frenzy'

export type Screen = 'menu' | 'playing' | 'paused' | 'over'

export type FruitKind =
  | 'watermelon'
  | 'orange'
  | 'apple'
  | 'pineapple'
  | 'strawberry'
  | 'kiwi'

export type CameraStatus =
  | 'idle'
  | 'starting'
  | 'tracking'
  | 'no-hand'
  | 'denied'
  | 'unavailable'
  | 'error'

export interface HudState {
  screen: Screen
  mode: GameMode
  score: number
  bestClassic: number
  bestFrenzy: number
  lives: number
  timeLeft: number
  comboText: string | null
  comboKey: number
  cameraStatus: CameraStatus
  cameraMessage: string
  notice: string | null
  noticeKey: number
  pip: boolean
  muted: boolean
  overReason: string
  flash: number
  fruitsSliced: number
  maxCombo: number
  newBest: boolean
}

export interface Point {
  x: number
  y: number
}

export interface BladeSample {
  x: number
  y: number
  vx: number
  vy: number
  speed: number
  predicted: boolean
}
