import { describe, it, expect } from 'bun:test';
import { Bet } from '../../../src/domain/bet/bet.entity';
import { BetAmount } from '../../../src/domain/value-objects/bet-amount.vo';
import { Multiplier } from '../../../src/domain/value-objects/multiplier.vo';
import {
  InvalidBetAmountError,
  InvalidMultiplierError,
  BetAlreadySettledError,
} from '../../../src/domain/errors/game.errors';
import { BetCashedOutEvent } from '../../../src/domain/events/bet.events';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBet(amountCents: bigint = 1000n): Bet {
  return Bet.create('round-1', 'player-1', new BetAmount(amountCents), 'bet-1');
}

// ---------------------------------------------------------------------------
// BetAmount — value object
// ---------------------------------------------------------------------------

describe('BetAmount', () => {
  it('aceita valor mínimo 100n', () => {
    const amount = new BetAmount(100n);
    expect(amount.value).toBe(100n);
  });

  it('aceita valor máximo 100_000n', () => {
    const amount = new BetAmount(100_000n);
    expect(amount.value).toBe(100_000n);
  });

  it('aceita valor no meio do intervalo', () => {
    const amount = new BetAmount(5000n);
    expect(amount.value).toBe(5000n);
  });

  it('lança InvalidBetAmountError abaixo do mínimo (99n)', () => {
    expect(() => new BetAmount(99n)).toThrow(InvalidBetAmountError);
  });

  it('lança InvalidBetAmountError com zero', () => {
    expect(() => new BetAmount(0n)).toThrow(InvalidBetAmountError);
  });

  it('lança InvalidBetAmountError acima do máximo (100_001n)', () => {
    expect(() => new BetAmount(100_001n)).toThrow(InvalidBetAmountError);
  });

  it('equals retorna true para valores idênticos', () => {
    expect(new BetAmount(500n).equals(new BetAmount(500n))).toBe(true);
  });

  it('equals retorna false para valores diferentes', () => {
    expect(new BetAmount(500n).equals(new BetAmount(501n))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Multiplier — value object
// ---------------------------------------------------------------------------

describe('Multiplier', () => {
  it('aceita exatamente 1.0', () => {
    const m = new Multiplier(1.0);
    expect(m.value).toBe(1.0);
  });

  it('aceita valores acima de 1.0', () => {
    const m = new Multiplier(5.75);
    expect(m.value).toBe(5.75);
  });

  it('lança InvalidMultiplierError abaixo de 1.0', () => {
    expect(() => new Multiplier(0.99)).toThrow(InvalidMultiplierError);
  });

  it('lança InvalidMultiplierError com zero', () => {
    expect(() => new Multiplier(0)).toThrow(InvalidMultiplierError);
  });

  it('lança InvalidMultiplierError para valores negativos', () => {
    expect(() => new Multiplier(-1)).toThrow(InvalidMultiplierError);
  });

  it('equals retorna true para valores idênticos', () => {
    expect(new Multiplier(2.5).equals(new Multiplier(2.5))).toBe(true);
  });

  it('equals retorna false para valores diferentes', () => {
    expect(new Multiplier(2.5).equals(new Multiplier(2.6))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Bet.create — estado inicial
// ---------------------------------------------------------------------------

describe('Bet.create', () => {
  it('cria uma aposta com status PENDING', () => {
    const bet = makeBet();
    expect(bet.state).toBe('PENDING');
  });

  it('armazena o valor da aposta corretamente', () => {
    const bet = makeBet(2500n);
    expect(bet.amount.value).toBe(2500n);
  });

  it('armazena roundId e playerId', () => {
    const bet = makeBet();
    expect(bet.roundId).toBe('round-1');
    expect(bet.playerId).toBe('player-1');
  });

  it('usa o ID fornecido', () => {
    const bet = makeBet();
    expect(bet.id).toBe('bet-1');
  });

  it('gera um ID quando nenhum é fornecido', () => {
    const bet = Bet.create('r', 'p', new BetAmount(100n));
    expect(typeof bet.id).toBe('string');
    expect(bet.id.length).toBeGreaterThan(0);
  });

  it('começa com payoutCents, cashoutMultiplier e settledAt nulos', () => {
    const bet = makeBet();
    expect(bet.payoutCents).toBeNull();
    expect(bet.cashoutMultiplier).toBeNull();
    expect(bet.settledAt).toBeNull();
  });

  it('começa com fila de eventos vazia', () => {
    const bet = makeBet();
    expect(bet.pullDomainEvents().length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Bet.cashOut — cálculo de payout e precisão
// ---------------------------------------------------------------------------

describe('Bet.cashOut', () => {
  it('calcula payout corretamente: 100n centavos * 2.5x = 250n', () => {
    // 100 * round(2.5 * 100) / 100 = 100 * 250 / 100 = 250n
    const bet = makeBet(100n);
    bet.cashOut(new Multiplier(2.5));
    expect(bet.payoutCents).toBe(250n);
  });

  it('calcula payout: 1000n * 2.0x = 2000n', () => {
    const bet = makeBet(1000n);
    bet.cashOut(new Multiplier(2.0));
    expect(bet.payoutCents).toBe(2000n);
  });

  it('calcula payout: 1000n * 1.5x = 1500n', () => {
    const bet = makeBet(1000n);
    bet.cashOut(new Multiplier(1.5));
    expect(bet.payoutCents).toBe(1500n);
  });

  it('calcula payout: 1000n * 1.0x = 1000n (break-even)', () => {
    const bet = makeBet(1000n);
    bet.cashOut(new Multiplier(1.0));
    expect(bet.payoutCents).toBe(1000n);
  });

  it('calcula payout com 2 decimais: 1000n * 2.75x = 2750n', () => {
    // 1000 * round(2.75 * 100) / 100 = 1000 * 275 / 100 = 2750n
    const bet = makeBet(1000n);
    bet.cashOut(new Multiplier(2.75));
    expect(bet.payoutCents).toBe(2750n);
  });

  it('trunca sub-centavo favorecendo a casa: bigint division descarta frações de centavo', () => {
    // Estratégia de truncação — comportamentos documentados:
    //
    // 1) Truncação via divisão bigint quando multiplicador tem 3 casas decimais:
    //    multiplierHundredths = round(1.001 * 100) = round(100.1) = 100
    //    payout = 100n * 100n / 100n = 100n (sub-centavo descartado)
    const betTruncation = Bet.create('r', 'p', new BetAmount(100n));
    betTruncation.cashOut(new Multiplier(1.001));
    expect(betTruncation.payoutCents).toBe(100n);

    // 2) Artefato IEEE 754: 1.005 * 100 = 100.4999... (não 100.5) em ponto flutuante.
    //    Math.round(1.005 * 100) = 100, não 101. O domínio não promete compensar
    //    imprecisões de representação de ponto flutuante no multiplicador.
    //    Resultado: 100n * 100n / 100n = 100n (não 101n)
    const betFloatArtifact = Bet.create('r', 'p', new BetAmount(100n));
    betFloatArtifact.cashOut(new Multiplier(1.005));
    // Math.round(1.005 * 100) === 100 porque 1.005 em IEEE 754 = 100.4999...
    expect(betFloatArtifact.payoutCents).toBe(100n);
  });

  it('trunca sub-centavo: 100n * 1.333x resulta em 133n (não 133.33n)', () => {
    // 100 * round(1.333 * 100) / 100 = 100 * 133 / 100 = 133n (bigint trunca)
    const bet = makeBet(100n);
    bet.cashOut(new Multiplier(1.333));
    expect(bet.payoutCents).toBe(133n);
  });

  it('transiciona estado para CASHED_OUT', () => {
    const bet = makeBet(1000n);
    bet.cashOut(new Multiplier(2.0));
    expect(bet.state).toBe('CASHED_OUT');
  });

  it('armazena o multiplicador de cashout', () => {
    const bet = makeBet();
    bet.cashOut(new Multiplier(3.0));
    expect(bet.cashoutMultiplier).toBe(3.0);
  });

  it('registra timestamp settledAt', () => {
    const before = new Date();
    const bet = makeBet();
    bet.cashOut(new Multiplier(1.5));
    expect(bet.settledAt).toBeInstanceOf(Date);
    expect(bet.settledAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it('emite BetCashedOutEvent com payoutCents correto', () => {
    const bet = makeBet(2000n);
    bet.cashOut(new Multiplier(2.5));
    const events = bet.pullDomainEvents();
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(BetCashedOutEvent);
    const evt = events[0] as BetCashedOutEvent;
    expect(evt.betId).toBe('bet-1');
    expect(evt.roundId).toBe('round-1');
    expect(evt.playerId).toBe('player-1');
    expect(evt.multiplier).toBe(2.5);
    // 2000 * round(2.5 * 100) / 100 = 2000 * 250 / 100 = 5000n
    expect(evt.payoutCents).toBe(5000n);
    expect(evt.eventType).toBe('BetCashedOutEvent');
  });

  it('lança BetAlreadySettledError quando já está CASHED_OUT', () => {
    const bet = makeBet();
    bet.cashOut(new Multiplier(2.0));
    expect(() => bet.cashOut(new Multiplier(3.0))).toThrow(BetAlreadySettledError);
  });

  it('lança BetAlreadySettledError quando já está LOST', () => {
    const bet = makeBet();
    bet.markAsLost();
    expect(() => bet.cashOut(new Multiplier(2.0))).toThrow(BetAlreadySettledError);
  });

  it('pullDomainEvents limpa a fila após cashout', () => {
    const bet = makeBet();
    bet.cashOut(new Multiplier(2.0));
    bet.pullDomainEvents(); // drena
    expect(bet.pullDomainEvents().length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Bet.markAsLost
// ---------------------------------------------------------------------------

describe('Bet.markAsLost', () => {
  it('muda status para LOST', () => {
    const bet = makeBet();
    bet.markAsLost();
    expect(bet.state).toBe('LOST');
  });

  it('registra timestamp settledAt', () => {
    const before = new Date();
    const bet = makeBet();
    bet.markAsLost();
    expect(bet.settledAt).toBeInstanceOf(Date);
    expect(bet.settledAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it('não emite nenhum evento de domínio', () => {
    const bet = makeBet();
    bet.markAsLost();
    expect(bet.pullDomainEvents().length).toBe(0);
  });

  it('mantém payoutCents como null', () => {
    const bet = makeBet();
    bet.markAsLost();
    expect(bet.payoutCents).toBeNull();
  });

  it('lança BetAlreadySettledError quando já está LOST', () => {
    const bet = makeBet();
    bet.markAsLost();
    expect(() => bet.markAsLost()).toThrow(BetAlreadySettledError);
  });

  it('lança BetAlreadySettledError quando já está CASHED_OUT', () => {
    const bet = makeBet();
    bet.cashOut(new Multiplier(2.0));
    expect(() => bet.markAsLost()).toThrow(BetAlreadySettledError);
  });
});

// ---------------------------------------------------------------------------
// Bet.toSnapshot / reconstitute
// ---------------------------------------------------------------------------

describe('Bet.toSnapshot e Bet.reconstitute', () => {
  it('faz round-trip de aposta PENDING pelo snapshot', () => {
    const original = Bet.create('r1', 'p1', new BetAmount(3000n), 'b1');
    const snap = original.toSnapshot();
    const restored = Bet.reconstitute(snap);

    expect(restored.id).toBe('b1');
    expect(restored.roundId).toBe('r1');
    expect(restored.playerId).toBe('p1');
    expect(restored.amount.value).toBe(3000n);
    expect(restored.state).toBe('PENDING');
    expect(restored.payoutCents).toBeNull();
  });

  it('faz round-trip de aposta CASHED_OUT pelo snapshot', () => {
    const original = Bet.create('r1', 'p1', new BetAmount(1000n), 'b2');
    original.cashOut(new Multiplier(2.0));
    const snap = original.toSnapshot();
    const restored = Bet.reconstitute(snap);

    expect(restored.state).toBe('CASHED_OUT');
    expect(restored.payoutCents).toBe(2000n);
    expect(restored.cashoutMultiplier).toBe(2.0);
  });

  it('faz round-trip de aposta LOST pelo snapshot', () => {
    const original = Bet.create('r1', 'p1', new BetAmount(500n), 'b3');
    original.markAsLost();
    const snap = original.toSnapshot();
    const restored = Bet.reconstitute(snap);

    expect(restored.state).toBe('LOST');
    expect(restored.payoutCents).toBeNull();
  });

  it('aposta CASHED_OUT reconstituída recusa novo cashout', () => {
    const original = Bet.create('r1', 'p1', new BetAmount(1000n), 'b4');
    original.cashOut(new Multiplier(1.5));
    const restored = Bet.reconstitute(original.toSnapshot());
    expect(() => restored.cashOut(new Multiplier(2.0))).toThrow(BetAlreadySettledError);
  });
});

// ---------------------------------------------------------------------------
// Nomes das classes de erro
// ---------------------------------------------------------------------------

describe('Nomes dos erros de domínio', () => {
  it('InvalidBetAmountError tem nome correto', () => {
    try {
      new BetAmount(0n);
    } catch (e) {
      expect((e as Error).name).toBe('InvalidBetAmountError');
    }
  });

  it('InvalidMultiplierError tem nome correto', () => {
    try {
      new Multiplier(0);
    } catch (e) {
      expect((e as Error).name).toBe('InvalidMultiplierError');
    }
  });

  it('BetAlreadySettledError tem nome correto', () => {
    const bet = makeBet();
    bet.markAsLost();
    try {
      bet.markAsLost();
    } catch (e) {
      expect((e as Error).name).toBe('BetAlreadySettledError');
    }
  });
});
