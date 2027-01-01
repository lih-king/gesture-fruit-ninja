export type GameMode = 'classic' | 'frenzy'

export type Sensitivity = 'standard' | 'high'

export type RankId = 'S+' | 'S' | 'A' | 'B'

export type Screen = 'menu' | 'playing' | 'paused' | 'over'

export type FruitKind =
  | 'watermelon'
  | 'orange'
  | 'apple'
  | 'pineapple'
  | 'strawberry'
  | 'kiwi'
  | 'goldenApple'
  | 'freezeBanana'
  | 'pomegranate'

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
  combo: number
  sensitivity: Sensitivity
  dualBlade: boolean
  goldLeft: number
  freezeLeft: number
  eggsTriggered: number
  rank: RankId
  rankTitle: string
  cameraStatus: CameraStatus
  cameraMessage: string
  notice: string | null
  noticeKey: number
  pip: boolean
  muted: boolean
  overReason: string
  fruitsSliced: number
  maxCombo: number
  newBest: boolean
}
