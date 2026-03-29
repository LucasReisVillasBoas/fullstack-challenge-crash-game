import { describe, it, expect } from 'bun:test';
import { Wallet } from '../../../src/domain/wallet/wallet.entity';
import { InsufficientFundsError, InvalidAmountError } from '../../../src/domain/errors/wallet.errors';
import { WalletCreditedEvent, WalletDebitedEvent } from '../../../src/domain/events/wallet.events';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWallet(id = 'wallet-1', playerId = 'player-1'): Wallet {
  return Wallet.create(playerId, id);
}

// ---------------------------------------------------------------------------
// Wallet.create — criação e estado inicial
// ---------------------------------------------------------------------------

describe('Wallet.create', () => {
  it('cria carteira com saldo 0n', () => {
    const wallet = makeWallet();
    expect(wallet.balanceCents).toBe(0n);
  });

  it('cria carteira com version 0', () => {
    const wallet = makeWallet();
    expect(wallet.version).toBe(0);
  });

  it('armazena o playerId fornecido', () => {
    const wallet = makeWallet('w1', 'p42');
    expect(wallet.playerId).toBe('p42');
  });

  it('usa o ID fornecido', () => {
    const wallet = makeWallet('explicit-id');
    expect(wallet.id).toBe('explicit-id');
  });

  it('gera um UUID quando nenhum ID é fornecido', () => {
    const wallet = Wallet.create('player-x');
    expect(typeof wallet.id).toBe('string');
    expect(wallet.id.length).toBeGreaterThan(0);
  });

  it('começa com fila de eventos vazia', () => {
    const wallet = makeWallet();
    expect(wallet.pullDomainEvents().length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Wallet.credit
// ---------------------------------------------------------------------------

describe('Wallet.credit', () => {
  it('aumenta saldo corretamente', () => {
    const wallet = makeWallet();
    wallet.credit(5000n);
    expect(wallet.balanceCents).toBe(5000n);
  });

  it('permite múltiplos créditos acumulados', () => {
    const wallet = makeWallet();
    wallet.credit(1000n);
    wallet.credit(2500n);
    expect(wallet.balanceCents).toBe(3500n);
  });

  it('incrementa version a cada crédito', () => {
    const wallet = makeWallet();
    wallet.credit(100n);
    expect(wallet.version).toBe(1);
    wallet.credit(100n);
    expect(wallet.version).toBe(2);
  });

  it('emite WalletCreditedEvent com newBalanceCents correto', () => {
    const wallet = makeWallet('w1', 'p1');
    wallet.credit(3000n);
    const events = wallet.pullDomainEvents();
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(WalletCreditedEvent);
    const evt = events[0] as WalletCreditedEvent;
    expect(evt.walletId).toBe('w1');
    expect(evt.playerId).toBe('p1');
    expect(evt.amountCents).toBe(3000n);
    expect(evt.newBalanceCents).toBe(3000n);
    expect(evt.eventType).toBe('WalletCreditedEvent');
  });

  it('newBalanceCents no evento reflete saldo pós-crédito', () => {
    const wallet = makeWallet();
    wallet.credit(1000n);
    wallet.pullDomainEvents(); // drena
    wallet.credit(500n);
    const events = wallet.pullDomainEvents();
    const evt = events[0] as WalletCreditedEvent;
    expect(evt.newBalanceCents).toBe(1500n);
  });

  it('lança InvalidAmountError quando amount é 0n', () => {
    const wallet = makeWallet();
    expect(() => wallet.credit(0n)).toThrow(InvalidAmountError);
  });

  it('lança InvalidAmountError quando amount é negativo', () => {
    const wallet = makeWallet();
    expect(() => wallet.credit(-1n)).toThrow(InvalidAmountError);
  });

  it('não altera saldo em falha de crédito', () => {
    const wallet = makeWallet();
    try { wallet.credit(0n); } catch { /* esperado */ }
    expect(wallet.balanceCents).toBe(0n);
  });

  it('pullDomainEvents limpa fila após crédito', () => {
    const wallet = makeWallet();
    wallet.credit(100n);
    wallet.pullDomainEvents();
    expect(wallet.pullDomainEvents().length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Wallet.debit
// ---------------------------------------------------------------------------

describe('Wallet.debit', () => {
  it('diminui saldo corretamente', () => {
    const wallet = makeWallet();
    wallet.credit(5000n);
    wallet.pullDomainEvents();
    wallet.debit(2000n);
    expect(wallet.balanceCents).toBe(3000n);
  });

  it('debit com valor exato do saldo: saldo vai a 0n (permitido)', () => {
    const wallet = makeWallet();
    wallet.credit(1000n);
    wallet.pullDomainEvents();
    wallet.debit(1000n);
    expect(wallet.balanceCents).toBe(0n);
  });

  it('lança InsufficientFundsError quando amount excede saldo', () => {
    const wallet = makeWallet();
    wallet.credit(500n);
    wallet.pullDomainEvents();
    expect(() => wallet.debit(501n)).toThrow(InsufficientFundsError);
  });

  it('lança InvalidAmountError quando amount é 0n', () => {
    const wallet = makeWallet();
    expect(() => wallet.debit(0n)).toThrow(InvalidAmountError);
  });

  it('lança InvalidAmountError quando amount é negativo', () => {
    const wallet = makeWallet();
    expect(() => wallet.debit(-100n)).toThrow(InvalidAmountError);
  });

  it('incrementa version no debit', () => {
    const wallet = makeWallet();
    wallet.credit(5000n);
    const versionAfterCredit = wallet.version;
    wallet.pullDomainEvents();
    wallet.debit(1000n);
    expect(wallet.version).toBe(versionAfterCredit + 1);
  });

  it('version incrementa a cada mutação: credit + debit sequenciais = version 2', () => {
    const wallet = makeWallet();
    expect(wallet.version).toBe(0);
    wallet.credit(1000n);
    expect(wallet.version).toBe(1);
    wallet.debit(500n);
    expect(wallet.version).toBe(2);
  });

  it('emite WalletDebitedEvent com dados corretos', () => {
    const wallet = makeWallet('w1', 'p1');
    wallet.credit(5000n);
    wallet.pullDomainEvents();
    wallet.debit(2000n);
    const events = wallet.pullDomainEvents();
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(WalletDebitedEvent);
    const evt = events[0] as WalletDebitedEvent;
    expect(evt.walletId).toBe('w1');
    expect(evt.playerId).toBe('p1');
    expect(evt.amountCents).toBe(2000n);
    expect(evt.newBalanceCents).toBe(3000n);
    expect(evt.eventType).toBe('WalletDebitedEvent');
  });

  it('não altera saldo quando debit falha (invariante: balance >= 0n)', () => {
    const wallet = makeWallet();
    wallet.credit(100n);
    wallet.pullDomainEvents();
    try { wallet.debit(200n); } catch { /* esperado */ }
    expect(wallet.balanceCents).toBe(100n);
  });
});

// ---------------------------------------------------------------------------
// Wallet.reserve
// ---------------------------------------------------------------------------

describe('Wallet.reserve', () => {
  it('se comporta igual a debit: reduz saldo', () => {
    const wallet = makeWallet();
    wallet.credit(5000n);
    wallet.pullDomainEvents();
    wallet.reserve(1000n);
    expect(wallet.balanceCents).toBe(4000n);
  });

  it('emite WalletDebitedEvent (mesmo tipo que debit)', () => {
    const wallet = makeWallet();
    wallet.credit(5000n);
    wallet.pullDomainEvents();
    wallet.reserve(500n);
    const events = wallet.pullDomainEvents();
    expect(events[0]).toBeInstanceOf(WalletDebitedEvent);
  });

  it('lança InsufficientFundsError quando saldo é insuficiente', () => {
    const wallet = makeWallet();
    wallet.credit(100n);
    wallet.pullDomainEvents();
    expect(() => wallet.reserve(200n)).toThrow(InsufficientFundsError);
  });

  it('lança InvalidAmountError quando amount é 0n', () => {
    const wallet = makeWallet();
    expect(() => wallet.reserve(0n)).toThrow(InvalidAmountError);
  });

  it('incrementa version no reserve', () => {
    const wallet = makeWallet();
    wallet.credit(5000n);
    const v = wallet.version;
    wallet.pullDomainEvents();
    wallet.reserve(100n);
    expect(wallet.version).toBe(v + 1);
  });
});

// ---------------------------------------------------------------------------
// Invariante: saldo nunca fica negativo
// ---------------------------------------------------------------------------

describe('Invariante de saldo da Wallet', () => {
  it('saldo nunca fica negativo após qualquer sequência de operações', () => {
    // 0 + 1000 - 500 - 300 = 200n restante
    const wallet = makeWallet();
    wallet.credit(1000n);
    wallet.debit(500n);
    wallet.reserve(300n);
    expect(wallet.balanceCents).toBe(200n);
    expect(wallet.balanceCents).toBeGreaterThanOrEqual(0n);
    // Tentativa de debitar mais do que disponível deve lançar
    expect(() => wallet.debit(300n)).toThrow(InsufficientFundsError);
    // Saldo permanece inalterado após debit falho
    expect(wallet.balanceCents).toBe(200n);
  });

  it('operações válidas subsequentes após falhas preservam estado', () => {
    const wallet = makeWallet();
    wallet.credit(1000n);
    wallet.pullDomainEvents();

    try { wallet.debit(5000n); } catch { /* InsufficientFundsError esperado */ }

    // Saldo deve estar intacto
    expect(wallet.balanceCents).toBe(1000n);

    // Debit válido deve ter sucesso
    wallet.debit(500n);
    expect(wallet.balanceCents).toBe(500n);
  });
});

// ---------------------------------------------------------------------------
// pullDomainEvents — retorna eventos e limpa fila
// ---------------------------------------------------------------------------

describe('Wallet.pullDomainEvents', () => {
  it('retorna eventos e limpa a fila após chamada', () => {
    const wallet = makeWallet();
    wallet.credit(100n);
    wallet.credit(200n);

    const events = wallet.pullDomainEvents();
    expect(events.length).toBe(2);

    // Segunda chamada deve retornar fila vazia
    const afterPull = wallet.pullDomainEvents();
    expect(afterPull.length).toBe(0);
  });

  it('não acumula eventos de pulls anteriores', () => {
    const wallet = makeWallet();
    wallet.credit(500n);
    wallet.pullDomainEvents(); // consome

    wallet.debit(100n);
    const events = wallet.pullDomainEvents();
    // Deve conter apenas o WalletDebitedEvent, não o WalletCreditedEvent anterior
    expect(events.length).toBe(1);
    expect(events[0]).toBeInstanceOf(WalletDebitedEvent);
  });
});

// ---------------------------------------------------------------------------
// Wallet.toSnapshot / reconstitute
// ---------------------------------------------------------------------------

describe('Wallet.toSnapshot e Wallet.reconstitute', () => {
  it('faz round-trip de carteira pelo snapshot', () => {
    const original = Wallet.create('player-99', 'wallet-99');
    original.credit(10_000n);
    original.debit(3_000n);
    original.pullDomainEvents();

    const snap = original.toSnapshot();
    const restored = Wallet.reconstitute(snap);

    expect(restored.id).toBe('wallet-99');
    expect(restored.playerId).toBe('player-99');
    expect(restored.balanceCents).toBe(7_000n);
    expect(restored.version).toBe(2);
  });

  it('carteira reconstituída não tem eventos enfileirados', () => {
    const original = Wallet.create('p1', 'w1');
    original.credit(500n);
    const snap = original.toSnapshot();
    const restored = Wallet.reconstitute(snap);
    expect(restored.pullDomainEvents().length).toBe(0);
  });

  it('carteira reconstituída permite mutações adicionais', () => {
    const original = Wallet.create('p1', 'w1');
    original.credit(1000n);
    const restored = Wallet.reconstitute(original.toSnapshot());
    restored.debit(200n);
    expect(restored.balanceCents).toBe(800n);
  });
});

// ---------------------------------------------------------------------------
// Nomes das classes de erro
// ---------------------------------------------------------------------------

describe('Nomes dos erros de domínio da Wallet', () => {
  it('InsufficientFundsError tem nome correto', () => {
    const wallet = makeWallet();
    try {
      wallet.debit(1n);
    } catch (e) {
      expect((e as Error).name).toBe('InsufficientFundsError');
    }
  });

  it('InvalidAmountError tem nome correto', () => {
    const wallet = makeWallet();
    try {
      wallet.credit(0n);
    } catch (e) {
      expect((e as Error).name).toBe('InvalidAmountError');
    }
  });
});

// ---------------------------------------------------------------------------
// Metadados dos eventos de domínio
// ---------------------------------------------------------------------------

describe('Metadados dos eventos de domínio da Wallet', () => {
  it('eventos têm eventIds únicos', () => {
    const wallet = makeWallet();
    wallet.credit(100n);
    wallet.credit(200n);
    const events = wallet.pullDomainEvents();
    const ids = events.map((e) => e.eventId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('eventos têm instâncias de Date em occurredAt', () => {
    const wallet = makeWallet();
    wallet.credit(100n);
    const events = wallet.pullDomainEvents();
    events.forEach((e) => expect(e.occurredAt).toBeInstanceOf(Date));
  });
});
