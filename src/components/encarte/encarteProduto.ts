import { Product } from '../../store';
import { Formato } from './formatos';

/** largura/altura base do card (px) na escala de exibição do canvas (480px de largura). */
export const CARD_W = 200;
export const CARD_H = 128;
export const CANVAS_W = 480;

export type EncarteProdutoTipo = 'simples';

export type ModeloCard = 'padrao' | 'destaque' | 'clean' | 'black';

export const MODELOS_CARD: { id: ModeloCard; nome: string; descricao: string }[] = [
  { id: 'padrao', nome: 'Padrão', descricao: 'Card branco · foto à direita · preço em etiqueta' },
  { id: 'destaque', nome: 'Tradicional', descricao: 'Sem card · nome grande · etiqueta grande com POR/UN' },
  { id: 'clean', nome: 'Clean', descricao: 'Card branco · foto à esquerda · preço em texto' },
  // campanha de Black Friday (uso eventual): igual ao Padrão + borda dourada,
  // e preço em % vira etiqueta preta com número dourado e "OFF".
  { id: 'black', nome: 'Black', descricao: 'Card com borda dourada · % vira etiqueta preta "OFF"' },
];

// ── Etiqueta de preço: formas e estilos ──────────────────────────────

export type FormaEtiqueta =
  | 'retangulo'
  | 'arredondada'
  | 'circulo'
  | 'selo'
  | 'adicao'
  | 'fita'
  | 'tag'
  | 'nenhuma';

export const FORMAS_ETIQUETA: { id: FormaEtiqueta; nome: string }[] = [
  { id: 'retangulo', nome: 'Retângulo' },
  { id: 'arredondada', nome: 'Pílula' },
  { id: 'circulo', nome: 'Círculo' },
  { id: 'selo', nome: 'Selo' },
  { id: 'adicao', nome: 'Adição' },
  { id: 'fita', nome: 'Fita' },
  { id: 'tag', nome: 'Tag' },
  { id: 'nenhuma', nome: 'Só preço' },
];

/** Acabamento visual da etiqueta. */
export type AcabamentoEtiqueta = 'solida' | 'degrade' | 'contorno';

export const ACABAMENTOS_ETIQUETA: { id: AcabamentoEtiqueta; nome: string }[] = [
  { id: 'degrade', nome: 'Degradê' },
  { id: 'solida', nome: 'Sólida' },
  { id: 'contorno', nome: 'Contorno' },
];

/** Escurece um hex (#rrggbb) multiplicando os canais — usado no degradê da etiqueta. */
export function escureceHex(hex: string, fator = 0.72): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = Math.round(((n >> 16) & 255) * fator);
  const g = Math.round(((n >> 8) & 255) * fator);
  const b = Math.round((n & 255) * fator);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Polígono de estrela/roseta centrado em 50,50 (viewBox 0 0 100). */
function pathEstrela(pontas: number, rOut: number, rIn: number): string {
  const passo = Math.PI / pontas;
  const pts: string[] = [];
  for (let i = 0; i < pontas * 2; i++) {
    const r = i % 2 === 0 ? rOut : rIn;
    const a = i * passo - Math.PI / 2;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join(' L')} Z`;
}

/** Path SVG (viewBox 0 0 100 100, preserveAspectRatio none) das formas que não são só border-radius. */
export const SVG_ETIQUETA: Partial<Record<FormaEtiqueta, string>> = {
  selo: pathEstrela(18, 50, 39),
  // "Adição": duas etiquetas somadas — canto arredondado embaixo à direita,
  // entalhe (tab) no canto de cima à direita e rabicho em diagonal embaixo
  // à esquerda, como se fosse uma fita/tag combinada.
  adicao: 'M0,0 L82,0 L82,14 L100,14 L100,72 Q100,100 72,100 L25,100 L0,80 Z',
  fita: 'M0,0 L100,0 L88,50 L100,100 L0,100 L12,50 Z',
  tag: 'M20,3 L97,3 L97,97 L20,97 L3,50 Z',
};

/**
 * Estilo compartilhado por TODOS os produtos do encarte. O que o usuário
 * mexe no painel "Detalhes do produto" nesses campos vale para o encarte
 * inteiro, não só para o produto aberto.
 */
export interface EstiloEncarte {
  modeloCard: ModeloCard; // layout do card do produto
  corFundo: string; // fundo do card
  corNome: string; // cor do nome do produto
  corDescricao: string; // cor da descrição / medida
  corEtiqueta: string; // caixa de preço
  /** cor do preço (POR / R$ / número / UN). Sem definir, cada modelo usa a cor de sempre. */
  corPreco?: string;
  formaEtiqueta: FormaEtiqueta; // forma da caixa de preço
  acabamentoEtiqueta: AcabamentoEtiqueta; // sólida / degradê / contorno
  escalaCard: number; // slider "Produto" — escala o card inteiro
  escalaEtiqueta: number; // slider "Etiqueta" — escala extra da caixa de preço
  escalaFonte: number; // slider "Fonte" — nome/descrição de TODOS os produtos (multiplica o ajuste de cada produto)
}

export const ESTILO_PADRAO: EstiloEncarte = {
  modeloCard: 'padrao',
  corFundo: '#ffffff',
  corNome: '#dc2626', // red-600
  corDescricao: '#52525b', // zinc-600
  corEtiqueta: '#059669', // emerald-600
  formaEtiqueta: 'retangulo', // caixa cheia, igual ao modelo impresso
  acabamentoEtiqueta: 'solida',
  escalaCard: 1,
  escalaEtiqueta: 1,
  escalaFonte: 1,
};

/** Cor que o preço tem quando `corPreco` não foi escolhida — só pra mostrar no seletor de cor. */
export function corPrecoAtual(estilo: EstiloEncarte): string {
  if (estilo.corPreco) return estilo.corPreco;
  if (estilo.modeloCard === 'clean') return '#ef9d1c';
  if (estilo.acabamentoEtiqueta === 'contorno' || estilo.formaEtiqueta === 'nenhuma') return estilo.corEtiqueta;
  return '#ffffff';
}

/** Canto de uma alça de redimensionar — compartilhado por imagem, forma e foto do produto. */
export type Canto = 'nw' | 'ne' | 'sw' | 'se';

/**
 * Ajuste manual da foto de um produto — some até o usuário dar duplo clique
 * nela pra soltá-la do lugar fixo do modelo de card. Posição/tamanho em %
 * relativos ao PRÓPRIO CARD (não ao canvas), pra acompanhar o card quando
 * ele é movido ou escalado (`escalaCard`). Ausente/null = foto no lugar
 * padrão do modelo de card escolhido.
 */
export interface AjusteFotoProduto {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  /** `true` traz a foto pra FRENTE da etiqueta de preço (por padrão é o
   * contrário — ver nota em `FotoAjustavel` — pra a etiqueta nunca sumir
   * atrás de uma foto aumentada sem o usuário pedir isso). Botão "Trazer
   * produto pra frente" na foto solta liga/desliga. */
  naFrente?: boolean;
}

// Quanto a foto solta pode encolher (%, relativo ao card). Posição e tamanho
// máximo são livres — o usuário pode querer ela bem maior que o card ou
// longe dele de propósito.
export const MIN_FOTO_PCT = 8;

/** Novo ajuste da foto solta ao arrastar um canto por (dxPct, dyPct) — % do card. */
export function redimensionarFoto(o: AjusteFotoProduto, canto: Canto, dxPct: number, dyPct: number): AjusteFotoProduto {
  let { xPct, yPct, wPct, hPct } = o;
  const oesteMax = o.xPct + o.wPct - MIN_FOTO_PCT;
  const norteMax = o.yPct + o.hPct - MIN_FOTO_PCT;
  if (canto === 'nw' || canto === 'sw') {
    xPct = Math.min(o.xPct + dxPct, oesteMax);
    wPct = o.xPct + o.wPct - xPct;
  }
  if (canto === 'ne' || canto === 'se') {
    wPct = Math.max(o.wPct + dxPct, MIN_FOTO_PCT);
  }
  if (canto === 'nw' || canto === 'ne') {
    yPct = Math.min(o.yPct + dyPct, norteMax);
    hPct = o.yPct + o.hPct - yPct;
  }
  if (canto === 'sw' || canto === 'se') {
    hPct = Math.max(o.hPct + dyPct, MIN_FOTO_PCT);
  }
  return { ...o, xPct, yPct, wPct, hPct };
}

/**
 * Ajuste manual do bloco nome+descrição — duplo clique num dos dois solta
 * do lugar padrão dentro do card. Diferente da foto (que fica presa ao
 * card, acompanhando ele), esse é livre por TODO O ENCARTE: posição e
 * largura em % do CANVAS, não do card. Altura é sempre automática, pelo
 * conteúdo (mesma lógica de uma caixa de texto solta).
 */
export interface AjusteNomeDescricao {
  xPct: number;
  yPct: number;
  wPct: number;
}

/**
 * Produto colocado no encarte. Envolve o produto do catálogo (`product`,
 * imutável) com os ajustes individuais — nome, descrição, medida, tipo,
 * preço e posição livre no canvas. Cor e tamanho ficam no EstiloEncarte.
 */
export interface EncarteProduto {
  product: Product;
  nome: string;
  descricao: string;
  medidaQtd: string;
  medidaUnidade: string;
  tipo: EncarteProdutoTipo;
  precoOferta: string;
  /** preço antigo, riscado (opcional) */
  precoDe: string;
  /** renderiza como card largo em evidência, ignorando o modelo do encarte */
  emDestaque: boolean;
  /** posição do canto superior esquerdo do card, em % do canvas */
  xPct: number;
  yPct: number;
  /** camada (ordem de empilhamento) — maior = mais pra frente. Compartilhada com imagens, formas e textos. */
  z?: number;
  /** cor do preço só deste produto em destaque (sem ela usa a "Cor do preço" geral, ou o dourado) */
  corPrecoDestaque?: string;
  /** preço do card "em destaque" arrastado do lugar padrão — deslocamento em px do card (antes do zoom/escala) */
  deslocPreco?: { x: number; y: number } | null;
  /** escondido pelo olho da lista Selecionados: fica no encarte mas não aparece no canvas, no download nem nas plaquinhas */
  oculto?: boolean;
  /** foto solta do lugar padrão do card (duplo clique nela pra ativar) — ver `AjusteFotoProduto`. */
  fotoAjuste?: AjusteFotoProduto | null;
  /** nome+descrição soltos do lugar padrão do card, livres por todo o encarte
   * (duplo clique num dos dois pra ativar) — ver `AjusteNomeDescricao`. */
  nomeDescricaoAjuste?: AjusteNomeDescricao | null;
  /** texto livre (ex.: "LEVE 3 PAGUE 2") dentro da etiqueta, acima do "POR". */
  textoProduto?: string;
  /** escala só desse texto — independente do resto da etiqueta. Padrão 1. */
  escalaTextoProduto?: number;
  /** cor só desse texto. Sem definir, usa a mesma cor do "POR/preço" da etiqueta. */
  corTextoProduto?: string;
  /** escala da fonte do nome (qualquer modelo de card, e o nome solto). Nome do campo é
   * histórico — começou só no "produto em destaque". Padrão 1. */
  escalaNomeDestaque?: number;
  /** escala do preço só desse produto (multiplica o slider "Etiqueta" do encarte). Padrão 1. */
  escalaPreco?: number;
  /** escala da fonte da descrição/medida (qualquer modelo de card, e a descrição solta). Padrão 1. */
  escalaDescricaoDestaque?: number;
  /** tamanho do card SÓ deste produto (multiplica o "Produto" do encarte). Padrão 1. */
  escalaCardProprio?: number;
  /** tamanho da foto dentro do card, só deste produto (foto no lugar padrão). Padrão 1. */
  escalaFoto?: number;
  /** risca só os NÚMEROS do "texto prod" (ex.: "DE R$ 0,00" → só o "0,00" fica riscado). */
  riscarNumerosTextoProduto?: boolean;
  /** cor da faixa atrás do "texto prod" (ex.: amarela com "LEVE 2 POR"); sem valor = sem faixa. */
  faixaTextoProduto?: string;
  /** Modelo "Leve N, Pague R$ X" (encarte Ultra 10 / Big 10): com valor ≥ 2 a
   * etiqueta vira o selo "LEVE N" + "Pague R$ <precoOferta>" (preço do pacote). */
  leve?: number;
  /** preço unitário que estava antes de ligar o Leve e Pague — volta ao desligar. */
  precoAntesLeve?: string;
  /** foto do cadastro guardada quando o remédio passa a usar a caixa genérica
   * (sem marca/texto) — "Voltar foto original" devolve ela. */
  fotoOriginal?: { image: string | null; thumb_image?: string | null } | null;
  /** Ajustes de tamanho/posição que o produto tinha como card normal, guardados
   * ao virar destaque (que entra zerado) e devolvidos ao deixar de ser. */
  formatacaoNormal?: FormatacaoProduto | null;
}

/** Caixa de remédio genérica ("G Medicamento Genérico", sem marca) — só oferecida pra medicamento. */
export const FOTO_MEDICAMENTO_GENERICO = '/encarte/medicamento-generico-g.png';

/** Liga/desliga a caixa genérica no lugar da foto do cadastro (guarda a original pra voltar). */
export function alternarFotoGenerica(ep: EncarteProduto): Partial<EncarteProduto> {
  const { product } = ep;
  if (ep.fotoOriginal) {
    const o = ep.fotoOriginal;
    return { product: { ...product, image: o.image, thumb_image: o.thumb_image ?? null }, fotoOriginal: null };
  }
  return {
    product: { ...product, image: FOTO_MEDICAMENTO_GENERICO, thumb_image: FOTO_MEDICAMENTO_GENERICO },
    fotoOriginal: { image: product.image, thumb_image: product.thumb_image ?? null },
  };
}

/** Ajustes de tamanho/posição que zeram ao virar destaque (ver `trocarDestaque`). */
export const CAMPOS_FORMATACAO_PRODUTO = [
  'deslocPreco', 'fotoAjuste', 'nomeDescricaoAjuste',
  'escalaNomeDestaque', 'escalaPreco', 'escalaDescricaoDestaque', 'escalaTextoProduto',
  'escalaCardProprio', 'escalaFoto',
] as const;
export type FormatacaoProduto = Partial<Pick<EncarteProduto, (typeof CAMPOS_FORMATACAO_PRODUTO)[number]>>;

/**
 * Liga/desliga o destaque: ao ligar, guarda os ajustes do card normal e entra
 * com tudo no padrão; ao desligar, devolve os ajustes guardados.
 */
export function trocarDestaque(ep: EncarteProduto, emDestaque: boolean): EncarteProduto {
  if (ep.emDestaque === emDestaque) return ep;
  const zerado: FormatacaoProduto = Object.fromEntries(CAMPOS_FORMATACAO_PRODUTO.map((c) => [c, undefined]));
  if (emDestaque) {
    const guardado: FormatacaoProduto = {};
    for (const c of CAMPOS_FORMATACAO_PRODUTO) if (ep[c] != null) (guardado as any)[c] = ep[c];
    return { ...ep, ...zerado, emDestaque: true, formatacaoNormal: guardado };
  }
  return { ...ep, ...zerado, ...(ep.formatacaoNormal || {}), emDestaque: false, formatacaoNormal: null };
}

const soPreco = (price: string) => (price || '').replace(/r\$/i, '').trim();

/** Separa "10,99" em { inteiro: "10", centavos: "99" }. */
export function partesPreco(preco: string): { inteiro: string; centavos: string } {
  const s = (preco || '').trim();
  const i = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (i === -1) return { inteiro: s, centavos: '' };
  return { inteiro: s.slice(0, i), centavos: s.slice(i + 1) };
}

// "C/" seguido de número(s)+unidade, podendo combinar mais de um com "+"
// (ex.: "C/ 375 ML+170 ML", "C/ 500ML", "C/ 12 UN"). Casa o trecho inteiro
// pra poder trocar os espaços de dentro por espaço não-quebrável.
const RE_MEDIDA_INLINE = /C\/\s*\d+(?:[.,]\d+)?\s*[A-Za-zÀ-ÖØ-öø-ÿ]+(?:\s*\+\s*\d+(?:[.,]\d+)?\s*[A-Za-zÀ-ÖØ-öø-ÿ]+)*/g;

/**
 * Evita que um "C/ <medida>" digitado dentro do nome/descrição do produto
 * (ex.: "KIT SKALA SH+COND C/ 375 ML+170 ML") quebre linha no meio — troca
 * os espaços SÓ dentro desse trecho por espaço não-quebrável, deixando o
 * resto do texto livre pra quebrar normalmente nas palavras.
 */
export function protegerMedidaNoTexto(texto: string): string {
  if (!texto) return texto;
  return texto.replace(RE_MEDIDA_INLINE, (m) => m.replace(/\s+/g, ' '));
}

/** Posição inicial em cascata (2 colunas) para o card não nascer em cima dos outros. */
function posicaoInicial(index: number): { xPct: number; yPct: number } {
  const col = index % 2;
  const row = Math.floor(index / 2);
  return {
    xPct: 6 + col * 46,
    yPct: Math.min(8 + row * 24, 80),
  };
}

export function criarEncarteProduto(product: Product, index = 0): EncarteProduto {
  return {
    product,
    nome: product.name,
    descricao: product.description ?? '',
    medidaQtd: '',
    medidaUnidade: '',
    tipo: 'simples',
    precoOferta: soPreco(product.price),
    precoDe: '',
    emDestaque: false,
    ...posicaoInicial(index),
  };
}

// ── Grade (quantidade de produtos por página) ──────────────────────────

export type GradeId =
  | 'auto'
  | 'livre'
  | '2x2' | '2x3' | '3x2'
  | '2x4' | '4x2' | '3x3'
  | '3x4' | '4x3' | '2x6' | '6x2'
  | '5x3';

export const GRADES: { id: GradeId; nome: string; cols: number; rows: number }[] = [
  { id: 'auto', nome: 'Automática', cols: 0, rows: 0 },
  { id: 'livre', nome: 'Livre', cols: 0, rows: 0 },
  { id: '2x2', nome: '2 × 2', cols: 2, rows: 2 },
  { id: '2x3', nome: '2 × 3', cols: 2, rows: 3 },
  { id: '3x2', nome: '3 × 2', cols: 3, rows: 2 },
  { id: '2x4', nome: '2 × 4', cols: 2, rows: 4 },
  { id: '4x2', nome: '4 × 2', cols: 4, rows: 2 },
  { id: '3x3', nome: '3 × 3', cols: 3, rows: 3 },
  { id: '3x4', nome: '3 × 4', cols: 3, rows: 4 },
  { id: '4x3', nome: '4 × 3', cols: 4, rows: 3 },
  { id: '2x6', nome: '2 × 6', cols: 2, rows: 6 },
  { id: '6x2', nome: '6 × 2', cols: 6, rows: 2 },
  { id: '5x3', nome: '5 × 3', cols: 5, rows: 3 },
];

export const getGrade = (id: GradeId) => GRADES.find((g) => g.id === id) ?? GRADES[0];

/** Grade "Automática": onde começa e termina a área dos produtos (% da altura),
 * pra não cair em cima do cabeçalho/rodapé da arte do tema. */
export const AREA_TOPO_PADRAO = 24;
export const AREA_BASE_PADRAO = 4;

/** Área dos produtos nas grades (% da altura). Sem ela = folha inteira (5%–95%, o jeito antigo). */
export interface AreaProdutos { topo: number; base: number }

/** Espaço padrão entre os cards nas grades: 2% da largura entre colunas e
 * 2% da altura entre linhas (o espaçamento que o José montou à mão). */
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const GAP_X = 0.02;
const GAP_Y = 0.02;
const MARGEM_X = 3; // % de cada lado

/** Medidas (em px do canvas) da área onde as grades põem os produtos. Sem
 * `area` = folha quase inteira (5%–95% na altura). */
function geometria(formato: Formato, area?: AreaProdutos) {
  const canvasH = CANVAS_W / formato.ratio;
  const topo = area ? area.topo : 5;
  const base = area ? area.base : 5;
  const ox = (CANVAS_W * MARGEM_X) / 100;
  const aw = CANVAS_W - 2 * ox;
  const oy = (canvasH * topo) / 100;
  const ah = (canvasH * Math.max(10, 100 - topo - base)) / 100;
  return { canvasH, ox, aw, oy, ah, gx: CANVAS_W * GAP_X, gy: canvasH * GAP_Y };
}
type Geo = ReturnType<typeof geometria>;

/** Maior escala de card que faz `cols` × `rows` caberem na área, com o espaço padrão. */
function escalaPara(cols: number, rows: number, geo: Geo): number {
  const w = (geo.aw - (cols - 1) * geo.gx) / cols / CARD_W;
  const h = (geo.ah - (rows - 1) * geo.gy) / rows / CARD_H;
  return clamp(Math.min(w, h), 0.15, 1);
}

/** Canto (em % do canvas) da célula (col,row): bloco de `cols` colunas
 * centralizado na largura, linhas descendo do topo da área. */
function celulaPct(col: number, row: number, cols: number, escala: number, geo: Geo, deslocX = 0) {
  const cw = CARD_W * escala;
  const ch = CARD_H * escala;
  const blocoW = cols * cw + (cols - 1) * geo.gx;
  const x = geo.ox + (geo.aw - blocoW) / 2 + col * (cw + geo.gx) + deslocX;
  const y = geo.oy + row * (ch + geo.gy);
  return { xPct: (x / CANVAS_W) * 100, yPct: (y / geo.canvasH) * 100 };
}

const moverNomeDesc = (p: EncarteProduto, novoX: number, novoY: number): EncarteProduto => ({
  ...p,
  xPct: novoX,
  yPct: novoY,
  // Nome/descrição solto (livre por todo o encarte, ver `AjusteNomeDescricao`)
  // anda a MESMA distância que o card — é em % do canvas, não acompanha sozinho.
  nomeDescricaoAjuste: p.nomeDescricaoAjuste
    ? { ...p.nomeDescricaoAjuste, xPct: p.nomeDescricaoAjuste.xPct + (novoX - p.xPct), yPct: p.nomeDescricaoAjuste.yPct + (novoY - p.yPct) }
    : p.nomeDescricaoAjuste,
});

export const areaDoLado = (l: { areaTopo?: number; areaBase?: number }): AreaProdutos => ({
  topo: l.areaTopo ?? AREA_TOPO_PADRAO,
  base: l.areaBase ?? AREA_BASE_PADRAO,
});

/**
 * Distribui os produtos numa grade de `g.cols` colunas, com o espaço padrão
 * entre os cards, e devolve a escala de card que faz tudo caber na área.
 * Depois disso o usuário ainda pode arrastar cada card livremente.
 *
 * Ajuste inteligente: as linhas da grade (`g.rows`) são só o ponto de
 * partida — se tiver mais produtos do que cabe nelas, cresce em linhas
 * e encolhe o card se precisar, então nunca ficam empilhados.
 */
export function organizarEmGrade(
  produtos: EncarteProduto[],
  grade: GradeId,
  formato: Formato,
  area?: AreaProdutos,
): { produtos: EncarteProduto[]; escalaCard: number } {
  const g = getGrade(grade);
  if (g.cols < 1 || g.rows < 1) return { produtos, escalaCard: 1 };
  const geo = geometria(formato, area);
  const rows = Math.max(g.rows, Math.ceil(produtos.length / g.cols) || 1);
  const escalaCard = escalaPara(g.cols, rows, geo);
  const novos = produtos.map((p, i) => {
    const c = celulaPct(i % g.cols, Math.floor(i / g.cols), g.cols, escalaCard, geo);
    return moverNomeDesc(p, c.xPct, c.yPct);
  });
  return { produtos: novos, escalaCard };
}

/**
 * Grade "Automática" (igual ao Encarte Fácil): a cada produto que entra ou
 * sai, todos se realinham com o espaço padrão, começando logo abaixo do
 * cabeçalho. Escolhe o nº de colunas que deixa o card maior. Produto em
 * destaque (card largo) ocupa uma linha de até 3 colunas, centralizado.
 */
export function organizarAutomatico(
  produtos: EncarteProduto[],
  formato: Formato,
  topo: number = AREA_TOPO_PADRAO,
  base: number = AREA_BASE_PADRAO,
): { produtos: EncarteProduto[]; escalaCard: number } {
  if (!produtos.length) return { produtos, escalaCard: 1 };
  const geo = geometria(formato, { topo, base });
  const LARGURA_DESTAQUE = 2.2; // mesmo fator do card em destaque (EncarteProductCard)
  const unidades = produtos.reduce((s, p) => s + (p.emDestaque ? 3 : 1), 0);

  const montar = (cols: number) => {
    const slots: { col: number; row: number; span: number }[] = [];
    let col = 0;
    let row = 0;
    for (const p of produtos) {
      // card largo (2,2×) ocupa 3 colunas (2 não comportam a largura dele + o espaço)
      const span = p.emDestaque ? Math.min(3, cols) : 1;
      if (col + span > cols) { col = 0; row++; }
      slots.push({ col, row, span });
      col += span;
      if (col >= cols) { col = 0; row++; }
    }
    const rows = slots.reduce((m, s) => Math.max(m, s.row + 1), 1);
    return { slots, escala: escalaPara(cols, rows, geo) };
  };

  let melhor = { cols: 1, ...montar(1) };
  for (let cols = 2; cols <= Math.min(6, unidades); cols++) {
    const m = montar(cols);
    // empate (os dois já no tamanho máximo) → mais colunas, ficam lado a lado
    if (m.escala >= melhor.escala - 0.001) melhor = { cols, ...m };
  }

  const { cols, slots, escala } = melhor;
  const cw = CARD_W * escala;
  const novos = produtos.map((p, i) => {
    const s = slots[i];
    const w = cw * (p.emDestaque ? LARGURA_DESTAQUE : 1);
    const slotW = s.span * cw + (s.span - 1) * geo.gx;
    const c = celulaPct(s.col, s.row, cols, escala, geo, (slotW - w) / 2);
    return moverNomeDesc(p, c.xPct, c.yPct);
  });
  return { produtos: novos, escalaCard: escala };
}

/**
 * Lugar pro produto NOVO numa grade já montada, sem mexer em ninguém: a
 * primeira célula (mesma geometria do `organizarEmGrade`, com o tamanho de
 * card ATUAL) que não tem o centro de nenhum produto dentro — inclusive
 * linhas além de `g.rows` enquanto ainda couberem na área.
 * Regra do José: produto só muda de posição/tamanho se o usuário mexer à
 * mão — então adicionar não reorganiza nem encolhe os outros.
 * Não cabe mais nada → `null` (quem chama decide onde pôr).
 */
export function posicaoLivreNaGrade(
  produtos: EncarteProduto[],
  grade: GradeId,
  formato: Formato,
  escalaCard: number,
  area?: AreaProdutos,
): { xPct: number; yPct: number } | null {
  const g = getGrade(grade);
  if (g.cols < 1 || g.rows < 1) return null;
  const geo = geometria(formato, area);
  const cw = CARD_W * escalaCard;
  const ch = CARD_H * escalaCard;
  const cabem = Math.floor((geo.ah + geo.gy) / (ch + geo.gy) + 1e-6);
  const rows = Math.max(g.rows, cabem);
  const cwPct = (cw / CANVAS_W) * 100;
  const chPct = (ch / geo.canvasH) * 100;
  const centros = produtos.map((p) => ({ x: p.xPct + cwPct / 2, y: p.yPct + chPct / 2 }));
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < g.cols; col++) {
      const c = celulaPct(col, row, g.cols, escalaCard, geo);
      const ocupada = centros.some((k) => k.x >= c.xPct && k.x < c.xPct + cwPct && k.y >= c.yPct && k.y < c.yPct + chPct);
      if (!ocupada) return c;
    }
  }
  return null;
}

// ── Fundos prontos (sem upload) ──────────────────────────────────────

/** Fundos embutidos: a chave vai no campo `tema`, o valor é o CSS `background`. */
export const FUNDOS_BUILTIN: Record<string, string> = {
  creme: 'linear-gradient(180deg,#fdf3e6 0%,#fbebd8 45%,#fdf1e4 100%)',
  branco: '#ffffff',
};

export const ehFundoBuiltin = (tema: string | null): tema is string =>
  !!tema && Object.prototype.hasOwnProperty.call(FUNDOS_BUILTIN, tema);

// ── Divisor de seção ─────────────────────────────────────────────────

export interface DivisorEncarte {
  id: string;
  texto: string;
  /** posição vertical, em % do canvas (ocupa a largura toda) */
  yPct: number;
}

export function criarDivisor(texto = 'Genéricos e Similares'): DivisorEncarte {
  return { id: `div_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, texto, yPct: 45 };
}

// ── Imagem livre (logo, selo, adesivo etc.) ────────────────────────────

/** Imagem solta sobre o encarte — arrastável e redimensionável livremente. */
export interface ElementoImagem {
  id: string;
  url: string;
  /** categoria da galeria que colocou essa imagem (ex.: 'encarte-elementos' de Tags,
   *  'encarte-marca' de Marca) — usada pra saber qual imagem substituir quando a
   *  aba está no modo "uma imagem só". */
  categoria: string;
  /** canto superior esquerdo e tamanho, em % do canvas */
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  /** camada (ordem de empilhamento) — maior = mais pra frente. Compartilhada com produtos, formas e textos. */
  z?: number;
  /** giro em graus no sentido horário, em torno do centro (alça de girar) */
  rotacao?: number;
}

export function criarElementoImagem(url: string, categoria: string): ElementoImagem {
  return {
    id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    url,
    categoria,
    xPct: 32,
    yPct: 32,
    wPct: 28,
    hPct: 28,
  };
}

// ── Forma geométrica (quadrado, retângulo, círculo) ───────────────────

export type FormaTipo = 'quadrado' | 'retangulo' | 'circulo';

export const FORMAS_DISPONIVEIS: { tipo: FormaTipo; nome: string }[] = [
  { tipo: 'quadrado', nome: 'Quadrado' },
  { tipo: 'retangulo', nome: 'Retângulo' },
  { tipo: 'circulo', nome: 'Círculo' },
];

/** Forma solta sobre o encarte — arrastável, redimensionável e com cor própria. */
export interface FormaEncarte {
  id: string;
  tipo: FormaTipo;
  /** canto superior esquerdo e tamanho, em % do canvas (pode passar das bordas — o encarte recorta) */
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  /** cor sólida, ou cor inicial quando `gradiente` está ligado */
  cor: string;
  /** preenche com degradê linear de `cor` → `cor2` no ângulo `anguloGrad` */
  gradiente?: boolean;
  cor2?: string;
  /** direção do degradê em graus (CSS: 0 = pra cima, 90 = pra direita). Padrão 135. */
  anguloGrad?: number;
  /** giro em graus no sentido horário, em torno do centro (alça de girar) */
  rotacao?: number;
  /** raio dos cantos, em px no espaço do canvas (0 = reto). Não vale pra círculo. */
  raioBorda?: number;
  /** LEGADO: só usado pra migrar rascunhos antigos pro campo `z` em `normalizarLado`. */
  atras?: boolean;
  /** camada (ordem de empilhamento) — maior = mais pra frente. Compartilhada com produtos, imagens e textos. */
  z?: number;
}

const TAMANHO_INICIAL_FORMA: Record<FormaTipo, { wPct: number; hPct: number }> = {
  quadrado: { wPct: 22, hPct: 22 },
  retangulo: { wPct: 34, hPct: 16 },
  circulo: { wPct: 22, hPct: 22 },
};

export function criarForma(tipo: FormaTipo): FormaEncarte {
  return {
    id: `forma_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tipo,
    xPct: 39,
    yPct: 39,
    ...TAMANHO_INICIAL_FORMA[tipo],
    cor: '#e8850c', // laranja Ultra Popular (mesmo dos divisores)
    gradiente: false,
    cor2: '#ffd24a',
    anguloGrad: 135,
    raioBorda: 0,
    atras: false,
  };
}

// ── Guias / réguas (linhas de alinhamento, só ajudam a montar) ────────

export type GuiaOrientacao = 'horizontal' | 'vertical';

/** Linha de alinhamento arrastada da régua. Não aparece no PNG/PDF exportado. */
export interface GuiaEncarte {
  id: string;
  orientacao: GuiaOrientacao;
  /** posição em % do canvas — horizontal usa o eixo Y, vertical usa o eixo X */
  pos: number;
}

export function criarGuia(orientacao: GuiaOrientacao, pos: number): GuiaEncarte {
  return { id: `guia_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, orientacao, pos };
}

// ── Texto livre ──────────────────────────────────────────────────────

/**
 * Fontes disponíveis pro texto do encarte (Google Fonts). As 10 primeiras já
 * vêm no `src/index.css`; o resto é carregado sob demanda por
 * `carregarFontesEncarte()` (fontes.ts) quando o editor de encarte abre.
 */
export const FONTES_ENCARTE = [
  // básicas (já no index.css)
  'Montserrat', 'Inter', 'Poppins', 'Roboto', 'Lato', 'Raleway', 'Oswald', 'Anton', 'Bebas Neue', 'Playfair Display',
  // display / impacto (ótimas pra chamada de preço)
  'Archivo Black', 'Archivo Narrow', 'Fjalla One', 'Passion One', 'Alfa Slab One', 'Teko', 'Staatliches', 'Titan One',
  'Luckiest Guy', 'Bangers', 'Sigmar One', 'Bowlby One', 'Bowlby One SC', 'Squada One', 'Racing Sans One', 'Rammetto One',
  'Paytone One', 'Changa One', 'Francois One', 'Kanit', 'Saira Condensed', 'Saira Stencil One', 'Barlow Condensed',
  'Barlow Semi Condensed', 'Big Shoulders Display', 'League Gothic', 'Khand', 'Chango', 'Bungee', 'Bungee Inline',
  'Bungee Shade', 'Rubik Mono One', 'Rubik Dirt', 'Rubik Glitch', 'Monoton', 'Black Ops One', 'Faster One', 'Wallpoet',
  'Nabla', 'Rye', 'Ultra', 'Fredoka', 'Baloo 2', 'Baloo Bhai 2', 'Baloo Chettan 2', 'Chewy', 'Boogaloo', 'Lilita One',
  // sans
  'Open Sans', 'Nunito', 'Nunito Sans', 'Work Sans', 'Rubik', 'Manrope', 'DM Sans', 'Sora', 'Outfit', 'Josefin Sans',
  'Quicksand', 'Comfortaa', 'Varela Round', 'Signika', 'Cabin', 'Karla', 'Mukta', 'Heebo', 'Assistant', 'Exo 2',
  'Chakra Petch', 'Michroma', 'Orbitron', 'Audiowide', 'Russo One', 'Prompt', 'Mada', 'Jost', 'Figtree', 'Onest',
  'Roboto Condensed', 'PT Sans', 'PT Sans Narrow', 'Fira Sans', 'Fira Sans Condensed', 'Titillium Web', 'Cairo',
  'Overpass', 'Red Hat Display', 'Space Grotesk',
  // serif
  'Merriweather', 'Lora', 'PT Serif', 'Bitter', 'Roboto Slab', 'Arvo', 'Crimson Text', 'EB Garamond', 'Cormorant Garamond',
  'Libre Baskerville', 'Spectral', 'Domine', 'Frank Ruhl Libre', 'Zilla Slab', 'Rozha One', 'Yeseva One', 'Abril Fatface',
  'Cinzel', 'Cinzel Decorative', 'DM Serif Display', 'DM Serif Text', 'Bodoni Moda', 'Prata', 'Sorts Mill Goudy',
  'Playfair Display SC', 'Noto Serif Display', 'Vollkorn',
  // script / manuscrita
  'Pacifico', 'Lobster', 'Lobster Two', 'Dancing Script', 'Great Vibes', 'Satisfy', 'Kaushan Script', 'Permanent Marker',
  'Caveat', 'Caveat Brush', 'Shadows Into Light', 'Indie Flower', 'Amatic SC', 'Courgette', 'Sacramento', 'Cookie',
  'Yellowtail', 'Tangerine', 'Parisienne', 'Marck Script', 'Gochi Hand', 'Gloria Hallelujah', 'Nanum Pen Script',
  'Patrick Hand', 'Rock Salt', 'Homemade Apple', 'Damion', 'Allura', 'Alex Brush', 'Pinyon Script', 'Norican', 'Bad Script',
  'Neucha', 'Kalam', 'Fredericka the Great', 'Special Elite', 'Cutive Mono',
  // mono
  'JetBrains Mono', 'Fira Code', 'Space Mono', 'IBM Plex Mono', 'Roboto Mono', 'Source Code Pro',
];

export type TextoAlinhamento = 'left' | 'center' | 'right';

/** Caixa de texto solta sobre o encarte — arrastável, largura ajustável, fonte/cor/estilo próprios. */
export interface TextoEncarte {
  id: string;
  texto: string;
  /** canto superior esquerdo, em % do canvas */
  xPct: number;
  yPct: number;
  /** largura da caixa em % do canvas (altura acompanha o conteúdo) */
  wPct: number;
  /** giro em graus no sentido horário, em torno do centro (alça de girar) */
  rotacao?: number;
  /** tamanho da fonte em px no espaço do canvas (CANVAS_W = 480); escala no export */
  tamanho: number;
  fontFamily: string;
  cor: string;
  negrito: boolean;
  italico: boolean;
  alinhamento: TextoAlinhamento;
  /** texto automático (validade/endereço/limite por cliente): vai pra todas as páginas e o novo substitui o anterior */
  auto?: 'validade' | 'endereco' | 'limite';
  /** camada (ordem de empilhamento) — maior = mais pra frente. Compartilhada com produtos, imagens e formas. */
  z?: number;
}

export function criarTexto(fontFamily = 'Montserrat'): TextoEncarte {
  return {
    id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    texto: 'Novo texto',
    xPct: 28,
    yPct: 30,
    wPct: 44,
    tamanho: 24,
    fontFamily,
    cor: '#ffffff',
    negrito: true,
    italico: false,
    alinhamento: 'center',
  };
}

// ── Lado do encarte (frente / verso) ──────────────────────────────────

/**
 * Um lado do encarte. Frente e verso são independentes: cada um tem seus
 * produtos, posições, tema, estilo, grade, divisores, imagens e rodapé. O
 * verso nasce como cópia da frente e daí em diante é editado sozinho.
 */
export interface LadoEncarte {
  produtos: EncarteProduto[];
  estilo: EstiloEncarte;
  tema: string | null;
  grade: GradeId;
  /** grade Automática: começo/fim da área dos produtos, em % da altura (sem = padrão) */
  areaTopo?: number;
  areaBase?: number;
  divisores: DivisorEncarte[];
  imagens: ElementoImagem[];
  formas: FormaEncarte[];
  textos: TextoEncarte[];
  guias: GuiaEncarte[];
  rodape: { ativo: boolean; texto: string };
  /** Texto obrigatório por lei (remédio/leite): tamanho da letra e, se arrastado, posição. Sem = rodapé, letra padrão. */
  avisoLegal?: AjusteAvisoLegal | null;
  /** Qual parte do tema aparece quando o formato corta a imagem (0–100 em x/y; sem = centro). */
  fundoPos?: { x: number; y: number } | null;
}

/** Ajuste do texto obrigatório por lei. Sem xPct = fica no rodapé, largura toda. */
export interface AjusteAvisoLegal {
  escala?: number;
  xPct?: number;
  yPct?: number;
  wPct?: number;
  /** altura mínima da caixa em % (o texto nunca é cortado) */
  hPct?: number;
  /** cor do fundo (ex.: 'transparent', '#ffffff') — sem = branco quase opaco */
  fundo?: string;
  corTexto?: string;
}

export function criarLado(): LadoEncarte {
  return {
    produtos: [],
    estilo: { ...ESTILO_PADRAO },
    tema: null,
    grade: 'auto',
    divisores: [],
    imagens: [],
    formas: [],
    textos: [],
    guias: [],
    rodape: { ativo: false, texto: '5 unidades por cliente' },
  };
}

/**
 * `true` quando o lado ainda está do jeito que `criarLado()` devolve — nada
 * que o usuário tenha colocado. Usado pra NÃO sobrescrever um rascunho salvo
 * enquanto ele ainda está carregando: a "casca" inicial não pode gravar por
 * cima de trabalho de verdade que está no servidor.
 */
export function ladoVazio(l: LadoEncarte): boolean {
  return (
    l.produtos.length === 0 &&
    l.imagens.length === 0 &&
    (l.formas?.length ?? 0) === 0 &&
    (l.textos?.length ?? 0) === 0 &&
    l.divisores.length === 0 &&
    !l.tema &&
    (l.grade === 'livre' || l.grade === 'auto') &&
    !l.rodape.ativo
  );
}

export function clonarLado(l: LadoEncarte): LadoEncarte {
  return {
    produtos: l.produtos.map((p) => ({ ...p })),
    estilo: { ...l.estilo },
    tema: l.tema,
    fundoPos: l.fundoPos ? { ...l.fundoPos } : l.fundoPos,
    grade: l.grade,
    divisores: l.divisores.map((d) => ({ ...d })),
    imagens: l.imagens.map((im) => ({ ...im })),
    formas: (l.formas ?? []).map((f) => ({ ...f })),
    textos: (l.textos ?? []).map((t) => ({ ...t })),
    guias: (l.guias ?? []).map((g) => ({ ...g })),
    rodape: { ...l.rodape },
  };
}

// ── Camadas (ordem de empilhamento compartilhada) ────────────────────

/**
 * Todo elemento reordenável (produto, imagem, forma, texto) carrega um `z`.
 * O canvas empilha tudo por esse número — maior = mais pra frente — em vez de
 * usar camadas fixas por tipo. Divisores, rodapé e guias ficam fora disso.
 */
export type CamadaTipo = 'produto' | 'imagem' | 'forma' | 'texto';

/** Um elemento da seleção múltipla (Shift+clique no canvas ou caixinha na lista Selecionados). */
export type MembroGrupo = { tipo: CamadaTipo; id: string | number };

/** Nova posição de um elemento num arraste de seleção múltipla (Shift+clique). */
export interface PosicaoGrupo {
  tipo: CamadaTipo;
  id: string | number;
  xPct: number;
  yPct: number;
  /** só produto: nome/descrição solto anda junto com o card */
  nomeDescricaoAjuste?: AjusteNomeDescricao | null;
}

/** Maior `z` entre os elementos reordenáveis do lado; -1 se não houver nenhum. */
export function maiorZ(l: LadoEncarte): number {
  const zs = [
    ...l.produtos.map((p) => p.z ?? 0),
    ...l.imagens.map((im) => im.z ?? 0),
    ...(l.formas ?? []).map((f) => f.z ?? 0),
    ...(l.textos ?? []).map((t) => t.z ?? 0),
  ];
  return zs.length ? Math.max(...zs) : -1;
}

/**
 * Rascunho/encarte antigo não tem `z`. Distribui um `z` sequencial seguindo
 * exatamente a pilha visual de antes — formas "atrás", produtos, imagens,
 * formas da frente, textos por cima — pra nada pular de lugar ao abrir.
 * Se todos os elementos já têm `z`, não mexe.
 */
function comCamadasNormalizadas(l: LadoEncarte): LadoEncarte {
  const formas = l.formas ?? [];
  const textos = l.textos ?? [];
  const jaTem = [...l.produtos, ...l.imagens, ...formas, ...textos].every(
    (e) => typeof (e as { z?: number }).z === 'number',
  );
  if (jaTem) return l;

  const ordem: string[] = [
    ...formas.filter((f) => f.atras).map((f) => `forma:${f.id}`),
    ...l.produtos.map((p) => `produto:${p.product.id}`),
    ...l.imagens.map((im) => `imagem:${im.id}`),
    ...formas.filter((f) => !f.atras).map((f) => `forma:${f.id}`),
    ...textos.map((t) => `texto:${t.id}`),
  ];
  const rank = new Map(ordem.map((chave, i) => [chave, i]));

  return {
    ...l,
    produtos: l.produtos.map((p) => ({ ...p, z: rank.get(`produto:${p.product.id}`) ?? 0 })),
    imagens: l.imagens.map((im) => ({ ...im, z: rank.get(`imagem:${im.id}`) ?? 0 })),
    formas: formas.map((f) => ({ ...f, z: rank.get(`forma:${f.id}`) ?? 0 })),
    textos: textos.map((t) => ({ ...t, z: rank.get(`texto:${t.id}`) ?? 0 })),
  };
}

/** Preenche campos novos (`formas`, `textos`, `guias`, opções de etiqueta, camadas `z`) em lados antigos. */
export const normalizarLado = (l: LadoEncarte): LadoEncarte =>
  comCamadasNormalizadas({
    ...l,
    formas: l.formas ?? [],
    textos: l.textos ?? [],
    guias: l.guias ?? [],
    estilo: { ...ESTILO_PADRAO, ...l.estilo },
  });

// ── Leve e Pague (encarte Ultra 10 / Big 10) ────────────────────────────

export const formatarPreco = (n: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Liga o "Leve N, Pague R$ valor" em todos os produtos (menos os ocultos):
 * N = valor ÷ preço unitário (arredondado), no mínimo 1 — produto caro ou
 * sem preço entra como "Leve 1" e a loja ajusta o N em Detalhes (pedido do
 * José, 14/12). O preço unitário é guardado pra voltar.
 */
/** Tamanho do preço deste produto: o escolhido no slider ou, sem escolha, 75% no Leve e Pague (o selo é grande). */
export function escalaPrecoDe(p: Pick<EncarteProduto, 'escalaPreco' | 'leve'>): number {
  return p.escalaPreco ?? (p.leve && p.leve >= 1 ? 0.75 : 1);
}

export function aplicarLevePague(produtos: EncarteProduto[], valor: number): { produtos: EncarteProduto[]; aplicados: number } {
  let aplicados = 0;
  const lista = produtos.map((p) => {
    if (p.oculto) return p;
    const unit = precoNumero(p.precoAntesLeve ?? p.precoOferta);
    const n = unit ? Math.min(99, Math.max(1, Math.round(valor / unit))) : 1;
    aplicados++;
    return { ...p, leve: n, precoAntesLeve: p.precoAntesLeve ?? p.precoOferta, precoOferta: formatarPreco(valor) };
  });
  return { produtos: lista, aplicados };
}

/** Desliga o Leve e Pague e devolve o preço unitário de antes. */
export function removerLevePague(produtos: EncarteProduto[]): EncarteProduto[] {
  return produtos.map((p) => {
    if (!p.leve && !p.precoAntesLeve) return p;
    const { leve: _l, precoAntesLeve, ...resto } = p;
    return { ...resto, precoOferta: precoAntesLeve ?? p.precoOferta };
  });
}

// ── Ordenar por preço ─────────────────────────────────────────────────

/** "R$ 1.234,56" / "12,99" / "12.99" → número; vazio/inválido → null. */
export function precoNumero(v: string): number | null {
  let s = (v || '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Ordena os produtos por preço SEM mexer no layout: as posições (lugares)
 * que já existem continuam as mesmas, só os produtos trocam de lugar entre
 * si, na ordem de leitura (linha de cima pra baixo, esquerda pra direita).
 * Card em destaque só troca com destaque (tamanho diferente). Produto oculto
 * e produto sem preço não se mexem / vão pro fim.
 */
export function ordenarPorPreco(produtos: EncarteProduto[], ordem: 'asc' | 'desc', alturaLinhaPct = 4): EncarteProduto[] {
  // Mesma linha = topo a menos de meia altura do card (como na grade Automática).
  // Antes era 2% fixo: card arrastado um pouco pra cima/baixo virava "outra
  // linha" e a ordem saía trocada.
  // Desconto em % (ex.: "20%") não é preço em R$: vai depois dos preços, entre si por %.
  const ehPct = (p: EncarteProduto) => /%\s*$/.test(p.precoOferta || '');
  const comparaPreco = (a: EncarteProduto, b: EncarteProduto) => {
    if (ehPct(a) !== ehPct(b)) {
      const semPreco = (p: EncarteProduto) => precoNumero(p.precoOferta) == null;
      if (semPreco(a) || semPreco(b)) return semPreco(a) ? 1 : -1;
      return ehPct(a) ? 1 : -1;
    }
    const pa = precoNumero(a.precoOferta);
    const pb = precoNumero(b.precoOferta);
    if (pa == null && pb == null) return 0;
    if (pa == null) return 1;
    if (pb == null) return -1;
    return ordem === 'asc' ? pa - pb : pb - pa;
  };

  const resultado = [...produtos];
  for (const destaque of [false, true]) {
    const idx = resultado
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => !p.oculto && !!p.emDestaque === destaque);
    if (idx.length < 2) continue;
    const lugares = ordenarPorLeitura(idx.map(({ p }) => ({ xPct: p.xPct, yPct: p.yPct })), alturaLinhaPct);
    const ordenados = idx.map(({ p }) => p).sort(comparaPreco);
    // reescreve nas mesmas posições do array (mantém a lista "Selecionados")
    const slotsArray = idx.map(({ i }) => i);
    const porLugar = ordenados.map((p, k) => {
      const { xPct, yPct } = lugares[k];
      // nome/descrição solto (em % do canvas) anda junto com o card
      const nd = p.nomeDescricaoAjuste;
      return {
        ...p,
        xPct,
        yPct,
        nomeDescricaoAjuste: nd ? { ...nd, xPct: nd.xPct + (xPct - p.xPct), yPct: nd.yPct + (yPct - p.yPct) } : nd,
      };
    });
    // a ordem do array segue a ordem de leitura nova
    slotsArray.sort((a, b) => a - b).forEach((pos, k) => { resultado[pos] = porLugar[k]; });
  }
  return resultado;
}

/**
 * Centraliza o BLOCO de produtos na largura da folha: mede de onde começa o
 * card mais à esquerda até onde termina o mais à direita e empurra todos
 * juntos (a mesma distância) pra sobrar o mesmo espaço dos dois lados.
 * Ninguém muda de lugar em relação aos outros. Produto oculto não conta.
 */
export function centralizarProdutosNaLargura(produtos: EncarteProduto[], escalaCard: number): EncarteProduto[] {
  const vis = produtos.filter((p) => !p.oculto);
  if (!vis.length) return produtos;
  const base = ((CARD_W * (escalaCard || 1)) / CANVAS_W) * 100;
  const largura = (p: EncarteProduto) => (p.emDestaque ? base * 2.2 : base) * (p.escalaCardProprio ?? 1);
  const esq = Math.min(...vis.map((p) => p.xPct));
  const dir = Math.max(...vis.map((p) => p.xPct + largura(p)));
  const dx = 50 - (esq + dir) / 2;
  if (Math.abs(dx) < 0.05) return produtos;
  return produtos.map((p) => {
    const nd = p.nomeDescricaoAjuste;
    return { ...p, xPct: p.xPct + dx, nomeDescricaoAjuste: nd ? { ...nd, xPct: nd.xPct + dx } : nd };
  });
}

// ── Ordem de leitura ──────────────────────────────────────────────────

/**
 * Põe os produtos na ordem em que aparecem NA TELA (linha de cima pra baixo,
 * esquerda pra direita). A grade Automática realinha seguindo essa ordem,
 * então quem o usuário arrastou fica no lugar que ele escolheu em vez de
 * voltar pra ordem em que foi adicionado. `alturaLinhaPct` = altura do card
 * em % (cards com o topo a menos de meia altura de distância = mesma linha).
 */
export function ordenarPorLeitura<T extends { xPct: number; yPct: number }>(produtos: T[], alturaLinhaPct: number): T[] {
  const tol = Math.max(1, alturaLinhaPct / 2);
  const porY = [...produtos].sort((a, b) => a.yPct - b.yPct);
  const linhas: T[][] = [];
  for (const p of porY) {
    const linha = linhas[linhas.length - 1];
    if (linha && p.yPct - linha[0].yPct < tol) linha.push(p);
    else linhas.push([p]);
  }
  return linhas.flatMap((l) => l.sort((a, b) => a.xPct - b.xPct));
}

// ── Próximo lugar na sequência ────────────────────────────────────────

/**
 * Lugar pro produto NOVO logo depois do último da sequência (ordem de
 * leitura), copiando o espaçamento que o usuário montou à mão: mesma linha
 * do último se ainda cabe, senão começa uma linha nova embaixo, na coluna
 * da esquerda. Antes ele procurava a 1ª célula vazia da grade padrão — com
 * os cards arrastados/espaçados, caía por cima dos outros lá em cima.
 * Não cabe na folha → `null` (quem chama usa o jeito antigo).
 */
export function proximaPosicaoNaSequencia(
  produtos: EncarteProduto[],
  formato: Formato,
  escalaCard: number,
  colsGrade: number,
  basePct: number = AREA_BASE_PADRAO,
): { xPct: number; yPct: number } | null {
  const canvasH = CANVAS_W / formato.ratio;
  const cwPct = ((CARD_W * escalaCard) / CANVAS_W) * 100;
  const chPct = ((CARD_H * escalaCard) / canvasH) * 100;
  const gapX = GAP_X * 100;
  const gapY = GAP_Y * 100;
  const visiveis = produtos.filter((p) => !p.oculto);
  if (!visiveis.length) return null;

  // linhas na ordem da tela
  const tol = Math.max(1, chPct / 2);
  const linhas: EncarteProduto[][] = [];
  for (const p of [...visiveis].sort((a, b) => a.yPct - b.yPct)) {
    const l = linhas[linhas.length - 1];
    if (l && p.yPct - l[0].yPct < tol) l.push(p);
    else linhas.push([p]);
  }
  linhas.forEach((l) => l.sort((a, b) => a.xPct - b.xPct));
  const ultima = linhas[linhas.length - 1];
  const largura = (p: EncarteProduto) => cwPct * (p.emDestaque ? 2.2 : 1);

  // colunas = a linha mais cheia de cards comuns (o "molde" que o usuário montou)
  const molde = linhas
    .map((l) => l.filter((p) => !p.emDestaque))
    .reduce((m, l) => (l.length > m.length ? l : m), [] as EncarteProduto[]);
  const colunasX = molde.map((p) => p.xPct);
  const passoX = colunasX.length > 1 ? (colunasX[colunasX.length - 1] - colunasX[0]) / (colunasX.length - 1) : cwPct + gapX;
  const maxCols = Math.max(colsGrade, colunasX.length);
  const cabeNaLargura = (x: number) => x >= -0.5 && x + cwPct <= 100.5;

  // 1) ainda tem espaço na última linha
  const ultimo = ultima[ultima.length - 1];
  if (!ultima.some((p) => p.emDestaque) && ultima.length < maxCols) {
    const x = colunasX[ultima.length] ?? ultimo.xPct + largura(ultimo) + (passoX - cwPct);
    const livre = x >= ultimo.xPct + largura(ultimo) - 0.5;
    if (livre && cabeNaLargura(x)) return { xPct: x, yPct: ultimo.yPct };
  }

  // 2) linha nova embaixo, com o mesmo passo entre linhas
  const passoY =
    linhas.length > 1
      ? ultima[0].yPct - linhas[linhas.length - 2][0].yPct
      : chPct + gapY;
  const y = ultima[0].yPct + Math.max(passoY, chPct * 0.5);
  if (y + chPct > 100 - Math.min(basePct, 2) + 0.5) return null;
  const x = colunasX[0] ?? ultima[0].xPct;
  return cabeNaLargura(x) ? { xPct: x, yPct: y } : null;
}
