// ─────────────────────────────────────────
// ramo.ts — separa o catálogo entre farmácia e varejo
// Produto: 'farmacia' | 'varejo' | 'ambos'. Loja: 'farmacia' | 'varejo'.
// A loja só enxerga produto do ramo dela ou 'ambos' (filtro no servidor).
// Tudo que existia antes do campo conta como farmácia.
// ─────────────────────────────────────────
export type RamoProduto = 'farmacia' | 'varejo' | 'ambos';
export type RamoLoja = 'farmacia' | 'varejo';

export const RAMOS_PRODUTO: { valor: RamoProduto; rotulo: string }[] = [
  { valor: 'ambos', rotulo: 'Ambos' },
  { valor: 'farmacia', rotulo: 'Farmácia' },
  { valor: 'varejo', rotulo: 'Varejo' },
];

export function normalizarRamoProduto(v: unknown): RamoProduto | null {
  const s = String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (s === 'farmacia' || s === 'varejo' || s === 'ambos') return s;
  return null;
}

export function ramoDaLoja(loja: { ramo?: unknown } | null | undefined): RamoLoja {
  return loja?.ramo === 'varejo' ? 'varejo' : 'farmacia';
}

export function rotuloRamo(v: unknown): string {
  const r = normalizarRamoProduto(v) ?? 'farmacia';
  return RAMOS_PRODUTO.find((x) => x.valor === r)!.rotulo;
}
