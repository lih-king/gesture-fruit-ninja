import type { FruitKind } from './types'

export const FRUIT_KINDS: FruitKind[] = [
  'watermelon',
  'orange',
  'apple',
  'pineapple',
  'strawberry',
  'kiwi',
]

export const SPECIAL_FRUIT_KINDS: FruitKind[] = ['goldenApple', 'freezeBanana', 'pomegranate']

export const ALL_FRUIT_KINDS: FruitKind[] = [...FRUIT_KINDS, ...SPECIAL_FRUIT_KINDS]

export const FRUIT_JUICE: Record<FruitKind, string> = {
  watermelon: '#ef3b4c',
  orange: '#ff9a1f',
  apple: '#ffe7a8',
  pineapple: '#ffe08a',
  strawberry: '#ff4d6a',
  kiwi: '#b7e36c',
  goldenApple: '#ffd56a',
  freezeBanana: '#9fe7ff',
  pomegranate: '#ff4d6d',
}

export const FRUIT_SCALE: Record<FruitKind, number> = {
  watermelon: 1.16,
  orange: 0.94,
  apple: 0.96,
  pineapple: 1.02,
  strawberry: 0.84,
  kiwi: 0.9,
  goldenApple: 0.98,
  freezeBanana: 1.05,
  pomegranate: 1.08,
}

function specular(ctx: CanvasRenderingContext2D, r: number, x = -0.32, y = -0.38): void {
  const g = ctx.createRadialGradient(r * x, r * y, r * 0.02, r * x, r * y, r * 0.42)
  g.addColorStop(0, 'rgba(255,255,255,0.72)')
  g.addColorStop(0.45, 'rgba(255,255,255,0.16)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.ellipse(r * x, r * y, r * 0.34, r * 0.2, -0.6, 0, Math.PI * 2)
  ctx.fill()
}

function shadeSphere(ctx: CanvasRenderingContext2D, r: number, inner: string, outer: string): void {
  const g = ctx.createRadialGradient(-r * 0.28, -r * 0.32, r * 0.08, 0, 0, r)
  g.addColorStop(0, inner)
  g.addColorStop(0.62, outer)
  g.addColorStop(1, '#1a0c08')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
}

export function drawFruitBody(ctx: CanvasRenderingContext2D, kind: FruitKind, r: number): void {
  ctx.save()
  switch (kind) {
    case 'watermelon':
      drawWatermelon(ctx, r)
      break
    case 'orange':
      drawOrange(ctx, r)
      break
    case 'apple':
      drawApple(ctx, r)
      break
    case 'pineapple':
      drawPineapple(ctx, r)
      break
    case 'strawberry':
      drawStrawberry(ctx, r)
      break
    case 'kiwi':
      drawKiwi(ctx, r)
      break
    case 'goldenApple':
      drawGoldenApple(ctx, r)
      break
    case 'freezeBanana':
      drawFreezeBanana(ctx, r)
      break
    case 'pomegranate':
      drawPomegranate(ctx, r)
      break
  }
  ctx.restore()
}


function drawWatermelon(ctx: CanvasRenderingContext2D, r: number): void {
  shadeSphere(ctx, r, '#49c45c', '#157433')
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.clip()
  ctx.strokeStyle = 'rgba(8, 72, 28, 0.72)'
  ctx.lineWidth = r * 0.13
  ctx.lineCap = 'round'
  for (let i = -2; i <= 2; i++) {
    const x = i * r * 0.32
    ctx.beginPath()
    ctx.moveTo(x, -r)
    ctx.quadraticCurveTo(x + r * 0.16, 0, x, r)
    ctx.stroke()
  }
  ctx.restore()
  specular(ctx, r)
}


function drawOrange(ctx: CanvasRenderingContext2D, r: number): void {
  shadeSphere(ctx, r, '#ffc15a', '#e56a10')
  ctx.fillStyle = 'rgba(180, 70, 8, 0.28)'
  for (let i = 0; i < 28; i++) {
    const a = (i * 2.399) % (Math.PI * 2)
    const d = r * (0.25 + ((i * 17) % 50) / 90)
    ctx.beginPath()
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.025, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#c4530c'
  ctx.beginPath()
  ctx.arc(0, -r * 0.08, r * 0.08, 0, Math.PI * 2)
  ctx.fill()
  specular(ctx, r, -0.28, -0.34)
}


function drawApple(ctx: CanvasRenderingContext2D, r: number): void {
  const g = ctx.createRadialGradient(-r * 0.25, -r * 0.2, r * 0.1, 0, r * 0.05, r * 1.05)
  g.addColorStop(0, '#ff6b62')
  g.addColorStop(0.55, '#d21f2c')
  g.addColorStop(1, '#7a1018')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(0, -r * 0.72)
  ctx.bezierCurveTo(r * 0.95, -r * 0.95, r * 1.05, r * 0.35, 0, r * 0.95)
  ctx.bezierCurveTo(-r * 1.05, r * 0.35, -r * 0.95, -r * 0.95, 0, -r * 0.72)
  ctx.fill()
  ctx.fillStyle = '#5a3214'
  ctx.fillRect(-r * 0.045, -r * 0.98, r * 0.09, r * 0.32)
  ctx.fillStyle = '#3f9a3a'
  ctx.beginPath()
  ctx.ellipse(r * 0.22, -r * 0.82, r * 0.22, r * 0.1, -0.5, 0, Math.PI * 2)
  ctx.fill()
  specular(ctx, r, -0.3, -0.22)
}


function drawPineapple(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.fillStyle = '#3cb34a'
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath()
    ctx.moveTo(i * r * 0.04, -r * 0.42)
    ctx.quadraticCurveTo(i * r * 0.28, -r * 1.28, i * r * 0.02, -r * 0.78)
    ctx.quadraticCurveTo(i * r * 0.22, -r * 1.02, i * r * 0.04, -r * 0.42)
    ctx.fill()
  }
  ctx.fillStyle = '#2f9a3c'
  ctx.beginPath()
  ctx.moveTo(0, -r * 0.38)
  ctx.lineTo(-r * 0.16, -r * 0.95)
  ctx.lineTo(0, -r * 0.62)
  ctx.lineTo(r * 0.16, -r * 0.98)
  ctx.closePath()
  ctx.fill()

  const g = ctx.createLinearGradient(-r, 0, r, 0)
  g.addColorStop(0, '#d4921c')
  g.addColorStop(0.42, '#ffd15a')
  g.addColorStop(1, '#b87412')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.ellipse(0, r * 0.16, r * 0.7, r * 0.86, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.save()
  ctx.beginPath()
  ctx.ellipse(0, r * 0.16, r * 0.7, r * 0.86, 0, 0, Math.PI * 2)
  ctx.clip()
  ctx.strokeStyle = 'rgba(122, 68, 8, 0.55)'
  ctx.lineWidth = Math.max(1.2, r * 0.045)
  for (let row = -3; row <= 4; row++) {
    for (let col = -2; col <= 2; col++) {
      const x = col * r * 0.3 + (row % 2 === 0 ? 0 : r * 0.15)
      const y = r * 0.16 + row * r * 0.22
      ctx.strokeStyle = 'rgba(122, 68, 8, 0.5)'
      ctx.beginPath()
      ctx.moveTo(x, y - r * 0.11)
      ctx.lineTo(x + r * 0.13, y)
      ctx.lineTo(x, y + r * 0.11)
      ctx.lineTo(x - r * 0.13, y)
      ctx.closePath()
      ctx.stroke()
      ctx.fillStyle = 'rgba(255, 214, 110, 0.28)'
      ctx.fill()
    }
  }
  ctx.restore()
  specular(ctx, r * 0.92, -0.16, 0.02)
}


function drawStrawberry(ctx: CanvasRenderingContext2D, r: number): void {
  const g = ctx.createRadialGradient(-r * 0.2, -r * 0.1, r * 0.08, 0, r * 0.1, r)
  g.addColorStop(0, '#ff6d78')
  g.addColorStop(0.6, '#e01838')
  g.addColorStop(1, '#8d0d22')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(0, r * 0.95)
  ctx.bezierCurveTo(r * 0.95, r * 0.35, r * 0.7, -r * 0.55, 0, -r * 0.42)
  ctx.bezierCurveTo(-r * 0.7, -r * 0.55, -r * 0.95, r * 0.35, 0, r * 0.95)
  ctx.fill()
  ctx.fillStyle = '#2f8f38'
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath()
    ctx.ellipse(i * r * 0.16, -r * 0.48, r * 0.16, r * 0.1, i * 0.35, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#ffe08a'
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const d = r * (0.28 + (i % 3) * 0.14)
    ctx.beginPath()
    ctx.ellipse(Math.cos(a) * d * 0.7, Math.sin(a) * d * 0.55 + r * 0.1, r * 0.035, r * 0.05, a, 0, Math.PI * 2)
    ctx.fill()
  }
  specular(ctx, r, -0.22, -0.08)
}


function drawGoldenApple(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.save()
  ctx.shadowColor = 'rgba(255, 210, 80, 0.85)'
  ctx.shadowBlur = r * 0.45
  shadeSphere(ctx, r, '#fff6c8', '#c98412')
  ctx.restore()
  ctx.fillStyle = '#8a5a12'
  ctx.fillRect(-r * 0.06, -r * 1.02, r * 0.12, r * 0.28)
  ctx.fillStyle = '#3f9a3a'
  ctx.beginPath()
  ctx.ellipse(r * 0.22, -r * 0.86, r * 0.22, r * 0.1, 0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 236, 170, 0.7)'
  ctx.lineWidth = r * 0.06
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2)
  ctx.stroke()
  specular(ctx, r)
}

function drawFreezeBanana(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.save()
  ctx.rotate(-0.55)
  ctx.shadowColor = 'rgba(150, 226, 255, 0.75)'
  ctx.shadowBlur = r * 0.38
  const g = ctx.createLinearGradient(-r * 0.2, -r, r * 0.2, r)
  g.addColorStop(0, '#f7feff')
  g.addColorStop(0.45, '#a6e7ff')
  g.addColorStop(1, '#4aa0c8')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(-r * 0.18, -r * 0.92)
  ctx.bezierCurveTo(r * 0.72, -r * 0.78, r * 0.92, r * 0.18, r * 0.22, r * 0.92)
  ctx.bezierCurveTo(r * 0.02, r * 0.42, r * 0.08, -r * 0.18, -r * 0.18, -r * 0.92)
  ctx.closePath()
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = '#e8fbff'
  ctx.beginPath()
  ctx.ellipse(-r * 0.12, -r * 0.9, r * 0.12, r * 0.1, 0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#2d6d88'
  ctx.beginPath()
  ctx.ellipse(r * 0.18, r * 0.9, r * 0.11, r * 0.09, 0.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'
  ctx.lineWidth = r * 0.08
  ctx.beginPath()
  ctx.moveTo(r * 0.08, -r * 0.55)
  ctx.quadraticCurveTo(r * 0.42, -r * 0.05, r * 0.16, r * 0.5)
  ctx.stroke()
  ctx.fillStyle = 'rgba(240, 252, 255, 0.92)'
  for (let i = 0; i < 4; i++) {
    const x = r * 0.08 + (i % 2) * r * 0.16
    const y = -r * 0.28 + i * r * 0.22
    ctx.beginPath()
    ctx.moveTo(x, y - r * 0.08)
    ctx.lineTo(x + r * 0.04, y)
    ctx.lineTo(x, y + r * 0.08)
    ctx.lineTo(x - r * 0.04, y)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

function drawPomegranate(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.save()
  ctx.shadowColor = 'rgba(255, 90, 120, 0.7)'
  ctx.shadowBlur = r * 0.4
  shadeSphere(ctx, r, '#ff9aaf', '#9a1034')
  ctx.restore()
  ctx.strokeStyle = 'rgba(255, 214, 120, 0.8)'
  ctx.lineWidth = r * 0.07
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#f0c14a'
  ctx.beginPath()
  ctx.moveTo(-r * 0.18, -r * 0.78)
  ctx.lineTo(0, -r * 1.12)
  ctx.lineTo(r * 0.18, -r * 0.78)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 220, 140, 0.7)'
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2
    ctx.beginPath()
    ctx.arc(Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38, r * 0.07, 0, Math.PI * 2)
    ctx.fill()
  }
  specular(ctx, r)
}

function drawKiwi(ctx: CanvasRenderingContext2D, r: number): void {
  const g = ctx.createRadialGradient(-r * 0.25, -r * 0.2, r * 0.1, 0, 0, r)
  g.addColorStop(0, '#c4a06a')
  g.addColorStop(0.7, '#8a6234')
  g.addColorStop(1, '#4e3418')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 0.86, r, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(70, 42, 16, 0.35)'
  for (let i = 0; i < 40; i++) {
    const a = i * 2.2
    const d = r * ((i * 13) % 70) / 90
    ctx.fillRect(Math.cos(a) * d, Math.sin(a) * d * 0.9, r * 0.03, r * 0.015)
  }
  specular(ctx, r, -0.22, -0.3)
}


const SPRITE_SIZE = 192
const SPRITE_RADIUS = 56

interface FruitSprites {
  whole: HTMLCanvasElement
  left: HTMLCanvasElement
  right: HTMLCanvasElement
}

let spriteCache: Record<FruitKind, FruitSprites> | null = null
let shadowSprite: HTMLCanvasElement | null = null

function makeSpriteCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas')
  canvas.width = SPRITE_SIZE
  canvas.height = SPRITE_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  return { canvas, ctx }
}

function bakeShadow(): HTMLCanvasElement {
  const made = makeSpriteCanvas()
  if (!made) return document.createElement('canvas')
  const { canvas, ctx } = made
  const cx = SPRITE_SIZE / 2
  const cy = SPRITE_SIZE / 2
  const g = ctx.createRadialGradient(cx, cy, SPRITE_RADIUS * 0.15, cx, cy, SPRITE_RADIUS * 1.15)
  g.addColorStop(0, 'rgba(0, 0, 0, 0.28)')
  g.addColorStop(0.65, 'rgba(0, 0, 0, 0.12)')
  g.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(cx, cy, SPRITE_RADIUS * 1.15, 0, Math.PI * 2)
  ctx.fill()
  return canvas
}

function bakeWhole(kind: FruitKind): HTMLCanvasElement {
  const made = makeSpriteCanvas()
  if (!made) return document.createElement('canvas')
  const { canvas, ctx } = made
  ctx.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2)
  drawFruitBody(ctx, kind, SPRITE_RADIUS)
  return canvas
}

function bakeHalf(kind: FruitKind, side: 1 | -1): HTMLCanvasElement {
  const made = makeSpriteCanvas()
  if (!made) return document.createElement('canvas')
  const { canvas, ctx } = made
  ctx.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2)
  paintFruitHalf(ctx, kind, SPRITE_RADIUS, side)
  return canvas
}

export function ensureFruitSprites(): void {
  if (spriteCache) return
  shadowSprite = bakeShadow()
  const cache = {} as Record<FruitKind, FruitSprites>
  for (const kind of ALL_FRUIT_KINDS) {
    cache[kind] = {
      whole: bakeWhole(kind),
      left: bakeHalf(kind, -1),
      right: bakeHalf(kind, 1),
    }
  }
  spriteCache = cache
}

function spriteScale(r: number): number {
  return r / SPRITE_RADIUS
}

export function drawWholeFruit(
  ctx: CanvasRenderingContext2D,
  kind: FruitKind,
  x: number,
  y: number,
  r: number,
  rotation: number,
): void {
  ensureFruitSprites()
  const sprite = spriteCache?.[kind]?.whole
  if (!sprite) return
  const size = SPRITE_SIZE * spriteScale(r)
  if (shadowSprite) {
    ctx.drawImage(shadowSprite, x - size / 2 + r * 0.14, y - size / 2 + r * 0.2, size, size)
  }
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation)
  ctx.drawImage(sprite, -size / 2, -size / 2, size, size)
  ctx.restore()
}

const RIND: Record<FruitKind, string> = {
  watermelon: '#1c8a38',
  orange: '#ef8a16',
  apple: '#d42430',
  pineapple: '#e0a428',
  strawberry: '#e0243c',
  kiwi: '#8d6434',
  goldenApple: '#e0a428',
  freezeBanana: '#7ec8e6',
  pomegranate: '#c42348',
}

const FLESH: Record<FruitKind, string> = {
  watermelon: '#f04355',
  orange: '#ffb347',
  apple: '#f7efd2',
  pineapple: '#ffe7a3',
  strawberry: '#ffd5db',
  kiwi: '#93c64a',
  goldenApple: '#ffe7a0',
  freezeBanana: '#e7fbff',
  pomegranate: '#ffd0d8',
}

function drawHalfFlesh(ctx: CanvasRenderingContext2D, kind: FruitKind, r: number): void {
  const fleshR = kind === 'kiwi' ? r * 0.7 : r * 0.8
  ctx.fillStyle = FLESH[kind]
  ctx.beginPath()
  ctx.arc(0, 0, fleshR, 0, Math.PI * 2)
  ctx.fill()

  if (kind === 'watermelon') {
    ctx.fillStyle = '#1a120c'
    const seeds: Array<[number, number]> = [
      [0.18, -0.38],
      [0.34, -0.12],
      [0.22, 0.16],
      [0.4, 0.34],
      [0.16, 0.42],
      [0.46, 0.02],
    ]
    for (const [sx, sy] of seeds) {
      ctx.beginPath()
      ctx.ellipse(sx * r, sy * r, r * 0.045, r * 0.07, 0.4, 0, Math.PI * 2)
      ctx.fill()
    }
  } else if (kind === 'orange') {
    ctx.strokeStyle = 'rgba(255, 244, 214, 0.9)'
    ctx.lineWidth = Math.max(1, r * 0.035)
    for (let i = -3; i <= 3; i++) {
      const a = (i / 7) * Math.PI
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(Math.cos(a) * fleshR, Math.sin(a) * fleshR)
      ctx.stroke()
    }
  } else if (kind === 'apple') {
    ctx.fillStyle = '#efe2b8'
    ctx.beginPath()
    ctx.ellipse(r * 0.16, 0, r * 0.12, r * 0.28, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#6b3a16'
    ctx.beginPath()
    ctx.ellipse(r * 0.14, -r * 0.06, r * 0.03, r * 0.055, 0.2, 0, Math.PI * 2)
    ctx.ellipse(r * 0.2, r * 0.08, r * 0.03, r * 0.055, -0.2, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'kiwi') {
    ctx.fillStyle = '#f7f3dc'
    ctx.beginPath()
    ctx.ellipse(r * 0.08, 0, r * 0.1, r * 0.22, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#1c140c'
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (i / 7) * Math.PI
      ctx.beginPath()
      ctx.ellipse(Math.cos(a) * r * 0.28, Math.sin(a) * r * 0.34, r * 0.018, r * 0.03, a, 0, Math.PI * 2)
      ctx.fill()
    }
  } else if (kind === 'strawberry') {
    ctx.fillStyle = '#fff7f8'
    ctx.beginPath()
    ctx.ellipse(r * 0.12, r * 0.04, r * 0.1, r * 0.28, 0, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'pineapple') {
    ctx.fillStyle = '#f3d27a'
    ctx.beginPath()
    ctx.ellipse(r * 0.1, 0, r * 0.08, r * 0.34, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  const shine = ctx.createRadialGradient(r * 0.18, -r * 0.2, r * 0.02, r * 0.18, -r * 0.2, r * 0.4)
  shine.addColorStop(0, 'rgba(255,255,255,0.35)')
  shine.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = shine
  ctx.beginPath()
  ctx.arc(0, 0, fleshR, 0, Math.PI * 2)
  ctx.fill()
}

function paintFruitHalf(
  ctx: CanvasRenderingContext2D,
  kind: FruitKind,
  r: number,
  side: 1 | -1,
): void {
  ctx.save()
  ctx.scale(side, 1)
  ctx.beginPath()
  ctx.rect(0, -r * 1.6, r * 1.8, r * 3.2)
  ctx.clip()

  ctx.fillStyle = RIND[kind]
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()

  const rim = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.2, 0, 0, r)
  rim.addColorStop(0, 'rgba(255,255,255,0.18)')
  rim.addColorStop(1, 'rgba(0,0,0,0.28)')
  ctx.fillStyle = rim
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()

  drawHalfFlesh(ctx, kind, r)

  ctx.strokeStyle = 'rgba(255,255,255,0.45)'
  ctx.lineWidth = Math.max(1.4, r * 0.045)
  ctx.beginPath()
  ctx.moveTo(0, -r * 0.96)
  ctx.lineTo(0, r * 0.96)
  ctx.stroke()
  ctx.restore()
}

export function drawFruitHalf(
  ctx: CanvasRenderingContext2D,
  kind: FruitKind,
  x: number,
  y: number,
  r: number,
  rotation: number,
  cutAngle: number,
  side: 1 | -1,
): void {
  ensureFruitSprites()
  const sprites = spriteCache?.[kind]
  const sprite = side > 0 ? sprites?.right : sprites?.left
  if (!sprite) return
  const size = SPRITE_SIZE * spriteScale(r)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation + cutAngle)
  ctx.drawImage(sprite, -size / 2, -size / 2, size, size)
  ctx.restore()
}
