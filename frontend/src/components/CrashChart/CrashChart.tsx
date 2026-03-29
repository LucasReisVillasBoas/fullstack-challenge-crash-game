import { useRef, useEffect, useState, useCallback } from 'react'
import { formatMultiplier } from '../../lib/money'

export interface CrashChartProps {
  status: 'WAITING_BETS' | 'RUNNING' | 'CRASHED' | null
  multiplier: number
  startTimestamp: number | null
  serverSeedHash: string | null
  crashedAt?: number | null
}

const BG_COLOR = '#0F0F1A'
const GRID_COLOR = 'rgba(255,255,255,0.05)'
const GREEN_COLOR = '#00FF88'
const RED_COLOR = '#EF4444'
const TEXT_SECONDARY = '#9CA3AF'

function getMultiplierY(multiplier: number, canvasHeight: number): number {
  const minY = canvasHeight * 0.08
  const maxY = canvasHeight - 40
  const logVal = Math.log(Math.max(multiplier, 1))
  const logMax = Math.log(20)
  const ratio = Math.min(logVal / logMax, 1)
  return maxY - ratio * (maxY - minY)
}

function drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.strokeStyle = GRID_COLOR
  ctx.lineWidth = 1

  const gridLines = [
    { multiplier: 2, label: '2x' },
    { multiplier: 5, label: '5x' },
    { multiplier: 10, label: '10x' },
  ]

  for (const line of gridLines) {
    const y = getMultiplierY(line.multiplier, height)
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()

    ctx.fillStyle = 'rgba(255,255,255,0.3)'
    ctx.font = '10px monospace'
    ctx.fillText(line.label, 6, y - 4)
  }
}

interface PointRecord {
  elapsed: number
  multiplier: number
}

export function CrashChart({
  status,
  multiplier,
  startTimestamp,
  serverSeedHash,
  crashedAt,
}: CrashChartProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef = useRef<number | null>(null)
  const pointsRef = useRef<PointRecord[]>([])
  const [shaking, setShaking] = useState(false)
  const prevStatusRef = useRef<string | null>(null)

  // Stop any running animation frame
  const cancelAnim = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  // Draw the current frame
  const draw = useCallback(
    (points: PointRecord[], lineColor: string, currentMultiplier: number) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const W = canvas.width
      const H = canvas.height

      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = BG_COLOR
      ctx.fillRect(0, 0, W, H)

      drawGrid(ctx, W, H)

      if (points.length < 2) return

      const lastElapsed = points[points.length - 1].elapsed
      const xScale = lastElapsed > 0 ? (W - 20) / lastElapsed : 1

      ctx.strokeStyle = lineColor
      ctx.lineWidth = 2.5
      ctx.lineJoin = 'round'
      ctx.shadowColor = lineColor
      ctx.shadowBlur = 8
      ctx.beginPath()

      for (let i = 0; i < points.length; i++) {
        const pt = points[i]
        const x = 10 + pt.elapsed * xScale
        const y = getMultiplierY(pt.multiplier, H)
        if (i === 0) {
          ctx.moveTo(x, y)
        } else {
          ctx.lineTo(x, y)
        }
      }

      ctx.stroke()
      ctx.shadowBlur = 0

      // Draw glow dot at current position
      const last = points[points.length - 1]
      const dotX = 10 + last.elapsed * xScale
      const dotY = getMultiplierY(last.multiplier, H)
      ctx.beginPath()
      ctx.arc(dotX, dotY, 5, 0, Math.PI * 2)
      ctx.fillStyle = lineColor
      ctx.shadowColor = lineColor
      ctx.shadowBlur = 16
      ctx.fill()
      ctx.shadowBlur = 0

      // Display current multiplier text
      ctx.font = 'bold 56px monospace'
      ctx.textAlign = 'center'
      ctx.fillStyle = lineColor
      ctx.shadowColor = lineColor
      ctx.shadowBlur = 20
      ctx.fillText(formatMultiplier(currentMultiplier), W / 2, H / 2 + 20)
      ctx.shadowBlur = 0
      ctx.textAlign = 'left'
    },
    [],
  )

  // Draw waiting state
  const drawWaiting = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const W = canvas.width
    const H = canvas.height

    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = BG_COLOR
    ctx.fillRect(0, 0, W, H)

    drawGrid(ctx, W, H)

    ctx.font = '18px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = TEXT_SECONDARY
    ctx.fillText('Aguardando apostas...', W / 2, H / 2)
    ctx.textAlign = 'left'
  }, [])

  // Animation loop for RUNNING state
  const animate = useCallback(() => {
    if (!startTimestamp) return
    const elapsed = Date.now() - startTimestamp
    const localMultiplier =
      Math.floor(100 * Math.E ** (0.00006 * elapsed)) / 100

    pointsRef.current.push({ elapsed, multiplier: localMultiplier })
    // Keep last 800 points to avoid unbounded growth
    if (pointsRef.current.length > 800) {
      pointsRef.current = pointsRef.current.slice(-800)
    }

    draw(pointsRef.current, GREEN_COLOR, localMultiplier)

    rafRef.current = requestAnimationFrame(animate)
  }, [startTimestamp, draw])

  // React to status changes
  useEffect(() => {
    const prevStatus = prevStatusRef.current
    prevStatusRef.current = status

    if (status === 'WAITING_BETS') {
      cancelAnim()
      pointsRef.current = []
      drawWaiting()
    } else if (status === 'RUNNING') {
      cancelAnim()
      // Reset points when transitioning from non-RUNNING
      if (prevStatus !== 'RUNNING') {
        pointsRef.current = []
      }
      rafRef.current = requestAnimationFrame(animate)
    } else if (status === 'CRASHED') {
      cancelAnim()
      // Draw crashed state with red line using the points we've accumulated
      // Add final crash point if we have a crashedAt timestamp and startTimestamp
      if (startTimestamp && crashedAt) {
        const elapsed = crashedAt - startTimestamp
        pointsRef.current.push({ elapsed, multiplier })
      }
      if (pointsRef.current.length >= 2) {
        draw(pointsRef.current, RED_COLOR, multiplier)
      } else {
        // Fallback: draw at least 2 points
        const elapsed = startTimestamp ? Date.now() - startTimestamp : 1000
        pointsRef.current = [
          { elapsed: 0, multiplier: 1 },
          { elapsed, multiplier },
        ]
        draw(pointsRef.current, RED_COLOR, multiplier)
      }
      setShaking(true)
      setTimeout(() => setShaking(false), 500)
    } else if (status === null) {
      cancelAnim()
      drawWaiting()
    }

    return cancelAnim
  }, [status, animate, cancelAnim, drawWaiting, draw, multiplier, startTimestamp, crashedAt])

  // Handle canvas resize
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ro = new ResizeObserver(() => {
      const parent = canvas.parentElement
      if (!parent) return
      canvas.width = parent.clientWidth
      canvas.height = parent.clientHeight
      // Redraw after resize
      if (status === 'WAITING_BETS' || status === null) {
        drawWaiting()
      } else if (status === 'CRASHED' && pointsRef.current.length >= 2) {
        draw(pointsRef.current, RED_COLOR, multiplier)
      }
    })

    const parent = canvas.parentElement
    if (parent) {
      canvas.width = parent.clientWidth
      canvas.height = parent.clientHeight
      ro.observe(parent)
    }

    return () => ro.disconnect()
  }, [status, multiplier, draw, drawWaiting])

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        backgroundColor: BG_COLOR,
        borderRadius: '12px',
        overflow: 'hidden',
      }}
    >
      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          10%, 50%, 90% { transform: translateX(-4px); }
          30%, 70% { transform: translateX(4px); }
        }
        .crash-shake {
          animation: shake 0.5s ease-in-out;
        }
      `}</style>

      <canvas
        ref={canvasRef}
        className={shaking ? 'crash-shake' : ''}
        style={{ display: 'block', width: '100%', height: '100%' }}
      />

      {/* Server seed hash overlay */}
      {serverSeedHash && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: 12,
            fontSize: 10,
            opacity: 0.4,
            fontFamily: 'monospace',
            color: '#FFFFFF',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          {serverSeedHash.slice(0, 16)}
        </div>
      )}

      {/* Waiting state multiplier placeholder */}
      {(status === 'WAITING_BETS' || status === null) && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        />
      )}
    </div>
  )
}
