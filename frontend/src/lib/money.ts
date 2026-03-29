// NUNCA usar toFixed() diretamente para dinheiro
export function formatMoney(cents: bigint | string | number): string {
  const value = Number(BigInt(String(cents))) / 100
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

export function formatMultiplier(value: number): string {
  return value.toFixed(2) + 'x'
}

export function parseToCents(input: string): bigint {
  const clean = input.replace(/[^0-9,]/g, '').replace(',', '.')
  const num = parseFloat(clean)
  if (isNaN(num)) return 0n
  return BigInt(Math.round(num * 100))
}
