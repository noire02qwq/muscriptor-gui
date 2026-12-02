import { useEffect, useMemo, useRef } from 'react'
import type { BeatGrid, Note } from '../types'
import { palette } from '../theme'

const PITCH_MIN = 21 // A0
const PITCH_MAX = 108 // C8
const KEYBOARD_W = 48
const HEADER_H = 18
const NOTE_H_MIN = 3

/** 乐器名 → 稳定的 HSL 颜色（青色/琥珀色系，贴合深色工作台）。 */
function instrumentColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360
  // 色相收敛到 160°~280°(青蓝) 与 20°~50°(琥珀) 两条带，避免刺眼
  const band = h % 2 === 0 ? 160 + (h % 120) : 20 + (h % 30)
  return `hsl(${band}, 62%, 62%)`
}

const isBlackKey = (p: number) => [1, 3, 6, 8, 10].includes(p % 12)

interface Props {
  notes: Note[]
  beatGrid?: BeatGrid | null
  height?: number
}

export function PianoRoll({ notes, beatGrid, height = 380 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const timeRange = useMemo(() => {
    let maxT = 8
    for (const n of notes) maxT = Math.max(maxT, n.end)
    return maxT * 1.04
  }, [notes])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const parent = canvas.parentElement
    if (!parent) return

    const dpr = window.devicePixelRatio || 1
    const w = Math.max(320, parent.clientWidth)
    const h = height
    canvas.width = w * dpr
    canvas.height = h * dpr
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const rollW = w - KEYBOARD_W
    const rollH = h - HEADER_H
    const pitchSpan = PITCH_MAX - PITCH_MIN + 1
    const rowH = Math.max(NOTE_H_MIN, rollH / pitchSpan)
    const pitchToY = (p: number) => HEADER_H + (PITCH_MAX - p) * rowH
    const timeToX = (t: number) => KEYBOARD_W + (t / timeRange) * rollW

    // 背景
    ctx.fillStyle = palette.bg
    ctx.fillRect(0, 0, w, h)

    // 音高行底纹（黑键行更深）
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
      const y = pitchToY(p)
      if (isBlackKey(p)) {
        ctx.fillStyle = '#10141B'
        ctx.fillRect(KEYBOARD_W, y, rollW, rowH)
      }
      // 八度线
      if (p % 12 === 0) {
        ctx.fillStyle = palette.borderSoft
        ctx.fillRect(KEYBOARD_W, y, rollW, 0.5)
      }
    }

    // 节拍网格
    if (beatGrid?.beats?.length) {
      ctx.fillStyle = 'rgba(61, 220, 255, 0.12)'
      for (const b of beatGrid.beats) {
        const x = timeToX(b)
        ctx.fillRect(x, HEADER_H, 1, rollH)
      }
    } else if (beatGrid && beatGrid.bpm > 0) {
      // 没有逐拍数据时用固定 BPM 画小节线
      const spb = 60 / beatGrid.bpm
      const barLen = spb * (beatGrid.beats_per_bar || 4)
      ctx.fillStyle = 'rgba(61, 220, 255, 0.12)'
      for (let t = beatGrid.first_downbeat; t < timeRange; t += barLen) {
        ctx.fillRect(timeToX(t), HEADER_H, 1, rollH)
      }
    }

    // 时间刻度（顶部）
    ctx.fillStyle = palette.faint
    ctx.font = '10px JetBrains Mono, monospace'
    ctx.textBaseline = 'top'
    const step = timeRange > 120 ? 30 : timeRange > 40 ? 10 : 5
    for (let t = 0; t < timeRange; t += step) {
      const x = timeToX(t)
      ctx.fillRect(x, 0, 1, HEADER_H)
      const mm = Math.floor(t / 60)
      const ss = Math.floor(t % 60)
      ctx.fillText(`${mm}:${String(ss).padStart(2, '0')}`, x + 3, 3)
    }

    // 音符
    for (const n of notes) {
      const x0 = timeToX(n.start)
      const x1 = Math.max(x0 + 2, timeToX(n.end))
      const y = pitchToY(n.pitch)
      const hh = Math.max(2, rowH - 1)
      ctx.fillStyle = instrumentColor(n.instrument || 'other')
      roundRect(ctx, x0, y + 0.5, x1 - x0, hh, 2)
      ctx.fill()
    }

    // 钢琴键盘
    ctx.fillStyle = palette.panel
    ctx.fillRect(0, HEADER_H, KEYBOARD_W, rollH)
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
      const y = pitchToY(p)
      const black = isBlackKey(p)
      ctx.fillStyle = black ? '#0A0D12' : '#232A35'
      ctx.fillRect(0, y, black ? KEYBOARD_W * 0.62 : KEYBOARD_W, rowH)
      ctx.fillStyle = palette.borderSoft
      ctx.fillRect(0, y, KEYBOARD_W, 0.5)
    }
    // C 键标签
    ctx.fillStyle = palette.muted
    ctx.font = '9px JetBrains Mono, monospace'
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
      if (p % 12 === 0) {
        const y = pitchToY(p)
        ctx.fillText(`C${Math.floor(p / 12) - 1}`, 3, y + 1)
      }
    }

    // 外框
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1)
    ctx.fillStyle = palette.border
    ctx.fillRect(KEYBOARD_W, HEADER_H, 1, rollH)
    ctx.fillRect(0, HEADER_H, w, 1)
  }, [notes, beatGrid, timeRange, height])

  return (
    <canvas
      ref={canvasRef}
      style={{ display: 'block', width: '100%', height, borderRadius: 8 }}
    />
  )
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}
