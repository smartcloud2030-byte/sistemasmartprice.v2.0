import React, { useEffect, useState } from 'react';
import { CalendarClock, Download, Send, Loader2, Pause, Play, Trash2, AlertTriangle, Receipt, ExternalLink, RotateCcw, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../lib/utils';
import { formatCnpj } from '../lib/notaFiscalPdf';

const AUTH_HEADERS = { 'Content-Type': 'application/json' };

interface Agendamento {
  id: number;
  nome: string;
  dia: number;
  itens: { cnpj: string; valor: number }[];
  email_cliente: string;
  ativo: boolean;
  ultima_competencia: string | null;
  boleto?: boolean;
  boleto_dia_venc?: number | null;
  boleto_modo?: 'total' | 'por_cnpj';
  hora?: number;
  envio?: 'email' | 'telegram';
}

interface BoletoDoLote {
  id: number;
  nome: string | null;
  valor: number;
  vencimento: string;
  status: 'pendente' | 'pago' | 'vencido' | 'cancelado';
  notasStatus: 'emitindo' | 'enviada' | 'erro' | null;
  invoiceUrl: string | null;
  pagoEm: string | null;
}

interface Lote {
  id: number;
  nome: string;
  competencia: string;
  status: 'conferir' | 'enviado' | 'falhou' | 'aguardando_pagamento';
  email_cliente: string;
  enviado_em: string | null;
  falhas: { cnpj: string; erro: string }[];
  notas: { id: number; numero_nota: string; cnpj_tomador: string; nome_tomador: string; valor: string }[];
  boletos?: BoletoDoLote[];
}

const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function situacaoBoleto(b: BoletoDoLote): { texto: string; cor: string } {
  if (b.status === 'pago') {
    const quando = b.pagoEm ? ` em ${new Date(b.pagoEm).toLocaleDateString('pt-BR')}` : '';
    if (b.notasStatus === 'enviada') return { texto: `Pago${quando} · nota enviada`, cor: 'text-emerald-600' };
    if (b.notasStatus === 'erro') return { texto: `Pago${quando} · nota NÃO saiu`, cor: 'text-red-600' };
    return { texto: `Pago${quando} · nota não enviada`, cor: 'text-red-600' };
  }
  const nota = b.notasStatus === 'enviada' ? ' · nota enviada' : b.notasStatus === 'emitindo' ? ' · emitindo a nota…' : b.notasStatus === 'erro' ? ' · nota NÃO saiu' : ' · sem nota';
  if (b.status === 'vencido') return { texto: `Vencido, não pago${nota}`, cor: 'text-red-600' };
  if (b.status === 'cancelado') return { texto: 'Cancelado', cor: 'text-zinc-400' };
  return { texto: `Aguardando pagamento${nota}`, cor: 'text-amber-600' };
}

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mesAno = (comp: string) => `${comp.slice(5, 7)}/${comp.slice(0, 4)}`;

// Lotes emitidos pelo agendador (esperando conferência) + agendamentos ativos.
export default function NotaFiscalAgendamentos({ onMudou }: { onMudou: () => void }) {
  const [agendamentos, setAgendamentos] = useState<Agendamento[]>([]);
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = () => {
    fetch('/api/notafiscal/agendamentos', { headers: AUTH_HEADERS })
      .then((r) => r.json()).then((d) => Array.isArray(d) && setAgendamentos(d)).catch(() => {});
    fetch('/api/notafiscal/lotes', { headers: AUTH_HEADERS })
      .then((r) => r.json()).then((d) => Array.isArray(d) && setLotes(d)).catch(() => {});
  };
  useEffect(carregar, []);

  const acao = async (chave: string, fn: () => Promise<Response>, sucesso: string) => {
    setOcupado(chave);
    try {
      const res = await fn();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro.');
      toast.success(sucesso);
      carregar();
      onMudou();
    } catch (err: any) {
      toast.error(err.message || 'Erro.');
    } finally {
      setOcupado(null);
    }
  };

  const enviarLote = (lote: Lote) =>
    acao(`lote-${lote.id}`, () => fetch(`/api/notafiscal/lotes/${lote.id}/enviar`, { method: 'POST', headers: AUTH_HEADERS, body: '{}' }),
      `Notas enviadas para ${lote.email_cliente}.`);

  const alternar = (ag: Agendamento) =>
    acao(`ag-${ag.id}`, () => fetch(`/api/notafiscal/agendamentos/${ag.id}`, { method: 'PATCH', headers: AUTH_HEADERS, body: JSON.stringify({ ativo: !ag.ativo }) }),
      ag.ativo ? 'Agendamento pausado.' : 'Agendamento reativado.');

  const cancelarBoleto = (b: BoletoDoLote) => {
    if (!window.confirm(`Cancelar o boleto de ${moeda(b.valor)} no Asaas? O cliente não vai mais conseguir pagar esse.`)) return;
    acao(`bol-${b.id}`, () => fetch(`/api/notafiscal/boletos/${b.id}/cancelar`, { method: 'POST', headers: AUTH_HEADERS, body: '{}' }), 'Boleto cancelado.');
  };

  const reemitirNota = (b: BoletoDoLote) =>
    acao(`bol-${b.id}`, () => fetch(`/api/notafiscal/boletos/${b.id}/emitir-nota`, { method: 'POST', headers: AUTH_HEADERS, body: '{}' }),
      'Emitindo a nota de novo — você recebe o aviso por e-mail.');

  const emitirNotasDoLote = (lote: Lote) => {
    if (!window.confirm(`Emitir agora as notas fiscais dos boletos de ${lote.nome} e mandar pro cliente (${lote.email_cliente})?`)) return;
    acao(`lote-${lote.id}`, () => fetch(`/api/notafiscal/lotes/${lote.id}/emitir-notas`, { method: 'POST', headers: AUTH_HEADERS, body: '{}' }),
      'Emitindo as notas — você recebe o aviso por e-mail quando forem enviadas.');
  };

  const remover = (ag: Agendamento) =>
    acao(`ag-${ag.id}`, () => fetch(`/api/notafiscal/agendamentos/${ag.id}`, { method: 'DELETE', headers: AUTH_HEADERS }),
      'Agendamento removido.');

  const paraConferir = lotes.filter((l) => l.status === 'conferir');
  const aguardando = lotes.filter((l) => l.status === 'aguardando_pagamento');
  const recentes = lotes.filter((l) => l.status !== 'conferir' && l.status !== 'aguardando_pagamento').slice(0, 5);
  if (agendamentos.length === 0 && lotes.length === 0) return null;

  const linhaLote = (lote: Lote) => {
    const total = lote.notas.length
      ? lote.notas.reduce((s, n) => s + Number(n.valor), 0)
      : (lote.boletos || []).filter((b) => b.status !== 'cancelado').reduce((s, b) => s + b.valor, 0);
    return (
      <div key={lote.id} className="p-3 bg-zinc-50 dark:bg-zinc-800/50 rounded-xl space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-black dark:text-white">{lote.nome} · {mesAno(lote.competencia)}</p>
            <p className="text-[11px] text-zinc-400">
              {lote.notas.length} nota{lote.notas.length === 1 ? '' : 's'}
              {lote.notas.length > 0 && ` (nº ${lote.notas.map((n) => n.numero_nota).join(', ')})`} · {moeda(total)}
              {lote.status === 'enviado' && lote.enviado_em && ` · enviado ${new Date(lote.enviado_em).toLocaleDateString('pt-BR')} para ${lote.email_cliente}`}
            </p>
          </div>
          {lote.status === 'aguardando_pagamento' && (lote.boletos || []).some((b) => b.status !== 'cancelado' && !b.notasStatus) && (
            <button
              onClick={() => emitirNotasDoLote(lote)}
              disabled={ocupado === `lote-${lote.id}`}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-colors disabled:opacity-60 flex-shrink-0"
            >
              {ocupado === `lote-${lote.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Emitir e enviar notas
            </button>
          )}
          {lote.notas.length > 0 && (
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => window.open(`/api/notafiscal/lote/zip?ids=${lote.notas.map((n) => n.id).join(',')}&nome=${encodeURIComponent(lote.nome || '')}`, '_blank')}
                title="Baixar ZIP pra conferir"
                className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-emerald-500/50 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-zinc-500" />
              </button>
              {lote.status === 'conferir' && (
                <button
                  onClick={() => enviarLote(lote)}
                  disabled={ocupado === `lote-${lote.id}`}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-colors disabled:opacity-60"
                >
                  {ocupado === `lote-${lote.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Enviar pro cliente
                </button>
              )}
            </div>
          )}
        </div>
        {(lote.boletos || []).filter((b) => b.status !== 'cancelado' || lote.status === 'aguardando_pagamento').map((b) => {
          const sit = situacaoBoleto(b);
          return (
            <div key={b.id} className="flex items-center justify-between gap-3 border-t border-zinc-200 dark:border-zinc-700 pt-2">
              <div className="flex items-center gap-2 min-w-0 text-[11px]">
                <Receipt className="w-3.5 h-3.5 text-zinc-400 flex-shrink-0" />
                <span className="text-black dark:text-white truncate">Boleto {moeda(b.valor)} · vence {dataBr(b.vencimento)}{b.nome ? ` · ${b.nome}` : ''}</span>
                <span className={cn('font-bold flex-shrink-0', sit.cor)}>{sit.texto}</span>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                {b.invoiceUrl && b.status !== 'cancelado' && (
                  <button onClick={() => window.open(b.invoiceUrl!, '_blank')} title="Abrir o boleto" className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-emerald-500/50 transition-colors">
                    <ExternalLink className="w-3.5 h-3.5 text-zinc-500" />
                  </button>
                )}
                {b.status !== 'cancelado' && b.notasStatus === 'erro' && (
                  <button onClick={() => reemitirNota(b)} disabled={ocupado === `bol-${b.id}`} title="Emitir a nota de novo" className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-600 text-emerald-600 text-[10px] font-black uppercase tracking-widest disabled:opacity-50">
                    {ocupado === `bol-${b.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />} Emitir nota
                  </button>
                )}
                {(b.status === 'pendente' || b.status === 'vencido') && (
                  <button onClick={() => cancelarBoleto(b)} disabled={ocupado === `bol-${b.id}`} title="Cancelar o boleto no Asaas" className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-red-500/50 transition-colors disabled:opacity-50">
                    <XCircle className="w-3.5 h-3.5 text-zinc-500" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {lote.falhas.length > 0 && (
          <div className="flex items-start gap-2 text-[11px] text-red-600">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            <span>Não saíram: {lote.falhas.map((f) => `${/^\d{14}$/.test(f.cnpj) ? formatCnpj(f.cnpj) : f.cnpj} (${f.erro})`).join('; ')}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 p-5 space-y-4">
      <div className="flex items-center gap-2 text-zinc-400">
        <CalendarClock className="w-5 h-5" />
        <span className="text-[10px] font-black uppercase tracking-widest">Emissão mensal agendada</span>
      </div>

      {paraConferir.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold text-amber-600">Lotes para conferir ({paraConferir.length})</p>
          {paraConferir.map(linhaLote)}
        </div>
      )}

      {aguardando.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold text-amber-600">Boletos aguardando pagamento ({aguardando.length})</p>
          {aguardando.map(linhaLote)}
        </div>
      )}

      {agendamentos.length > 0 && (
        <div className="space-y-2">
          {agendamentos.map((ag) => {
            const total = ag.itens.reduce((s, i) => s + Number(i.valor), 0);
            return (
              <div key={ag.id} className="flex items-center justify-between gap-3 p-3 bg-zinc-50 dark:bg-zinc-800/50 rounded-xl">
                <div className="min-w-0">
                  <p className={cn('text-sm font-bold truncate', ag.ativo ? 'text-black dark:text-white' : 'text-zinc-400')}>
                    {ag.nome} · todo dia {ag.dia} às {ag.hora ?? 10}h{ag.boleto && ` · boleto vence dia ${ag.boleto_dia_venc}`}{ag.envio === 'telegram' && ' · vai pro seu Telegram'}{!ag.ativo && ' (pausado)'}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {ag.itens.length} nota{ag.itens.length === 1 ? '' : 's'} · {moeda(total)} · {ag.email_cliente}
                    {ag.ultima_competencia && ` · último mês: ${mesAno(ag.ultima_competencia)}`}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={() => alternar(ag)}
                    disabled={ocupado === `ag-${ag.id}`}
                    title={ag.ativo ? 'Pausar' : 'Reativar'}
                    className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-emerald-500/50 transition-colors disabled:opacity-50"
                  >
                    {ag.ativo ? <Pause className="w-3.5 h-3.5 text-zinc-500" /> : <Play className="w-3.5 h-3.5 text-zinc-500" />}
                  </button>
                  <button
                    onClick={() => remover(ag)}
                    disabled={ocupado === `ag-${ag.id}`}
                    title="Remover agendamento"
                    className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-red-500/50 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-zinc-500" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {recentes.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400">Últimos lotes automáticos</p>
          {recentes.map(linhaLote)}
        </div>
      )}
    </div>
  );
}
