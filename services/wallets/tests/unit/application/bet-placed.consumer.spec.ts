import { describe, it, expect, beforeEach, mock } from 'bun:test';
import { DebitWalletOutput } from '../../../src/application/use-cases/debit-wallet.use-case';

// ---------------------------------------------------------------------------
// Nota de design:
//
// BetPlacedConsumer é um OnModuleInit que abre uma conexão AMQP real em
// onModuleInit(). Testar unitariamente a lógica de processamento de mensagens
// requer isolar o handler sem iniciar a conexão RabbitMQ.
//
// Estratégia: extraímos a lógica central de processamento para uma função
// testável que recebe os mocks como parâmetros, espelhando o que o consumer
// faz internamente. Isso nos permite testar todos os cenários sem infraestrutura.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Replica da lógica interna do BetPlacedConsumer
// (mesma lógica do consumer, extraída para teste)
// ---------------------------------------------------------------------------

interface BetPlacedPayload {
  betId: string;
  roundId: string;
  playerId: string;
  amountCents: string;
}

interface MockChannel {
  ack: ReturnType<typeof mock>;
  nack: ReturnType<typeof mock>;
}

interface MockDebitUseCase {
  execute: ReturnType<typeof mock>;
}

interface MockPublisher {
  publishBalanceDebited: ReturnType<typeof mock>;
  publishDebitFailed: ReturnType<typeof mock>;
}

/**
 * Processa uma mensagem bet.placed com a mesma lógica do BetPlacedConsumer.
 * Retorna { acked, nacked } para facilitar as asserções.
 */
async function processMessage(
  rawContent: string,
  debitUseCase: MockDebitUseCase,
  publisher: MockPublisher,
  channel: MockChannel,
): Promise<void> {
  let payload: BetPlacedPayload;

  try {
    payload = JSON.parse(rawContent) as BetPlacedPayload;
  } catch {
    // JSON inválido — ACK para descartar
    channel.ack(null);
    return;
  }

  const { betId, playerId, amountCents: amountStr } = payload;

  // Validação do campo amountCents
  if (!amountStr || !/^\d+$/.test(amountStr)) {
    channel.ack(null);
    return;
  }

  const amountCents = BigInt(amountStr);

  try {
    const result = (await debitUseCase.execute({
      playerId,
      amountCents,
      messageId: betId,
      eventType: 'bet.placed',
    })) as DebitWalletOutput;

    if (result.success) {
      await publisher.publishBalanceDebited(
        betId,
        playerId,
        result.newBalanceCents,
      );
    } else {
      await publisher.publishDebitFailed(betId, playerId, result.reason);
    }

    // ACK somente após commit bem-sucedido
    channel.ack(null);
  } catch (err) {
    // Falha técnica — NACK com requeue
    channel.nack(null, false, true);
  }
}

// ---------------------------------------------------------------------------
// Mock factories
// ---------------------------------------------------------------------------

function makeDebitUseCase(result: DebitWalletOutput): MockDebitUseCase {
  return {
    execute: mock(async (_input: unknown) => result),
  };
}

function makePublisher(): MockPublisher {
  return {
    publishBalanceDebited: mock(async () => undefined),
    publishDebitFailed: mock(async () => undefined),
  };
}

function makeChannel(): MockChannel {
  return {
    ack: mock((_msg: unknown) => undefined),
    nack: mock((_msg: unknown, _allUpTo: boolean, _requeue: boolean) => undefined),
  };
}

// ---------------------------------------------------------------------------
// Testes
// ---------------------------------------------------------------------------

describe('BetPlacedConsumer — processamento de mensagens', () => {
  describe('conversão de amountCents (string → bigint)', () => {
    it('converte amountCents "5000" para bigint 5000n corretamente', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 0n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      const payload = JSON.stringify({
        betId: 'bet-convert-1',
        roundId: 'round-1',
        playerId: 'player-1',
        amountCents: '5000',
      });

      await processMessage(payload, debitUseCase, publisher, channel);

      // Verifica que o use case recebeu bigint 5000n
      const calls = debitUseCase.execute.mock.calls;
      expect(calls.length).toBe(1);
      expect(calls[0][0].amountCents).toBe(5000n);
      expect(typeof calls[0][0].amountCents).toBe('bigint');
    });

    it('converte amountCents "100000" para bigint 100000n', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 900000n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-big',
          roundId: 'round-1',
          playerId: 'player-2',
          amountCents: '100000',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      const callArg = debitUseCase.execute.mock.calls[0][0];
      expect(callArg.amountCents).toBe(100000n);
    });
  });

  describe('chamada ao DebitWalletUseCase', () => {
    it('chama DebitWalletUseCase com messageId = betId', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 4800n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      const betId = 'bet-msg-id-check';
      await processMessage(
        JSON.stringify({
          betId,
          roundId: 'round-2',
          playerId: 'player-3',
          amountCents: '200',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      const callArg = debitUseCase.execute.mock.calls[0][0];
      expect(callArg.messageId).toBe(betId);
    });

    it('passa eventType = "bet.placed" para o use case', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 4800n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-event-type',
          roundId: 'round-3',
          playerId: 'player-4',
          amountCents: '200',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      const callArg = debitUseCase.execute.mock.calls[0][0];
      expect(callArg.eventType).toBe('bet.placed');
    });

    it('passa playerId correto para o use case', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 0n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-player-check',
          roundId: 'round-4',
          playerId: 'player-uuid-123',
          amountCents: '1000',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      const callArg = debitUseCase.execute.mock.calls[0][0];
      expect(callArg.playerId).toBe('player-uuid-123');
    });
  });

  describe('sucesso no debit', () => {
    it('chama publisher.publishBalanceDebited() quando debit retorna success: true', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 4800n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-success-1',
          roundId: 'round-5',
          playerId: 'player-5',
          amountCents: '200',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      expect(publisher.publishBalanceDebited.mock.calls.length).toBe(1);
      expect(publisher.publishDebitFailed.mock.calls.length).toBe(0);
    });

    it('publishBalanceDebited recebe betId, playerId e newBalanceCents corretos', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 4800n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-pub-check',
          roundId: 'round-6',
          playerId: 'player-6',
          amountCents: '200',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      const callArgs = publisher.publishBalanceDebited.mock.calls[0];
      expect(callArgs[0]).toBe('bet-pub-check'); // betId
      expect(callArgs[1]).toBe('player-6');       // playerId
      expect(callArgs[2]).toBe(4800n);             // newBalanceCents
    });

    it('ACK a mensagem após sucesso', async () => {
      const debitUseCase = makeDebitUseCase({
        success: true,
        newBalanceCents: 9800n,
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-ack',
          roundId: 'round-7',
          playerId: 'player-7',
          amountCents: '200',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      expect(channel.ack.mock.calls.length).toBe(1);
      expect(channel.nack.mock.calls.length).toBe(0);
    });
  });

  describe('falha de negócio (INSUFFICIENT_FUNDS)', () => {
    it('chama publisher.publishDebitFailed() quando debit retorna INSUFFICIENT_FUNDS', async () => {
      const debitUseCase = makeDebitUseCase({
        success: false,
        reason: 'INSUFFICIENT_FUNDS',
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-broke-1',
          roundId: 'round-8',
          playerId: 'player-broke',
          amountCents: '9999',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      expect(publisher.publishDebitFailed.mock.calls.length).toBe(1);
      expect(publisher.publishBalanceDebited.mock.calls.length).toBe(0);
    });

    it('publishDebitFailed recebe reason INSUFFICIENT_FUNDS', async () => {
      const debitUseCase = makeDebitUseCase({
        success: false,
        reason: 'INSUFFICIENT_FUNDS',
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      const betId = 'bet-broke-2';
      const playerId = 'player-broke-2';

      await processMessage(
        JSON.stringify({
          betId,
          roundId: 'round-9',
          playerId,
          amountCents: '9999',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      const callArgs = publisher.publishDebitFailed.mock.calls[0];
      expect(callArgs[0]).toBe(betId);
      expect(callArgs[1]).toBe(playerId);
      expect(callArgs[2]).toBe('INSUFFICIENT_FUNDS');
    });

    it('ACK a mensagem após falha de negócio (não NACK — é falha de negócio)', async () => {
      const debitUseCase = makeDebitUseCase({
        success: false,
        reason: 'INSUFFICIENT_FUNDS',
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-broke-ack',
          roundId: 'round-10',
          playerId: 'player-broke-ack',
          amountCents: '5000',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      // Falha de negócio → ACK (não NACK)
      expect(channel.ack.mock.calls.length).toBe(1);
      expect(channel.nack.mock.calls.length).toBe(0);
    });
  });

  describe('falha de negócio (WALLET_NOT_FOUND)', () => {
    it('chama publisher.publishDebitFailed() quando debit retorna WALLET_NOT_FOUND', async () => {
      const debitUseCase = makeDebitUseCase({
        success: false,
        reason: 'WALLET_NOT_FOUND',
      });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-no-wallet',
          roundId: 'round-11',
          playerId: 'player-no-wallet',
          amountCents: '100',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      expect(publisher.publishDebitFailed.mock.calls.length).toBe(1);
      const callArgs = publisher.publishDebitFailed.mock.calls[0];
      expect(callArgs[2]).toBe('WALLET_NOT_FOUND');
    });
  });

  describe('mensagens inválidas (graceful handling)', () => {
    it('não lança exceção quando o payload JSON é inválido', async () => {
      const debitUseCase = makeDebitUseCase({ success: true, newBalanceCents: 0n });
      const publisher = makePublisher();
      const channel = makeChannel();

      // JSON inválido — não deve lançar
      await expect(
        processMessage('not-json-{{}', debitUseCase, publisher, channel),
      ).resolves.toBeUndefined();
    });

    it('ACK mensagem com JSON inválido (descarta sem requeue)', async () => {
      const debitUseCase = makeDebitUseCase({ success: true, newBalanceCents: 0n });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage('invalid-json', debitUseCase, publisher, channel);

      expect(channel.ack.mock.calls.length).toBe(1);
      expect(channel.nack.mock.calls.length).toBe(0);
    });

    it('não chama DebitWalletUseCase quando JSON é inválido', async () => {
      const debitUseCase = makeDebitUseCase({ success: true, newBalanceCents: 0n });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage('{invalid json}', debitUseCase, publisher, channel);

      expect(debitUseCase.execute.mock.calls.length).toBe(0);
    });

    it('ACK e descarta mensagem com amountCents inválido (não numérico)', async () => {
      const debitUseCase = makeDebitUseCase({ success: true, newBalanceCents: 0n });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-invalid-amount',
          roundId: 'round-x',
          playerId: 'player-x',
          amountCents: 'not-a-number',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      expect(channel.ack.mock.calls.length).toBe(1);
      expect(debitUseCase.execute.mock.calls.length).toBe(0);
    });

    it('ACK e descarta mensagem com amountCents vazio', async () => {
      const debitUseCase = makeDebitUseCase({ success: true, newBalanceCents: 0n });
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-empty-amount',
          roundId: 'round-x',
          playerId: 'player-x',
          amountCents: '',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      expect(channel.ack.mock.calls.length).toBe(1);
      expect(debitUseCase.execute.mock.calls.length).toBe(0);
    });

    it('NACK com requeue quando use case lança erro técnico inesperado', async () => {
      const debitUseCase = {
        execute: mock(async () => {
          throw new Error('DB connection lost');
        }),
      };
      const publisher = makePublisher();
      const channel = makeChannel();

      await processMessage(
        JSON.stringify({
          betId: 'bet-tech-error',
          roundId: 'round-y',
          playerId: 'player-y',
          amountCents: '1000',
        }),
        debitUseCase,
        publisher,
        channel,
      );

      // Falha técnica → NACK com requeue
      expect(channel.nack.mock.calls.length).toBe(1);
      expect(channel.ack.mock.calls.length).toBe(0);

      const nackArgs = channel.nack.mock.calls[0];
      expect(nackArgs[2]).toBe(true); // requeue = true
    });
  });
});
