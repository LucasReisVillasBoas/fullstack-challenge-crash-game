import { Migration } from '@mikro-orm/migrations';

export class Migration20240101000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS wallets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        player_id VARCHAR NOT NULL UNIQUE,
        balance_cents BIGINT NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now()
      );
    `);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS processed_events (
        message_id VARCHAR PRIMARY KEY,
        event_type VARCHAR NOT NULL,
        processed_at TIMESTAMP NOT NULL DEFAULT now()
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql('DROP TABLE IF EXISTS processed_events;');
    this.addSql('DROP TABLE IF EXISTS wallets;');
  }
}
