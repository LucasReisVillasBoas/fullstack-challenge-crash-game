#!/bin/bash
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  -- Create dedicated users
  CREATE USER game_user WITH PASSWORD 'game_pass';
  CREATE USER wallet_user WITH PASSWORD 'wallet_pass';

  -- Create databases owned by the respective users
  CREATE DATABASE games OWNER game_user;
  CREATE DATABASE wallets OWNER wallet_user;

  -- Grant all privileges
  GRANT ALL PRIVILEGES ON DATABASE games TO game_user;
  GRANT ALL PRIVILEGES ON DATABASE wallets TO wallet_user;
EOSQL
