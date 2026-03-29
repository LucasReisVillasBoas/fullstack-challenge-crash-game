#!/bin/sh
# Seed script — executa após docker:up para criar dados iniciais
# Aguarda os serviços estarem healthy antes de executar

echo "Aguardando Keycloak..."
until curl -sf http://localhost:8080/realms/crash-game/.well-known/openid-configuration > /dev/null 2>&1; do
  sleep 3
done

echo "Aguardando Wallet Service..."
until curl -sf http://localhost:4002/health > /dev/null 2>&1; do
  sleep 2
done

echo "Rodando seed..."

# Obtém token do usuário player via Keycloak
TOKEN=$(curl -sf -X POST \
  http://localhost:8080/realms/crash-game/protocol/openid-connect/token \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=password&client_id=crash-game-client&username=player&password=player123" \
  | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)

if [ -z "$TOKEN" ]; then
  echo "Falha ao obter token do Keycloak"
  exit 1
fi

# Extrai o playerId (sub) do payload JWT (base64url decode da segunda parte)
PAYLOAD=$(echo "$TOKEN" | cut -d'.' -f2)
# Pad base64 to multiple of 4
PAD=$(( ${#PAYLOAD} % 4 ))
if [ "$PAD" -eq 2 ]; then PAYLOAD="${PAYLOAD}=="; elif [ "$PAD" -eq 3 ]; then PAYLOAD="${PAYLOAD}="; fi
PLAYER_ID=$(echo "$PAYLOAD" | base64 -d 2>/dev/null | grep -o '"sub":"[^"]*"' | cut -d'"' -f4)

if [ -z "$PLAYER_ID" ]; then
  echo "Falha ao extrair playerId do token"
  exit 1
fi

echo "Player ID: $PLAYER_ID"

# Cria carteira do player (idempotente)
WALLET_RESP=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  http://localhost:8000/wallets \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json")

echo "Wallet create status: $WALLET_RESP"

# Credita R$1.000,00 (100000 centavos) — idempotente via messageId seed-<playerId>
SEED_RESP=$(curl -sf -X POST \
  http://localhost:4002/wallets/seed \
  -H "Content-Type: application/json" \
  -d "{\"playerId\":\"$PLAYER_ID\",\"amountCents\":\"100000\"}")

if [ $? -ne 0 ]; then
  echo "Falha ao executar seed de saldo"
  exit 1
fi

echo "Seed concluido: $SEED_RESP"

# Verifica saldo final via Kong
BALANCE=$(curl -sf http://localhost:8000/wallets/me \
  -H "Authorization: Bearer $TOKEN" \
  | grep -o '"balanceCents":"[^"]*"' | cut -d'"' -f4)

echo "Saldo final do player: $BALANCE centavos (esperado: 100000)"
