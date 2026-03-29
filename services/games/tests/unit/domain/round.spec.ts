import { describe, it, expect, beforeEach } from 'bun:test';
import { Round } from '../../../src/domain/round/round.entity';
import { BetAmount } from '../../../src/domain/value-objects/bet-amount.vo';
import { Multiplier } from '../../../src/domain/value-objects/multiplier.vo';
import { CrashPoint } from '../../../src/domain/value-objects/crash-point.vo';
import {
  RoundNotAcceptingBetsError,
  RoundNotRunningError,
  BetAlreadyExistsError,
} from '../../../src/domain/errors/game.errors';
import { RoundStartedEvent, RoundCrashedEvent } from '../../../src/domain/events/round.events';
import { BetPlacedEvent } from '../../../src/domain/events/bet.events';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRound(): Round {
  return Round.create('round-1');
}

function makeBetAmount(cents: bigint = 1000n): BetAmount {
  return new BetAmount(cents);
}

function makeCrashPoint(multiplier: number = 2.0): CrashPoint {
  return new CrashPoint(new Multiplier(multiplier));
}

// ---------------------------------------------------------------------------
// Round.create — criação e estado inicial
// ---------------------------------------------------------------------------

describe('Round.create', () => {
  it('cria uma rodada no estado WAITING_BETS', () => {
    const round = makeRound();
    expect(round.state).toBe('WAITING_BETS');
  });

  it('gera um ID quando nenhum é fornecido', () => {
    const round = Round.create();
    expect(round.id).toBeTruthy();
    expect(typeof round.id).toBe('string');
  });

  it('usa o ID fornecido', () => {
    const round = Round.create('my-id');
    expect(round.id).toBe('my-id');
  });

  it('começa sem apostas', () => {
    const round = makeRound();
    expect(round.betIds.length).toBe(0);
  });

  it('começa com campos de crash nulos', () => {
    const round = makeRound();
    expect(round.startedAt).toBeNull();
    expect(round.crashedAt).toBeNull();
    expect(round.crashPoint).toBeNull();
  });

  it('começa com fila de eventos de domínio vazia', () => {
    const round = makeRound();
    expect(round.pullDomainEvents().length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Round.placeBet
// ---------------------------------------------------------------------------

describe('Round.placeBet', () => {
  it('aceita aposta quando estado é WAITING_BETS', () => {
    const round = makeRound();
    round.placeBet('bet-1', 'player-1', makeBetAmount());
    expect(round.betIds).toContain('bet-1');
  });

  it('emite BetPlacedEvent em placeBet bem-sucedido', () => {
    const round = makeRound();
    round.placeBet('bet-1', 'player-1', makeBetAmount(500n));
    const events = round.pullDomainEvents();
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(BetPlacedEvent);
    const evt = events[0] as BetPlacedEvent;
    expect(evt.betId).toBe('bet-1');
    expect(evt.playerId).toBe('player-1');
    expect(evt.amountCents).toBe(500n);
    expect(evt.roundId).toBe('round-1');
  });

  it('lança RoundNotAcceptingBetsError quando estado é RUNNING', () => {
    const round = makeRound();
    round.startRound();
    expect(() => round.placeBet('bet-1', 'player-1', makeBetAmount())).toThrow(
      RoundNotAcceptingBetsError,
    );
  });

  it('lança RoundNotAcceptingBetsError quando estado é CRASHED', () => {
    const round = makeRound();
    round.startRound();
    round.crash(makeCrashPoint());
    expect(() => round.placeBet('bet-1', 'player-1', makeBetAmount())).toThrow(
      RoundNotAcceptingBetsError,
    );
  });

  it('lança BetAlreadyExistsError quando o mesmo jogador aposta duas vezes', () => {
    const round = makeRound();
    round.placeBet('bet-1', 'player-1', makeBetAmount());
    expect(() => round.placeBet('bet-2', 'player-1', makeBetAmount())).toThrow(
      BetAlreadyExistsError,
    );
  });

  it('permite que jogadores diferentes apostem de forma independente', () => {
    const round = makeRound();
    round.placeBet('bet-1', 'player-1', makeBetAmount());
    round.placeBet('bet-2', 'player-2', makeBetAmount());
    expect(round.betIds.length).toBe(2);
  });

  it('mapeia playerId para betId corretamente', () => {
    const round = makeRound();
    round.placeBet('bet-1', 'player-1', makeBetAmount());
    expect(round.getBetIdForPlayer('player-1')).toBe('bet-1');
  });

  it('pullDomainEvents limpa a fila após placeBet', () => {
    const round = makeRound();
    round.placeBet('bet-1', 'player-1', makeBetAmount());
    round.pullDomainEvents();
    expect(round.pullDomainEvents().length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Round.startRound
// ---------------------------------------------------------------------------

describe('Round.startRound', () => {
  it('transiciona estado para RUNNING e emite RoundStartedEvent', () => {
    const round = makeRound();
    round.startRound();

    expect(round.state).toBe('RUNNING');

    const events = round.pullDomainEvents();
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(RoundStartedEvent);
    const evt = events[0] as RoundStartedEvent;
    expect(evt.roundId).toBe('round-1');
    expect(evt.eventType).toBe('RoundStartedEvent');
  });

  it('registra timestamp startedAt', () => {
    const before = new Date();
    const round = makeRound();
    round.startRound();
    expect(round.startedAt).toBeInstanceOf(Date);
    expect(round.startedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it('lança RoundNotAcceptingBetsError quando já está RUNNING', () => {
    const round = makeRound();
    round.startRound();
    expect(() => round.startRound()).toThrow(RoundNotAcceptingBetsError);
  });

  it('lança RoundNotAcceptingBetsError quando CRASHED (estado terminal)', () => {
    const round = makeRound();
    round.startRound();
    round.crash(makeCrashPoint());
    expect(() => round.startRound()).toThrow(RoundNotAcceptingBetsError);
  });
});

// ---------------------------------------------------------------------------
// Round.crash
// ---------------------------------------------------------------------------

describe('Round.crash', () => {
  it('transiciona estado para CRASHED e emite RoundCrashedEvent', () => {
    const round = makeRound();
    round.startRound();
    round.pullDomainEvents(); // limpa evento de start

    round.crash(makeCrashPoint(2.5));

    expect(round.state).toBe('CRASHED');

    const events = round.pullDomainEvents();
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(RoundCrashedEvent);
    const evt = events[0] as RoundCrashedEvent;
    expect(evt.roundId).toBe('round-1');
    expect(evt.crashPoint).toBe(2.5);
    expect(evt.eventType).toBe('RoundCrashedEvent');
  });

  it('lança RoundNotRunningError se chamado no estado CRASHED (chamada dupla)', () => {
    const round = makeRound();
    round.startRound();
    round.crash(makeCrashPoint());
    // Segunda chamada deve lançar porque CRASHED é terminal
    expect(() => round.crash(makeCrashPoint())).toThrow(RoundNotRunningError);
  });

  it('lança RoundNotRunningError quando estado é WAITING_BETS', () => {
    const round = makeRound();
    expect(() => round.crash(makeCrashPoint())).toThrow(RoundNotRunningError);
  });

  it('armazena o valor do crash point', () => {
    const round = makeRound();
    round.startRound();
    round.crash(makeCrashPoint(3.14));
    expect(round.crashPoint).toBe(3.14);
  });

  it('registra timestamp crashedAt', () => {
    const before = new Date();
    const round = makeRound();
    round.startRound();
    round.crash(makeCrashPoint());
    expect(round.crashedAt).toBeInstanceOf(Date);
    expect(round.crashedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });
});

// ---------------------------------------------------------------------------
// Round.assertRunningForCashout
// ---------------------------------------------------------------------------

describe('Round.assertRunningForCashout', () => {
  it('não lança quando estado é RUNNING', () => {
    const round = makeRound();
    round.startRound();
    expect(() => round.assertRunningForCashout('player-1')).not.toThrow();
  });

  it('lança RoundNotRunningError quando estado é WAITING_BETS', () => {
    const round = makeRound();
    expect(() => round.assertRunningForCashout('player-1')).toThrow(
      RoundNotRunningError,
    );
  });

  it('lança RoundNotRunningError quando estado é CRASHED', () => {
    const round = makeRound();
    round.startRound();
    round.crash(makeCrashPoint());
    expect(() => round.assertRunningForCashout('player-1')).toThrow(
      RoundNotRunningError,
    );
  });
});

// ---------------------------------------------------------------------------
// Round.pullDomainEvents
// ---------------------------------------------------------------------------

describe('Round.pullDomainEvents', () => {
  it('retorna eventos e limpa a fila após chamada', () => {
    const round = makeRound();
    round.placeBet('bet-1', 'player-1', makeBetAmount());
    round.startRound();

    const events = round.pullDomainEvents();
    expect(events.length).toBe(2); // BetPlacedEvent + RoundStartedEvent

    // Segunda chamada deve retornar fila vazia
    const afterPull = round.pullDomainEvents();
    expect(afterPull.length).toBe(0);
  });

  it('não acumula eventos de pulls anteriores', () => {
    const round = makeRound();
    round.startRound();
    round.pullDomainEvents(); // consome o evento de start

    round.crash(makeCrashPoint());
    const events = round.pullDomainEvents();
    // Deve conter apenas o RoundCrashedEvent, não o RoundStartedEvent anterior
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(RoundCrashedEvent);
  });
});

// ---------------------------------------------------------------------------
// Round.getBetIdForPlayer
// ---------------------------------------------------------------------------

describe('Round.getBetIdForPlayer', () => {
  it('retorna o betId correto após placeBet', () => {
    const round = makeRound();
    round.placeBet('bet-99', 'player-99', makeBetAmount());
    expect(round.getBetIdForPlayer('player-99')).toBe('bet-99');
  });

  it('retorna undefined para jogador sem aposta', () => {
    const round = makeRound();
    expect(round.getBetIdForPlayer('player-desconhecido')).toBeUndefined();
  });

  it('mapeia múltiplos jogadores corretamente', () => {
    const round = makeRound();
    round.placeBet('bet-A', 'player-A', makeBetAmount());
    round.placeBet('bet-B', 'player-B', makeBetAmount());
    expect(round.getBetIdForPlayer('player-A')).toBe('bet-A');
    expect(round.getBetIdForPlayer('player-B')).toBe('bet-B');
  });
});

// ---------------------------------------------------------------------------
// Round.toSnapshot / reconstitute
// ---------------------------------------------------------------------------

describe('Round.toSnapshot e Round.reconstitute', () => {
  it('faz round-trip pelo snapshot sem perda de dados', () => {
    const original = Round.create('snap-1');
    original.placeBet('bet-a', 'p1', makeBetAmount(200n));
    original.startRound();
    original.pullDomainEvents(); // limpa eventos

    const snapshot = original.toSnapshot();
    const playerBetMap = new Map([['p1', 'bet-a']]);
    const restored = Round.reconstitute(snapshot, playerBetMap);

    expect(restored.id).toBe('snap-1');
    expect(restored.state).toBe('RUNNING');
    expect(restored.betIds).toContain('bet-a');
    expect(restored.getBetIdForPlayer('p1')).toBe('bet-a');
    expect(restored.pullDomainEvents().length).toBe(0);
  });

  it('rodada CRASHED reconstituída recusa mutações adicionais', () => {
    const original = Round.create('snap-2');
    original.startRound();
    original.crash(makeCrashPoint(1.0));
    const snapshot = original.toSnapshot();
    const restored = Round.reconstitute(snapshot, new Map());

    expect(() => restored.placeBet('bet-x', 'p2', makeBetAmount())).toThrow(
      RoundNotAcceptingBetsError,
    );
    expect(() => restored.crash(makeCrashPoint())).toThrow(RoundNotRunningError);
  });
});

// ---------------------------------------------------------------------------
// Metadados dos eventos de domínio
// ---------------------------------------------------------------------------

describe('Metadados dos eventos de domínio', () => {
  it('cada evento tem um eventId único', () => {
    const round = Round.create();
    round.placeBet('bet-1', 'player-1', makeBetAmount());
    round.startRound();
    const events = round.pullDomainEvents();
    const ids = events.map((e) => e.eventId);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it('cada evento tem uma data occurredAt', () => {
    const round = makeRound();
    round.startRound();
    const events = round.pullDomainEvents();
    events.forEach((e) => expect(e.occurredAt).toBeInstanceOf(Date));
  });
});
