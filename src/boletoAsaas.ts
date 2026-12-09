// ─────────────────────────────────────────
// boletoAsaas.ts — Cobrança por boleto (Asaas) antes da nota fiscal.
// Fluxo: no dia agendado o SmartPrice gera o boleto e manda pro cliente. Quando
// o Asaas avisa que foi pago (webhook em payments.ts), a nota daquele boleto é
// emitida e enviada sozinha (notaFiscal.ts → aoPagarBoleto).
// ─────────────────────────────────────────
import { Pool } from 'pg';
import { asaas, asaasConfigurado } from './lib/asaas';

const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'smartprice',
  user: process.env.DB_USER || 'smartprice',
  password: process.env.DB_PASSWORD || '',
});

export type ModoBoleto = 'total' | 'por_cnpj';

export interface ItemCobrado { cnpj: string; valor: number }

export interface BoletoAsaas {
  id: number;
  payment_id: string;
  ref: string;
  itens: ItemCobrado[];
  nota_ids: number[];
  cnpj: string;
  nome: string | null;
  valor: string;
  vencimento: string;
  invoice_url: string | null;
  bank_slip_url: string | null;
  status: string;
  pago_em: string | null;
  notas_status: string | null;
  created_at: string;
}

export async function ensureBoletoSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS boletos_asaas (
      id SERIAL PRIMARY KEY,
      payment_id TEXT NOT NULL UNIQUE,
      ref TEXT NOT NULL,
      itens JSONB NOT NULL DEFAULT '[]',
      nota_ids INT[] NOT NULL DEFAULT '{}',
      cnpj VARCHAR(14) NOT NULL,
      nome TEXT,
      valor NUMERIC(12,2) NOT NULL,
      vencimento DATE NOT NULL,
      invoice_url TEXT,
      bank_slip_url TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'pendente',
      pago_em TIMESTAMPTZ,
      notas_status VARCHAR(20),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS boletos_asaas_ref_idx ON boletos_asaas (ref);
  `);
}

export { asaasConfigurado };

const soDigitos = (v: string) => String(v || '').replace(/\D/g, '');

function hojeEmBacabal(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Vencimento no dia `dia`; se esse dia já passou (ou é hoje), vai pro mês seguinte. */
export function vencimentoNoDia(dia: number, hoje = hojeEmBacabal()): string {
  const [ano, mes, d] = hoje.split('-').map(Number);
  const alvo = Math.min(Math.max(1, Math.floor(dia)), 28);
  let a = ano;
  let m = mes;
  if (alvo <= d) {
    m += 1;
    if (m > 12) { m = 1; a += 1; }
  }
  return `${a}-${String(m).padStart(2, '0')}-${String(alvo).padStart(2, '0')}`;
}

// Cliente no Asaas pelo CNPJ (reaproveita se já existe). Notificações do
// Asaas desligadas: quem manda o boleto é o SmartPrice.
async function clienteAsaas(cnpj: string, nome: string, email?: string): Promise<string> {
  const existente = await asaas(`/customers?cpfCnpj=${cnpj}&limit=1`);
  if (existente?.data?.[0]?.id) return existente.data[0].id;
  const novo = await asaas('/customers', {
    method: 'POST',
    body: { name: nome || cnpj, cpfCnpj: cnpj, email: email || undefined, externalReference: cnpj, notificationDisabled: true },
  });
  return novo.id;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** "2026-12" → "dezembro/2026" (mês de referência da mensalidade). */
/** "2026-12" → "2026-11": a mensalidade cobrada num mês é do mês anterior (uso já feito). */
export function mesAnterior(competencia: string): string {
  let a = Number(competencia.slice(0, 4));
  let m = Number(competencia.slice(5, 7)) - 1;
  if (m < 1) { m = 12; a -= 1; }
  return `${a}-${String(m).padStart(2, '0')}`;
}
export const mesPorExtenso = (competencia: string) => `${MESES[Number(competencia.slice(5, 7)) - 1] || competencia.slice(5, 7)}/${competencia.slice(0, 4)}`;

/**
 * Gera um boleto por cobrança (pagador = 1º CNPJ dos itens) e grava em
 * boletos_asaas com o `ref` (ex.: "nfse_lote:12").
 */
export async function gerarBoletos(opts: {
  ref: string;
  cobrancas: { pagadorNome: string; itens: ItemCobrado[] }[];
  vencimento: string;
  /** Mês de referência da mensalidade (o mês usado), "AAAA-MM". */
  competencia: string;
  nomeLote?: string;
  email?: string;
}): Promise<BoletoAsaas[]> {
  if (!asaasConfigurado()) throw new Error('Asaas não configurado no servidor (ASAAS_API_KEY).');
  const criados: BoletoAsaas[] = [];
  for (const cobranca of opts.cobrancas) {
    const itens = cobranca.itens.map((i) => ({ cnpj: soDigitos(i.cnpj), valor: Number(i.valor) }));
    if (itens.length === 0) continue;
    const cnpj = itens[0].cnpj;
    const valor = Math.round(itens.reduce((s, i) => s + i.valor, 0) * 100) / 100;
    const descricao = [
      `Sistema SmartPrice — mensalidade referente a ${mesPorExtenso(opts.competencia)}`,
      opts.nomeLote || '',
      itens.length > 1 ? `${itens.length} lojas` : '',
    ].filter(Boolean).join(' — ').slice(0, 500);

    const customer = await clienteAsaas(cnpj, cobranca.pagadorNome, opts.email);
    const pagamento = await asaas('/payments', {
      method: 'POST',
      body: { customer, billingType: 'BOLETO', value: valor, dueDate: opts.vencimento, description: descricao, externalReference: opts.ref.slice(0, 100) },
    });
    const gravado = await pool.query(
      `INSERT INTO boletos_asaas (payment_id, ref, itens, cnpj, nome, valor, vencimento, invoice_url, bank_slip_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pendente') RETURNING *`,
      [pagamento.id, opts.ref, JSON.stringify(itens), cnpj, cobranca.pagadorNome || null, valor, opts.vencimento, pagamento.invoiceUrl || null, pagamento.bankSlipUrl || null]
    );
    criados.push(gravado.rows[0]);
  }
  return criados;
}

export async function boletosDosRefs(refs: string[]): Promise<BoletoAsaas[]> {
  if (refs.length === 0) return [];
  const r = await pool.query(`SELECT * FROM boletos_asaas WHERE ref = ANY($1::text[]) ORDER BY id`, [refs]);
  return r.rows;
}

const dataBr = (v: string | Date) => {
  const s = typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10);
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
};

async function pdfDoBoleto(b: BoletoAsaas): Promise<Buffer | null> {
  if (!b.bank_slip_url) return null;
  try {
    const res = await fetch(b.bank_slip_url, { headers: { 'User-Agent': 'Mozilla/5.0 (SmartPrice)' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.subarray(0, 4).toString() === '%PDF' ? buf : null;
  } catch (err) {
    console.error('[boletoAsaas] falha ao baixar PDF do boleto', b.payment_id, err);
    return null;
  }
}

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** PDF de cada boleto + HTML com valor, vencimento e link de pagamento. */
export async function anexosEHtmlDosBoletos(boletos: BoletoAsaas[]) {
  const anexos: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const b of boletos) {
    const pdf = await pdfDoBoleto(b);
    if (pdf) {
      const nome = b.nome ? `${b.nome.slice(0, 40).replace(/[\\/:*?"<>|]/g, '-')} ` : '';
      anexos.push({ filename: `Boleto ${nome}- vence ${dataBr(b.vencimento).replace(/\//g, '-')}.pdf`, content: pdf, contentType: 'application/pdf' });
    }
  }
  const linhas = boletos
    .map((b) => `<li><b>${moeda(Number(b.valor))}</b> — vence em <b>${dataBr(b.vencimento)}</b>${b.invoice_url ? ` — <a href="${b.invoice_url}">pagar online (boleto ou Pix)</a>` : ''}</li>`)
    .join('');
  return { anexos, html: boletos.length ? `<ul>${linhas}</ul>` : '' };
}

/**
 * Webhook do Asaas → status do boleto. Devolve o boleto quando ele ACABOU de
 * ser pago (só uma vez, mesmo que o Asaas mande RECEIVED e CONFIRMED).
 */
export async function atualizarStatusBoleto(paymentId: string, evento: string, payment: any): Promise<BoletoAsaas | null> {
  if (evento === 'PAYMENT_RECEIVED' || evento === 'PAYMENT_CONFIRMED' || evento === 'PAYMENT_RECEIVED_IN_CASH') {
    const r = await pool.query(
      `UPDATE boletos_asaas SET status = 'pago', pago_em = NOW(), notas_status = 'emitindo'
       WHERE payment_id = $1 AND status <> 'pago' RETURNING *`,
      [paymentId]
    );
    return r.rows[0] || null;
  }
  let status: string | null = null;
  if (evento === 'PAYMENT_OVERDUE') status = 'vencido';
  else if (evento === 'PAYMENT_DELETED' || evento === 'PAYMENT_REFUNDED') status = 'cancelado';
  else if (evento === 'PAYMENT_RESTORED') status = 'pendente';
  else if (evento === 'PAYMENT_UPDATED' && payment?.dueDate) {
    await pool.query(`UPDATE boletos_asaas SET vencimento = $2, valor = COALESCE($3, valor) WHERE payment_id = $1 AND status <> 'pago'`, [paymentId, payment.dueDate, payment.value ?? null]);
    return null;
  }
  if (status) await pool.query(`UPDATE boletos_asaas SET status = $2 WHERE payment_id = $1 AND status <> 'pago'`, [paymentId, status]);
  return null;
}

export async function marcarNotasDoBoleto(id: number, notaIds: number[], notasStatus: string) {
  await pool.query(`UPDATE boletos_asaas SET nota_ids = nota_ids || $2::int[], notas_status = $3 WHERE id = $1`, [id, notaIds, notasStatus]);
}

/** Cancela no Asaas e marca como cancelado. */
export async function cancelarBoleto(id: number) {
  const b = (await pool.query('SELECT * FROM boletos_asaas WHERE id = $1', [id])).rows[0];
  if (!b) throw new Error('Boleto não encontrado.');
  if (b.status === 'pago') throw new Error('Esse boleto já foi pago.');
  await asaas(`/payments/${b.payment_id}`, { method: 'DELETE' });
  await pool.query(`UPDATE boletos_asaas SET status = 'cancelado' WHERE id = $1`, [id]);
}
