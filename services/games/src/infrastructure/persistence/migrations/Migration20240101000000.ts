import { Migration } from '@mikro-orm/migrations';

export class Migration20240101000000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS rounds (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        status VARCHAR NOT NULL DEFAULT 'WAITING_BETS',
        crash_point FLOAT,
        server_seed VARCHAR,
        server_seed_hash VARCHAR NOT NULL,
        client_seed VARCHAR NOT NULL,
        nonce INTEGER NOT NULL DEFAULT 1,
        betting_ends_at TIMESTAMP,
        started_at TIMESTAMP,
        crashed_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS bets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        round_id UUID NOT NULL REFERENCES rounds(id),
        player_id VARCHAR NOT NULL,
        amount_cents BIGINT NOT NULL,
        status VARCHAR NOT NULL DEFAULT 'PENDING',
        cashout_multiplier FLOAT,
        payout_cents BIGINT,
        placed_at TIMESTAMP NOT NULL DEFAULT now(),
        cashed_out_at TIMESTAMP
      );
    `);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS outbox (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        aggregate_type VARCHAR NOT NULL,
        aggregate_id VARCHAR NOT NULL,
        event_type VARCHAR NOT NULL,
        payload JSONB NOT NULL,
        published_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    this.addSql(`
      CREATE INDEX IF NOT EXISTS idx_bets_round_player ON bets(round_id, player_id);
    `);

    this.addSql(`
      CREATE INDEX IF NOT EXISTS idx_bets_player ON bets(player_id);
    `);

    this.addSql(`
      CREATE INDEX IF NOT EXISTS idx_outbox_unpublished ON outbox(published_at)
        WHERE published_at IS NULL;
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS idx_outbox_unpublished;`);
    this.addSql(`DROP INDEX IF EXISTS idx_bets_player;`);
    this.addSql(`DROP INDEX IF EXISTS idx_bets_round_player;`);
    this.addSql(`DROP TABLE IF EXISTS outbox;`);
    this.addSql(`DROP TABLE IF EXISTS bets;`);
    this.addSql(`DROP TABLE IF EXISTS rounds;`);
  }
}
