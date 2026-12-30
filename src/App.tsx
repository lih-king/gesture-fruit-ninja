import { useEffect, useRef, useState } from 'react'
import { FruitGame } from './game/engine'
import type { HudState } from './game/types'

const INITIAL_HUD: HudState = {
  screen: 'menu',
  mode: 'classic',
  score: 0,
  bestClassic: 0,
  bestFrenzy: 0,
  lives: 3,
  timeLeft: 60,
  comboText: null,
  comboKey: 0,
  cameraStatus: 'idle',
  cameraMessage: '未开启摄像头，可用鼠标或触控游玩',
  pip: false,
  muted: false,
  overReason: '',
  flash: 0,
}

function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds))
  return `${whole}`
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pipRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const gameRef = useRef<FruitGame | null>(null)
  const [hud, setHud] = useState<HudState>(INITIAL_HUD)

  useEffect(() => {
    const canvas = canvasRef.current
    const pip = pipRef.current
    const video = videoRef.current
    if (!canvas || !pip || !video) return
    const game = new FruitGame(canvas, pip, video, setHud)
    gameRef.current = game
    game.start()
    return () => {
      game.destroy()
      gameRef.current = null
    }
  }, [])

  const best = hud.mode === 'frenzy' ? hud.bestFrenzy : hud.bestClassic
  const playing = hud.screen === 'playing'

  return (
    <div className={`app ${hud.pip ? 'pip-open' : ''}`}>
      <canvas ref={canvasRef} className="game-canvas" />
      <video ref={videoRef} className="hidden-video" playsInline muted autoPlay />

      <header className="hud">
        <div className="hud-left">
          {playing || hud.screen === 'over' ? (
            <>
              <div className="score-block">
                <span className="label">分数</span>
                <strong>{hud.score}</strong>
              </div>
              <div className="meta-block">
                <span>最高 {best}</span>
                {hud.mode === 'classic' ? (
                  <span className="lives" aria-label={`剩余生命 ${hud.lives}`}>
                    {'♥'.repeat(Math.max(0, hud.lives))}
                    {'♡'.repeat(Math.max(0, 3 - hud.lives))}
                  </span>
                ) : (
                  <span className="timer">{formatTime(hud.timeLeft)} 秒</span>
                )}
              </div>
            </>
          ) : (
            <div className="brand-mini">手势切水果</div>
          )}
        </div>

        <div className="hud-right">
          <button
            type="button"
            className="chip"
            onClick={() => gameRef.current?.toggleMute()}
            aria-pressed={hud.muted}
          >
            {hud.muted ? '音效' : '静音'}
          </button>
          <button
            type="button"
            className={`chip chip-wide ${hud.pip ? 'on' : ''}`}
            onClick={() => gameRef.current?.togglePip()}
            aria-pressed={hud.pip}
          >
            摄像头小窗 + 21 点骨骼线
          </button>
        </div>
      </header>

      {hud.comboText ? (
        <div key={hud.comboKey} className="combo-callout">
          {hud.comboText}
        </div>
      ) : null}

      <div className={`pip-wrap ${hud.pip ? 'visible' : ''}`}>
        <canvas ref={pipRef} className="pip-canvas" />
        <div className="pip-caption">镜像预览</div>
      </div>

      {hud.screen === 'menu' ? (
        <section className="panel menu-panel">
          <p className="eyebrow">道场夜切</p>
          <h1>手势切水果</h1>
          <p className="lead">挥动食指、拖动鼠标，或用手指滑动，切开飞舞的水果。</p>
          <div className="mode-grid">
            <button type="button" className="mode-card" onClick={() => gameRef.current?.startMode('classic')}>
              <strong>经典模式</strong>
              <span>3 条命 · 炸弹即败 · 难度渐升</span>
              <em>最高 {hud.bestClassic}</em>
            </button>
            <button type="button" className="mode-card frenzy" onClick={() => gameRef.current?.startMode('frenzy')}>
              <strong>60 秒狂欢模式</strong>
              <span>限时狂切 · 无炸弹 · 连击加倍</span>
              <em>最高 {hud.bestFrenzy}</em>
            </button>
          </div>
          <button type="button" className="ghost" onClick={() => void gameRef.current?.enableCamera()}>
            {hud.cameraStatus === 'starting' ? '正在开启手势…' : '开启摄像头手势'}
          </button>
          <p className="hint">{hud.cameraMessage}</p>
        </section>
      ) : null}

      {hud.screen === 'over' ? (
        <section className="panel over-panel">
          <p className="eyebrow">{hud.mode === 'classic' ? '经典模式' : '60 秒狂欢模式'}</p>
          <h2>{hud.overReason}</h2>
          <p className="final-score">{hud.score}</p>
          <p className="hint">最高分 {best}</p>
          <div className="over-actions">
            <button type="button" className="primary" onClick={() => gameRef.current?.startMode(hud.mode)}>
              再来一局
            </button>
            <button type="button" className="ghost" onClick={() => gameRef.current?.backToMenu()}>
              返回菜单
            </button>
          </div>
        </section>
      ) : null}

      {playing ? <p className="status-line">{hud.cameraMessage}</p> : null}
    </div>
  )
}
