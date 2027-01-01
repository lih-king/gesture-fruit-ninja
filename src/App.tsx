import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FruitGame } from './game/engine'
import type { CameraStatus, HudState } from './game/types'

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
  combo: 0,
  sensitivity: 'standard',
  dualBlade: false,
  goldLeft: 0,
  freezeLeft: 0,
  eggsTriggered: 0,
  rank: 'B',
  rankTitle: '见习',
  cameraStatus: 'idle',
  cameraMessage: '未开启摄像头，可用鼠标或触控游玩',
  notice: null,
  noticeKey: 0,
  pip: false,
  muted: false,
  overReason: '',
  fruitsSliced: 0,
  maxCombo: 0,
  newBest: false,
}

const OVER_GUARD_MS = 350

function formatTime(seconds: number): string {
  return `${Math.max(0, Math.ceil(seconds))}`
}

function cameraLive(status: CameraStatus): boolean {
  return status === 'tracking' || status === 'no-hand'
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function isPanelButtonFocused(): boolean {
  const active = document.activeElement
  return active instanceof HTMLButtonElement && Boolean(active.closest('.panel'))
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

function CameraIcon() {
  return (
    <Icon>
      <path d="M4 8.5h3.2l1.3-2h7l1.3 2H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z" />
      <circle cx="12" cy="13.5" r="3.2" />
    </Icon>
  )
}

function SoundIcon() {
  return (
    <Icon>
      <path d="M4.5 10v4h3.2L12 17.5v-11L7.7 10H4.5Z" />
      <path d="M15.2 9.2a4 4 0 0 1 0 5.6" />
      <path d="M17.6 7a7 7 0 0 1 0 10" />
    </Icon>
  )
}

function MuteIcon() {
  return (
    <Icon>
      <path d="M4.5 10v4h3.2L12 17.5v-11L7.7 10H4.5Z" />
      <path d="m16 10 4 4" />
      <path d="m20 10-4 4" />
    </Icon>
  )
}

function PauseIcon() {
  return (
    <Icon>
      <path d="M8 6.5v11" />
      <path d="M16 6.5v11" />
    </Icon>
  )
}

function PlayIcon() {
  return (
    <Icon>
      <path d="M8.5 6.8v10.4L17.2 12 8.5 6.8Z" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pipRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const gameRef = useRef<FruitGame | null>(null)
  const [hud, setHud] = useState<HudState>(INITIAL_HUD)
  const [overUnlocked, setOverUnlocked] = useState(false)
  const overUnlockedRef = useRef(false)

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

  useEffect(() => {
    if (hud.screen !== 'over') return
    overUnlockedRef.current = false
    const timer = window.setTimeout(() => {
      overUnlockedRef.current = true
      setOverUnlocked(true)
    }, OVER_GUARD_MS)
    return () => {
      window.clearTimeout(timer)
      overUnlockedRef.current = false
      setOverUnlocked(false)
    }
  }, [hud.screen])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditableTarget(event.target)) return

      const key = event.key
      const lower = key.toLowerCase()
      const game = gameRef.current
      if (!game) return

      if (key === 'Escape') {
        if (hud.screen === 'playing' || hud.screen === 'paused') {
          event.preventDefault()
          game.togglePause()
        }
        return
      }

      if (lower === 'p') {
        if (hud.screen === 'playing' || hud.screen === 'paused') {
          event.preventDefault()
          game.togglePause()
        }
        return
      }

      if (key === ' ') {
        if (hud.screen === 'playing') {
          event.preventDefault()
          game.togglePause()
        } else if (hud.screen === 'paused' && !isPanelButtonFocused()) {
          event.preventDefault()
          game.togglePause()
        } else if (hud.screen === 'over' && overUnlockedRef.current && !isPanelButtonFocused()) {
          event.preventDefault()
          game.startMode(hud.mode)
        }
        return
      }

      if (key === 'Enter') {
        if (hud.screen === 'over' && overUnlockedRef.current && !isPanelButtonFocused()) {
          event.preventDefault()
          game.startMode(hud.mode)
        }
        return
      }

      if (lower === 'r') {
        if (hud.screen === 'playing' || hud.screen === 'paused') {
          event.preventDefault()
          game.startMode(hud.mode)
        } else if (hud.screen === 'over' && overUnlockedRef.current) {
          event.preventDefault()
          game.startMode(hud.mode)
        }
        return
      }

      if (lower === 'm') {
        event.preventDefault()
        game.toggleMute()
        return
      }

      if (lower === 'c') {
        event.preventDefault()
        if (hud.screen === 'menu') game.toggleGestureCamera()
        else game.togglePip()
        return
      }

      if (hud.screen === 'menu') {
        if (key === '1') {
          event.preventDefault()
          game.startMode('classic')
        } else if (key === '2') {
          event.preventDefault()
          game.startMode('frenzy')
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hud.screen, hud.mode])

  const best = hud.mode === 'frenzy' ? hud.bestFrenzy : hud.bestClassic
  const inRound = hud.screen === 'playing' || hud.screen === 'paused' || hud.screen === 'over'
  const cameraOn = cameraLive(hud.cameraStatus)
  const cameraStarting = hud.cameraStatus === 'starting'
  const cameraLabel = cameraStarting
    ? '正在开启摄像头…'
    : cameraOn
      ? '摄像头手势 · 已开启'
      : '摄像头手势 · 一键开启'
  const heat = Math.min(1, hud.combo / 6)
  const highSense = hud.sensitivity === 'high'
  const overActionsDisabled = hud.screen === 'over' && !overUnlocked

  return (
    <div
      className={`app ${hud.pip ? 'pip-open' : ''} screen-${hud.screen} ${hud.goldLeft > 0 ? 'gold-fever' : ''} ${hud.freezeLeft > 0 ? 'ice-slow' : ''}`}
    >
      <canvas ref={canvasRef} className="game-canvas" aria-label="手势切水果游戏画布" />
      <video ref={videoRef} className="hidden-video" playsInline muted autoPlay />
      <div className="lantern-vignette" aria-hidden="true" />
      <div className="lantern lantern-left" aria-hidden="true" />
      <div className="lantern lantern-right" aria-hidden="true" />

      {inRound ? (
        <header className="hud">
          <div className="hud-left">
            <div className="score-block">
              <div className="pill score-pill">
                <span className="fruit-mark" aria-hidden="true">
                  刃
                </span>
                <span className="pill-kicker">得分</span>
                <strong>{hud.score}</strong>
              </div>
              <div className="heat-bar" aria-label={`连切 ${hud.combo}`}>
                <span className="heat-label">{hud.combo >= 2 ? `${hud.combo} 连` : '连切'}</span>
                <span className="heat-track">
                  <span className="heat-fill" style={{ width: `${Math.max(8, heat * 100)}%` }} />
                </span>
              </div>
            </div>
            <div className="pill best-pill">最高 {best}</div>
          </div>

          <div className="hud-right">
            {hud.mode === 'classic' ? (
              <div className="pill lives-pill" aria-label={`剩余生命 ${hud.lives}`}>
                {Array.from({ length: 3 }, (_, index) => (
                  <span key={index} className={index < hud.lives ? 'heart on' : 'heart'}>
                    {index < hud.lives ? '♥' : '♡'}
                  </span>
                ))}
              </div>
            ) : (
              <div className={`pill timer-pill ${hud.timeLeft <= 10 ? 'urgent' : ''}`}>
                <strong>{formatTime(hud.timeLeft)}</strong>
                <small>秒</small>
              </div>
            )}
            <div className="icon-row">
              <button
                type="button"
                className={`icon-btn ${hud.pip ? 'on' : ''}`}
                onClick={() => gameRef.current?.togglePip()}
                disabled={cameraStarting}
                aria-busy={cameraStarting}
                aria-pressed={hud.pip}
                aria-label="摄像头小窗 + 21 点骨骼线 (C)"
                title="摄像头小窗 + 21 点骨骼线 (C)"
              >
                <CameraIcon />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => gameRef.current?.toggleMute()}
                aria-pressed={hud.muted}
                aria-label={hud.muted ? '取消静音 (M)' : '静音 (M)'}
                title={hud.muted ? '取消静音 (M)' : '静音 (M)'}
              >
                {hud.muted ? <MuteIcon /> : <SoundIcon />}
              </button>
              {hud.screen !== 'over' ? (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => gameRef.current?.togglePause()}
                  aria-label={hud.screen === 'paused' ? '继续 (Esc / P)' : '暂停 (Esc / P)'}
                  title={hud.screen === 'paused' ? '继续 (Esc / P)' : '暂停 / 菜单 (Esc / P)'}
                >
                  {hud.screen === 'paused' ? <PlayIcon /> : <PauseIcon />}
                </button>
              ) : null}
            </div>
          </div>
        </header>
      ) : (
        <header className="hud menu-hud">
          <div className="hud-right">
            <button
              type="button"
              className="icon-btn"
              onClick={() => gameRef.current?.toggleMute()}
              aria-pressed={hud.muted}
              aria-label={hud.muted ? '取消静音 (M)' : '静音 (M)'}
              title={hud.muted ? '取消静音 (M)' : '静音 (M)'}
            >
              {hud.muted ? <MuteIcon /> : <SoundIcon />}
            </button>
          </div>
        </header>
      )}

      {hud.goldLeft > 0 || hud.freezeLeft > 0 || hud.dualBlade ? (
        <div className="buff-row">
          {hud.dualBlade ? <span className="buff-chip dual">双刀流</span> : null}
          {hud.goldLeft > 0 ? <span className="buff-chip gold">黄金狂热 {hud.goldLeft}s</span> : null}
          {hud.freezeLeft > 0 ? <span className="buff-chip ice">寒冰慢放 {hud.freezeLeft}s</span> : null}
        </div>
      ) : null}

      {hud.comboText && hud.screen === 'playing' ? (
        <div key={`combo-${hud.comboKey}`} className="combo-callout">
          {hud.comboText}
        </div>
      ) : null}

      {hud.notice ? (
        <div key={`toast-${hud.noticeKey}`} className="toast" role="status" aria-live="polite">
          {hud.notice}
        </div>
      ) : null}

      <div className={`pip-wrap ${hud.pip ? 'visible' : ''}`}>
        <div className="pip-frame">
          <span
            className={`live-dot ${hud.cameraStatus === 'tracking' ? 'hot' : cameraOn || cameraStarting ? 'warm' : ''}`}
          />
          <canvas ref={pipRef} className="pip-canvas" aria-label="摄像头手势镜像预览" />
        </div>
        <div className="pip-caption">镜像预览 · 识别区</div>
      </div>

      {hud.screen === 'menu' ? (
        <section className="panel menu-panel" role="dialog" aria-modal="true" aria-labelledby="menu-title">
          <div className="title-emblem">
            <p className="eyebrow">夜之果切道场</p>
            <div className="crest" aria-hidden="true">
              <span className="crest-ring" />
              <span className="emblem-seal">切</span>
            </div>
            <h1 id="menu-title">手势切水果</h1>
            <p className="lead">食指即刃，双刀亦可 · 一挥成切</p>
          </div>

          <div className="mode-grid">
            <button type="button" className="mode-card classic" onClick={() => gameRef.current?.startMode('classic')}>
              <span className="mode-copy">
                <strong>经典模式 · 3 命挑战</strong>
                <span>三颗心，躲开炸弹，切开飞来的水果</span>
              </span>
              <em className="best-badge">最高 {hud.bestClassic}</em>
            </button>
            <button type="button" className="mode-card frenzy" onClick={() => gameRef.current?.startMode('frenzy')}>
              <span className="mode-copy">
                <strong>60 秒狂欢 · 无炸弹刷分</strong>
                <span>限时连切，没有炸弹，尽情刷分</span>
              </span>
              <em className="best-badge">最高 {hud.bestFrenzy}</em>
            </button>
          </div>

          <div className="sense-toggle" role="group" aria-label="手势灵敏度">
            <span className="sense-label">手势灵敏度</span>
            <button
              type="button"
              className={`sense-btn ${highSense ? '' : 'on'}`}
              onClick={() => gameRef.current?.setSensitivity('standard')}
              aria-pressed={!highSense}
            >
              标准
            </button>
            <button
              type="button"
              className={`sense-btn ${highSense ? 'on' : ''}`}
              onClick={() => gameRef.current?.setSensitivity('high')}
              aria-pressed={highSense}
            >
              高灵敏
            </button>
          </div>

          <button
            type="button"
            className={`webcam-badge ${cameraOn ? 'on' : ''}`}
            onClick={() => gameRef.current?.toggleGestureCamera()}
            disabled={cameraStarting}
            aria-busy={cameraStarting}
            aria-pressed={cameraOn}
          >
            <span
              className={`badge-dot ${hud.cameraStatus === 'tracking' ? 'hot' : cameraOn || cameraStarting ? 'warm' : ''}`}
            />
            <span>{cameraLabel}</span>
          </button>
          <p className="camera-note">{hud.cameraMessage}</p>

          <ul className="howto">
            <li>伸出食指挥动切开水果；双手入镜自动双刀流</li>
            <li>黄金苹果、寒冰香蕉与秘传石榴会触发彩蛋</li>
            <li>没有摄像头时，用鼠标拖动或手指滑动</li>
          </ul>
        </section>
      ) : null}

      {hud.screen === 'paused' ? (
        <section className="panel pause-panel" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <p className="eyebrow">稍作歇息</p>
          <h2 id="pause-title">已暂停</h2>
          <p className="lead">道场灯还亮着，随时可以继续挥刀。</p>

          <div className="sense-toggle" role="group" aria-label="手势灵敏度">
            <span className="sense-label">手势灵敏度</span>
            <button
              type="button"
              className={`sense-btn ${highSense ? '' : 'on'}`}
              onClick={() => gameRef.current?.setSensitivity('standard')}
              aria-pressed={!highSense}
            >
              标准
            </button>
            <button
              type="button"
              className={`sense-btn ${highSense ? 'on' : ''}`}
              onClick={() => gameRef.current?.setSensitivity('high')}
              aria-pressed={highSense}
            >
              高灵敏
            </button>
          </div>

          <button
            type="button"
            className={`webcam-badge ${cameraOn ? 'on' : ''}`}
            onClick={() => gameRef.current?.toggleGestureCamera()}
            disabled={cameraStarting}
            aria-busy={cameraStarting}
            aria-pressed={cameraOn}
          >
            <span
              className={`badge-dot ${hud.cameraStatus === 'tracking' ? 'hot' : cameraOn || cameraStarting ? 'warm' : ''}`}
            />
            <span>{cameraLabel}</span>
          </button>
          <p className="camera-note">{hud.cameraMessage}</p>

          <div className="over-actions">
            <button type="button" className="primary" onClick={() => gameRef.current?.togglePause()}>
              继续
            </button>
            <button type="button" className="ghost" onClick={() => gameRef.current?.startMode(hud.mode)}>
              重新开始
            </button>
            <button type="button" className="ghost" onClick={() => gameRef.current?.backToMenu()}>
              返回菜单
            </button>
          </div>
        </section>
      ) : null}

      {hud.screen === 'over' ? (
        <section className="panel scorecard" role="dialog" aria-modal="true" aria-labelledby="over-title">
          {hud.newBest ? <div className="best-ribbon">新纪录</div> : null}
          <p className="eyebrow">
            {hud.overReason === '时间到' ? '时间到' : hud.mode === 'frenzy' ? '狂欢结束' : '挑战结束'}
          </p>
          <div className={`rank-badge rank-${hud.rank.replace('+', 'plus')}`}>
            <strong>{hud.rank}</strong>
            <span>{hud.rankTitle}</span>
          </div>
          <h2 id="over-title">{hud.overReason || '本局结束'}</h2>
          <p className="final-label">最终得分</p>
          <p className="final-score">{hud.score}</p>
          <dl className="stat-grid">
            <div>
              <dt>切开水果</dt>
              <dd>{hud.fruitsSliced}</dd>
            </div>
            <div>
              <dt>最高连切</dt>
              <dd>{hud.maxCombo}</dd>
            </div>
            <div>
              <dt>彩蛋触发</dt>
              <dd>{hud.eggsTriggered}</dd>
            </div>
            <div>
              <dt>个人最高</dt>
              <dd>{best}</dd>
            </div>
          </dl>
          <div className="over-actions">
            <button
              type="button"
              className="primary"
              disabled={overActionsDisabled}
              onClick={() => gameRef.current?.startMode(hud.mode)}
            >
              再来一局
            </button>
            <button
              type="button"
              className="ghost"
              disabled={overActionsDisabled}
              onClick={() => gameRef.current?.backToMenu()}
            >
              切换模式
            </button>
          </div>
        </section>
      ) : null}
    </div>
  )
}
