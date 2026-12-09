// Cliente da API do Asaas (cobrança). Usado pelo bloqueio por pendência
// (payments.ts) e pelo boleto que vai junto com a nota fiscal (boletoAsaas.ts).
const ASAAS_ENV = process.env.ASAAS_ENV || 'sandbox';
export const ASAAS_BASE_URL = ASAAS_ENV === 'production'
  ? 'https://api.asaas.com/v3'
  : 'https://sandbox.asaas.com/api/v3';

export function asaasConfigurado(): boolean {
  return !!process.env.ASAAS_API_KEY;
}

export async function asaas(path: string, options: { method?: string; body?: any } = {}) {
  const apiKey = process.env.ASAAS_API_KEY;
  if (!apiKey) throw new Error('ASAAS_API_KEY não configurada');
  const res = await fetch(`${ASAAS_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'access_token': apiKey,
      'User-Agent': 'SmartPrice',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.errors?.[0]?.description || data?.message || `Asaas retornou ${res.status}`;
    throw new Error(msg);
  }
  return data;
}
