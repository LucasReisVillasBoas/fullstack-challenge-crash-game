import { useState, useEffect, useRef } from 'react'
import { useGameStore } from '../../stores/gameStore'
import { formatMoney, formatMultiplier, parseToCents } from '../../lib/money'

const MIN_CENTS = 100n // R$ 1,00
const MAX_CENTS = 100_000n // R$ 1.000,00

export interface BetControlsProps {
  onBet: (amountCents: bigint) => Promise<void>
  onCashout: () => void
  isLoadingBet: boolean
  isLoadingCashout: boolean
}

export function BetControls({
  onBet,
  onCashout,
  isLoadingBet,
  isLoadingCashout,
}: BetControlsProps) {
  const { status, multiplier, myBetId, myBetAmountCents, bettingEndsAt, bets } = useGameStore()

  const [rawInput, setRawInput] = useState('10,00')
  const [inputError, setInputError] = useState<string | null>(null)
  const [countdown, setCountdown] = useState<number>(0)

  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Countdown timer for WAITING_BETS
  useEffect(() => {
    if (countdownRef.current !== null) {
      clearInterval(countdownRef.current)
      countdownRef.current = null
    }

    if (status === 'WAITING_BETS' && bettingEndsAt !== null) {
      const update = () => {
        const ms = new Date(bettingEndsAt).getTime() - Date.now()
        setCountdown(Math.max(0, Math.ceil(ms / 1000)))
      }
      update()
      countdownRef.current = setInterval(update, 200)
    } else {
      setCountdown(0)
    }

    return () => {
      if (countdownRef.current !== null) clearInterval(countdownRef.current)
    }
  }, [status, bettingEndsAt])

  // Derived: find my bet in the bets list (will only work if betId is present in WS events,
  // which the current backend does NOT provide — so myBet may be null even with an active bet).
  const myBet = myBetId !== null
    ? (bets.find((b) => b.betId !== undefined && b.betId === myBetId) ?? null)
    : null

  // Use myBetAmountCents from store (set by usePlaceBet REST onSuccess) for accurate payout.
  // Falls back to myBet.amountCents if the store field is populated via WS.
  const amountCentsStr = myBetAmountCents ?? myBet?.amountCents ?? null
  const myAmountCents = amountCentsStr !== null ? BigInt(amountCentsStr) : 0n
  const potentialPayout = myAmountCents > 0n
    ? BigInt(Math.floor(Number(myAmountCents) * multiplier))
    : 0n

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value.replace(/[^0-9,]/g, '')
    setRawInput(raw)
    setInputError(null)
  }

  function validateAmount(): bigint | null {
    const cents = parseToCents(rawInput)
    if (cents < MIN_CENTS) {
      setInputError('Valor mínimo: R$ 1,00')
      return null
    }
    if (cents > MAX_CENTS) {
      setInputError('Valor máximo: R$ 1.000,00')
      return null
    }
    return cents
  }

  function handleBet() {
    const cents = validateAmount()
    if (cents === null) return
    void onBet(cents)
  }

  // Bet button state
  const canBet = status === 'WAITING_BETS' && myBetId === null && !isLoadingBet
  const betButtonDisabled = !canBet

  let betButtonLabel: string
  if (isLoadingBet) {
    betButtonLabel = 'Aguardando...'
  } else if (myBetId !== null && status === 'WAITING_BETS') {
    betButtonLabel = 'Aposta confirmada ✓'
  } else if (status === 'RUNNING' && myBetId === null) {
    betButtonLabel = 'Rodada em andamento'
  } else if (status === 'CRASHED') {
    betButtonLabel = 'Rodada encerrada'
  } else {
    betButtonLabel = 'Apostar'
  }

  // Cashout button.
  // We do NOT check myBet?.status === 'PENDING' because the WS bet:placed event
  // doesn't include betId, so myBet is often null even when the bet is active.
  // myBetId is set by usePlaceBet REST onSuccess and cleared by useCashout onSuccess.
  // If myBet is found and its status is not PENDING (e.g. WON), disable cashout.
  const betAlreadyCashedOut = myBet !== null && myBet.status !== 'PENDING'
  const canCashout =
    status === 'RUNNING' && myBetId !== null && !betAlreadyCashedOut && !isLoadingCashout
  const showCashout =
    status === 'RUNNING' && myBetId !== null

  return (
    <div
      style={{
        backgroundColor: 'var(--bg-card)',
        borderRadius: '12px',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      {/* Countdown */}
      {status === 'WAITING_BETS' && bettingEndsAt !== null && (
        <div
          style={{
            textAlign: 'center',
            fontFamily: 'monospace',
            fontWeight: 700,
            fontSize: '14px',
            color: countdown <= 3 ? '#EF4444' : 'var(--text-secondary)',
          }}
        >
          Apostas encerram em{' '}
          <span style={{ fontSize: '20px' }}>{countdown}s</span>
        </div>
      )}

      {/* Amount input */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <label
          style={{
            fontSize: '12px',
            color: 'var(--text-secondary)',
            fontWeight: 600,
          }}
        >
          Valor da aposta
        </label>
        <div style={{ position: 'relative' }}>
          <span
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-secondary)',
              fontSize: '14px',
              fontFamily: 'monospace',
              pointerEvents: 'none',
            }}
          >
            R$
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={rawInput}
            onChange={handleInputChange}
            disabled={betButtonDisabled && !canBet}
            placeholder="10,00"
            style={{
              width: '100%',
              paddingLeft: '36px',
              paddingRight: '12px',
              paddingTop: '10px',
              paddingBottom: '10px',
              backgroundColor: 'var(--bg-secondary)',
              border: `1px solid ${inputError ? '#EF4444' : 'rgba(255,255,255,0.1)'}`,
              borderRadius: '8px',
              color: 'var(--text-primary)',
              fontFamily: 'monospace',
              fontSize: '16px',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
        {inputError && (
          <span style={{ color: '#EF4444', fontSize: '12px' }}>{inputError}</span>
        )}
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          Min: R$ 1,00 &nbsp;|&nbsp; Max: R$ 1.000,00
        </div>
      </div>

      {/* Bet button */}
      <button
        onClick={handleBet}
        disabled={betButtonDisabled}
        style={{
          width: '100%',
          padding: '12px',
          borderRadius: '8px',
          border: 'none',
          fontWeight: 700,
          fontSize: '15px',
          cursor: betButtonDisabled ? 'not-allowed' : 'pointer',
          backgroundColor: canBet ? '#00FF88' : 'rgba(255,255,255,0.08)',
          color: canBet ? '#0F0F1A' : 'var(--text-secondary)',
          transition: 'all 0.2s ease',
        }}
      >
        {betButtonLabel}
      </button>

      {/* Cashout button */}
      {showCashout && (
        <button
          onClick={onCashout}
          disabled={!canCashout}
          style={{
            width: '100%',
            padding: '12px',
            borderRadius: '8px',
            border: 'none',
            fontWeight: 700,
            fontSize: '15px',
            cursor: canCashout ? 'pointer' : 'not-allowed',
            backgroundColor: canCashout ? '#F59E0B' : 'rgba(245,158,11,0.3)',
            color: canCashout ? '#0F0F1A' : 'rgba(255,255,255,0.4)',
            transition: 'all 0.2s ease',
            fontFamily: 'monospace',
          }}
        >
          {isLoadingCashout
            ? 'Processando...'
            : `Cash Out — ${formatMoney(potentialPayout)} (${formatMultiplier(multiplier)})`}
        </button>
      )}
    </div>
  )
}
