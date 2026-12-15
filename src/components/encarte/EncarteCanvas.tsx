import { Fragment, useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { toast } from 'sonner';
import AvisoLegalEncarte from './AvisoLegalEncarte';
import { Lado, NOME_LADO, MAX_PAGINAS } from './ladosEncarte';
import {
  Undo2, Redo2, Type, Shapes, Save, Download, Package, Plus, Tag,
  ZoomIn, ZoomOut, Loader2, LayoutGrid, ChevronDown, Check, Copy, X, Image as ImageIcon, FileText,
  MessageCircle, Mail, Instagram, Square, Circle, RectangleHorizontal, Trash2, ArrowUp, ArrowDown, Ruler,
  Bold, Italic, AlignLeft, AlignCenter, AlignRight, Pencil, Minus, Shuffle, SquareRoundCorner, Blend, RotateCcw,
  BringToFront, SendToBack, RotateCw, BoxSelect, Wand2, ArrowLeftRight,
  ArrowUpDown, ArrowUpNarrowWide, ArrowDownWideNarrow,
  Pill,
} from 'lucide-react';
import { getProxyUrl, cn, clamp } from '../../lib/utils';
import EncarteProductCard from './EncarteProductCard';
import FontePicker from './FontePicker';
import EnderecoPicker from './EnderecoPicker';
import { useProporcaoImagem, caixaDoFundo, POSICAO_FUNDO_PADRAO } from './AjusteFundo';
import ValidadePicker from './ValidadePicker';
import LimitePicker from './LimitePicker';
import { textoComIcones } from './iconesTexto';
import { carregarFontesEncarte } from './fontes';
import { Formato } from './formatos';
import {
  EncarteProduto, EstiloEncarte, GradeId, GRADES, getGrade,
  DivisorEncarte, ElementoImagem, FUNDOS_BUILTIN, ehFundoBuiltin, CANVAS_W, CARD_W, CARD_H,
  FormaEncarte, FormaTipo, FORMAS_DISPONIVEIS,
  GuiaEncarte, GuiaOrientacao, criarGuia,
  TextoEncarte, TextoAlinhamento, criarTexto,
  AREA_TOPO_PADRAO, CamadaTipo, MembroGrupo, PosicaoGrupo, Canto, AjusteFotoProduto, AjusteNomeDescricao, AjusteAvisoLegal, protegerMedidaNoTexto, redimensionarFoto,
} from './encarteProduto';

const MIN_ELEMENTO = 4; // % do canvas — tamanho mínimo de um elemento e "alça" mínima que fica dentro do encarte (pra não sumir)
const SANGRIA = 100; // % — quanto um elemento pode passar da borda ao mover/redimensionar (sangria total pra fora do encarte)

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;

/** Para onde o botão "Compartilhar" pode mandar o PNG em alta qualidade. */
const DESTINOS_COMPARTILHAR = {
  whatsapp: { nome: 'WhatsApp', url: 'https://web.whatsapp.com/' },
  email: {
    nome: 'e-mail',
    url:
      'https://mail.google.com/mail/?view=cm&fs=1&su=' +
      encodeURIComponent('Encarte') +
      '&body=' +
      encodeURIComponent('Segue o encarte em anexo.'),
  },
  instagram: { nome: 'Instagram', url: 'https://www.instagram.com/' },
} as const;

type DestinoCompartilhar = keyof typeof DESTINOS_COMPARTILHAR;

const TAMANHO_TEXTO_MIN = 1;
const TAMANHO_TEXTO_MAX = 120;

const ICONE_ALINHAMENTO: Record<TextoAlinhamento, typeof AlignLeft> = {
  left: AlignLeft,
  center: AlignCenter,
  right: AlignRight,
};
const PROXIMO_ALINHAMENTO: Record<TextoAlinhamento, TextoAlinhamento> = {
  left: 'center',
  center: 'right',
  right: 'left',
};

const ICONE_FORMA: Record<FormaTipo, typeof Square> = {
  quadrado: Square,
  retangulo: RectangleHorizontal,
  circulo: Circle,
};

const REGUA_PX = 15; // espessura da régua em px (na escala 1x do canvas)

/** Passo "redondo" das marcas da régua, mirando ~20 divisões no eixo. */
function passoRegua(dimNominal: number): number {
  const alvo = dimNominal / 20;
  const escalas = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  return escalas.find((e) => e >= alvo) ?? 2000;
}

/** Marcas da régua num eixo: posição em % do canvas + rótulo em px nominais. */
function marcasRegua(dimNominal: number): { pct: number; label: number }[] {
  const passo = passoRegua(dimNominal);
  const marcas: { pct: number; label: number }[] = [];
  for (let v = 0; v <= dimNominal + 0.5; v += passo) {
    marcas.push({ pct: (v / dimNominal) * 100, label: Math.round(v) });
  }
  return marcas;
}

// ── Alinhamento inteligente (snap) ao arrastar produtos ──────────────
const SNAP_ALINHA = 1.3; // % do canvas: tolerância pra "grudar" numa borda/centro
const SNAP_DIST = 1.1; // % do canvas: tolerância pra igualar espaçamento
// Arraste de produto: tolerância em px DE TELA (convertida pra % no arraste).
// Em % fixo o ímã ficava forte demais com muitos produtos — quase todo ponto
// do encarte caía perto de alguma linha e o card não parava onde soltava.
const SNAP_PRODUTO_PX = 5;

/** Tolerâncias do alinhamento inteligente, em % do canvas, por eixo. */
interface TolSnap {
  alinhaX: number;
  alinhaY: number;
  distX: number;
  distY: number;
}
const TOL_PADRAO: TolSnap = { alinhaX: SNAP_ALINHA, alinhaY: SNAP_ALINHA, distX: SNAP_DIST, distY: SNAP_DIST };

interface MarcaEspaco {
  eixo: 'x' | 'y';
  /** coordenada perpendicular (%) onde desenhar as barras */
  perp: number;
  /** trechos [inicio, fim] em % ao longo do eixo — os dois vãos que ficaram iguais */
  segs: [number, number][];
}
interface ResultadoSnap {
  x: number;
  y: number;
  guiasV: number[];
  guiasH: number[];
  marcas: MarcaEspaco[];
}

/** Um retângulo de referência pro alinhamento inteligente (produto, ou
 * qualquer outra caixa — ex.: nome/descrição solto). */
interface CaixaRef {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

/**
 * Dado o alvo do arraste (canto sup. esq. da caixa, em %) e o tamanho dela,
 * encaixa em: bordas/centro das OUTRAS caixas e do canvas; e iguala o
 * espaçamento quando ela fica entre duas, ou repete o vão do par vizinho.
 * Genérico — cada "outra" caixa tem seu próprio tamanho (não precisa ser
 * todas iguais), usado tanto pra arrastar produtos quanto nome/descrição
 * soltos.
 */
function calcularSnapCaixa(
  alvoX: number,
  alvoY: number,
  cwA: number,
  chA: number,
  outros: CaixaRef[],
  tol: TolSnap = TOL_PADRAO,
): ResultadoSnap {
  let x = alvoX;
  let y = alvoY;
  const guiasV: number[] = [];
  const guiasH: number[] = [];
  const marcas: MarcaEspaco[] = [];

  // pares (minha-linha, linha-de-referência) pra encaixar borda↔borda / centro↔centro
  const paresX: [number, number][] = [
    [alvoX, 0], [alvoX + cwA / 2, 50], [alvoX + cwA, 100],
  ];
  const paresY: [number, number][] = [
    [alvoY, 0], [alvoY + chA / 2, 50], [alvoY + chA, 100],
  ];
  for (const p of outros) {
    paresX.push([alvoX, p.xPct], [alvoX + cwA / 2, p.xPct + p.wPct / 2], [alvoX + cwA, p.xPct + p.wPct]);
    paresY.push([alvoY, p.yPct], [alvoY + chA / 2, p.yPct + p.hPct / 2], [alvoY + chA, p.yPct + p.hPct]);
  }

  const encaixar = (pares: [number, number][], limite: number) => {
    let melhor = limite;
    let ajuste = 0;
    let ref = 0;
    for (const [meu, r] of pares) {
      const d = Math.abs(meu - r);
      if (d < melhor) { melhor = d; ajuste = r - meu; ref = r; }
    }
    return melhor < limite ? { ajuste, ref } : null;
  };

  const snapX = encaixar(paresX, tol.alinhaX);
  const alinhouX = !!snapX;
  if (snapX) { x = alvoX + snapX.ajuste; guiasV.push(snapX.ref); }

  const snapY = encaixar(paresY, tol.alinhaY);
  const alinhouY = !!snapY;
  if (snapY) { y = alvoY + snapY.ajuste; guiasH.push(snapY.ref); }

  // — espaçamento igual no eixo X (só se não alinhou em X) —
  if (!alinhouX) {
    const cy = y + chA / 2;
    const linha = outros
      .filter((p) => Math.abs(p.yPct + p.hPct / 2 - cy) < chA * 0.9)
      .map((p) => ({ l: p.xPct, r: p.xPct + p.wPct, c: p.xPct + p.wPct / 2 }))
      .sort((a, b) => a.c - b.c);
    const cx = alvoX + cwA / 2;
    let ok = false;
    for (let i = 0; i < linha.length - 1 && !ok; i++) {
      const A = linha[i];
      const B = linha[i + 1];
      if (A.c < cx && cx < B.c && B.l - A.r > cwA) {
        const centro = (A.r + B.l) / 2;
        if (Math.abs(cx - centro) < tol.distX) {
          x = centro - cwA / 2;
          marcas.push({ eixo: 'x', perp: cy, segs: [[A.r, x], [x + cwA, B.l]] });
          ok = true;
        }
      }
    }
    if (!ok) {
      const esq = linha.filter((v) => v.r <= alvoX + 0.5).sort((a, b) => b.r - a.r);
      if (esq.length >= 2) {
        const L = esq[0];
        const LL = esq[1];
        const g = L.l - LL.r;
        if (g > 0 && Math.abs(alvoX - (L.r + g)) < tol.distX) {
          x = L.r + g;
          marcas.push({ eixo: 'x', perp: cy, segs: [[LL.r, L.l], [L.r, x]] });
          ok = true;
        }
      }
      if (!ok) {
        const dir = linha.filter((v) => v.l >= alvoX + cwA - 0.5).sort((a, b) => a.l - b.l);
        if (dir.length >= 2) {
          const R = dir[0];
          const RR = dir[1];
          const g = RR.l - R.r;
          if (g > 0 && Math.abs(alvoX + cwA - (R.l - g)) < tol.distX) {
            x = R.l - g - cwA;
            marcas.push({ eixo: 'x', perp: cy, segs: [[x + cwA, R.l], [R.r, RR.l]] });
          }
        }
      }
    }
  }

  // — espaçamento igual no eixo Y (só se não alinhou em Y) —
  if (!alinhouY) {
    const cx = x + cwA / 2;
    const col = outros
      .filter((p) => Math.abs(p.xPct + p.wPct / 2 - cx) < cwA * 0.9)
      .map((p) => ({ t: p.yPct, b: p.yPct + p.hPct, c: p.yPct + p.hPct / 2 }))
      .sort((a, b) => a.c - b.c);
    const cy = alvoY + chA / 2;
    let ok = false;
    for (let i = 0; i < col.length - 1 && !ok; i++) {
      const A = col[i];
      const B = col[i + 1];
      if (A.c < cy && cy < B.c && B.t - A.b > chA) {
        const centro = (A.b + B.t) / 2;
        if (Math.abs(cy - centro) < tol.distY) {
          y = centro - chA / 2;
          marcas.push({ eixo: 'y', perp: cx, segs: [[A.b, y], [y + chA, B.t]] });
          ok = true;
        }
      }
    }
    if (!ok) {
      const cima = col.filter((v) => v.b <= alvoY + 0.5).sort((a, b) => b.b - a.b);
      if (cima.length >= 2) {
        const T = cima[0];
        const TT = cima[1];
        const g = T.t - TT.b;
        if (g > 0 && Math.abs(alvoY - (T.b + g)) < tol.distY) {
          y = T.b + g;
          marcas.push({ eixo: 'y', perp: cx, segs: [[TT.b, T.t], [T.b, y]] });
          ok = true;
        }
      }
      if (!ok) {
        const baixo = col.filter((v) => v.t >= alvoY + chA - 0.5).sort((a, b) => a.t - b.t);
        if (baixo.length >= 2) {
          const Bv = baixo[0];
          const BB = baixo[1];
          const g = BB.t - Bv.b;
          if (g > 0 && Math.abs(alvoY + chA - (Bv.t - g)) < tol.distY) {
            y = Bv.t - g - chA;
            marcas.push({ eixo: 'y', perp: cx, segs: [[y + chA, Bv.t], [Bv.b, BB.t]] });
          }
        }
      }
    }
  }

  return { x, y, guiasV, guiasH, marcas };
}

/**
 * Dado o alvo do arraste (canto sup. esq. do card, em %), encaixa em:
 * bordas/centro dos outros produtos e do canvas; e iguala o espaçamento
 * quando o produto fica entre dois, ou repete o vão do par vizinho.
 */
function calcularSnapProduto(
  alvoX: number,
  alvoY: number,
  arrastado: EncarteProduto,
  outros: EncarteProduto[],
  larguraPct: (p: EncarteProduto) => number,
  alturaPct: number,
  tol?: TolSnap,
): ResultadoSnap {
  const outrosCaixas: CaixaRef[] = outros.map((p) => ({ xPct: p.xPct, yPct: p.yPct, wPct: larguraPct(p), hPct: alturaPct }));
  return calcularSnapCaixa(alvoX, alvoY, larguraPct(arrastado), alturaPct, outrosCaixas, tol);
}

/**
 * Miniatura leve (redimensiona no canvas, sem re-renderizar o DOM) pro
 * histórico de encartes. Sai em JPEG: a lista guarda até 20 encartes com
 * frente + verso completos — miniatura em PNG inflava o registro à toa e
 * chegava a estourar a cota. JPEG a 0,72 numa imagem de ~240px é o bastante
 * pro cartãozinho da aba Encartes.
 */
function gerarThumbnail(canvas: HTMLCanvasElement, maxW = 240): string {
  const escala = Math.min(1, maxW / canvas.width);
  const w = Math.round(canvas.width * escala);
  const h = Math.round(canvas.height * escala);
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, 0, w, h);
  }
  return off.toDataURL('image/jpeg', 0.72);
}

/** Mini-diagrama da grade (cols × rows) pro seletor "Produtos por página". */
/** Ângulo final do giro: Shift trava de 15 em 15°; perto de 0/90/180/270 gruda sozinho. */
function ajustarGiro(graus: number, travar15: boolean): number {
  let g = ((graus % 360) + 540) % 360 - 180; // -180..180
  if (travar15) g = Math.round(g / 15) * 15;
  else {
    const reto = Math.round(g / 90) * 90;
    if (Math.abs(g - reto) <= 3) g = reto;
  }
  return g === -180 ? 180 : g;
}

/** Alça redonda abaixo do elemento selecionado: arraste em volta pra girar
 * (Shift = de 15 em 15°), 2 cliques volta pra 0°. O elemento pai precisa ser
 * o que leva o `rotate` — o centro do giro é o centro da caixa dele. */
function AlcaGirar({ rotacao, onGirar }: { rotacao: number; onGirar: (graus: number) => void }) {
  const st = useRef<{ cx: number; cy: number; a0: number; r0: number; pointerId: number } | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const angulo = (x: number, y: number, cx: number, cy: number) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  return (
    <div
      data-html2canvas-ignore="true"
      title="Girar (Shift = de 15 em 15°, 2 cliques volta ao normal)"
      className="absolute left-1/2 -bottom-9 -translate-x-1/2 flex flex-col items-center touch-none"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => { e.stopPropagation(); onGirar(0); }}
      onPointerDown={(e) => {
        e.stopPropagation();
        const caixa = e.currentTarget.parentElement?.getBoundingClientRect();
        if (!caixa) return;
        const cx = caixa.left + caixa.width / 2;
        const cy = caixa.top + caixa.height / 2;
        e.currentTarget.setPointerCapture(e.pointerId);
        st.current = { cx, cy, a0: angulo(e.clientX, e.clientY, cx, cy), r0: rotacao, pointerId: e.pointerId };
        setArrastando(true);
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!s || e.pointerId !== s.pointerId) return;
        onGirar(ajustarGiro(s.r0 + angulo(e.clientX, e.clientY, s.cx, s.cy) - s.a0, e.shiftKey));
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        st.current = null;
        setArrastando(false);
      }}
      onPointerCancel={() => { st.current = null; setArrastando(false); }}
    >
      <div className="w-px h-3 bg-emerald-400/70" />
      <div className="w-6 h-6 rounded-full bg-zinc-900 border border-emerald-500 text-emerald-400 flex items-center justify-center shadow-lg cursor-grab active:cursor-grabbing">
        <RotateCw className="w-3.5 h-3.5" />
      </div>
      {arrastando && (
        <span className="mt-1 px-1.5 py-0.5 rounded bg-zinc-900 text-[10px] font-bold text-emerald-300 whitespace-nowrap">{Math.round(rotacao)}°</span>
      )}
    </div>
  );
}

function MiniGrade({ cols, rows, ativa, auto }: { cols: number; rows: number; ativa: boolean; auto?: boolean }) {
  const base = cn(
    'w-full aspect-[4/3] rounded-md border p-1 transition-colors',
    ativa ? 'border-emerald-500/70 bg-emerald-500/10' : 'border-zinc-700 bg-zinc-800/50',
  );
  if (auto) {
    return (
      <div className={cn(base, 'flex items-center justify-center')}>
        <Wand2 className={cn('w-4 h-4', ativa ? 'text-emerald-400' : 'text-zinc-500')} />
      </div>
    );
  }
  if (cols < 1 || rows < 1) {
    return (
      <div className={cn(base, 'flex items-center justify-center')}>
        <Shuffle className={cn('w-4 h-4', ativa ? 'text-emerald-400' : 'text-zinc-500')} />
      </div>
    );
  }
  return (
    <div
      className={cn(base, 'grid gap-[3px]')}
      style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}
    >
      {Array.from({ length: cols * rows }).map((_, i) => (
        <div key={i} className={cn('rounded-[2px]', ativa ? 'bg-emerald-400/80' : 'bg-zinc-600')} />
      ))}
    </div>
  );
}

interface EncarteCanvasProps {
  backgroundUrl: string | null;
  /** qual parte do tema aparece quando o formato corta a imagem */
  fundoPos?: { x: number; y: number } | null;
  produtos: EncarteProduto[];
  estilo: EstiloEncarte;
  formato: Formato;
  grade: GradeId;
  divisores: DivisorEncarte[];
  imagens: ElementoImagem[];
  formas: FormaEncarte[];
  textos: TextoEncarte[];
  guias: GuiaEncarte[];
  rodape: { ativo: boolean; texto: string };
  /** Letra miúda que a lei obriga (remédio sem receita, leite) — fixa no pé, sempre no download. */
  avisosLegais?: { texto: string; destaque: string } | null;
  ajusteAvisoLegal?: AjusteAvisoLegal | null;
  onAjustarAvisoLegal?: (ajuste: AjusteAvisoLegal | null, opcoes?: { coalesce?: string }) => void;
  /** aviso legal (texto do rodapé) selecionado/solto — abre/fecha o painel lateral */
  onAvisoSelecionado?: (sel: boolean) => void;
  soltarAvisoToken?: number;
  ladoAtivo: Lado;
  temVerso: boolean;
  /** páginas que existem, na ordem (frente, verso, verso 2… até 8) */
  paginas: Lado[];
  produtoDetalhadoId: string | number | null;
  podeDesfazer: boolean;
  podeRefazer: boolean;
  onDesfazer: () => void;
  onRefazer: () => void;
  onAdicionarProdutos: () => void;
  /** "Add placa de preço" — gera uma plaquinha de impressão por produto do encarte. */
  onAdicionarPlacaPreco: () => void;
  onAbrirDetalhes: (id?: string | number) => void;
  onMoverProduto: (id: string | number | undefined, xPct: number, yPct: number) => void;
  /** Arraste da seleção múltipla (Shift+clique) — `chave` identifica o arraste (um passo de desfazer). */
  onMoverGrupo: (novas: PosicaoGrupo[], chave: string) => void;
  /** seleção múltipla — fica no EncarteBuilder pra a lista Selecionados também marcar produtos */
  grupo: MembroGrupo[];
  onGrupoChange: (grupo: MembroGrupo[]) => void;
  onAjustarFotoProduto: (id: string | number | undefined, ajuste: AjusteFotoProduto | null, opcoes?: { coalesce?: string }) => void;
  /** remédio (lista CMED)? — libera o botão da caixa genérica nas alças da foto */
  ehMedicamento?: (p: EncarteProduto["product"]) => boolean;
  /** troca a foto pela caixa genérica (ou volta a original) */
  onAlternarFotoGenerica?: (id: string | number | undefined) => void;
  onMoverPrecoProduto: (id: string | number | undefined, desloc: { x: number; y: number } | null, opcoes?: { coalesce?: string }) => void;
  /** Nome/descrição soltos — livres por todo o encarte (não presos ao card, ver `AjusteNomeDescricao`). */
  onAjustarNomeDescricao: (id: string | number | undefined, ajuste: AjusteNomeDescricao | null, opcoes?: { coalesce?: string }) => void;
  onMoverDivisor: (id: string, yPct: number) => void;
  onMoverImagem: (id: string, xPct: number, yPct: number) => void;
  onRedimensionarImagem: (id: string, patch: Partial<ElementoImagem>) => void;
  onRemoverImagem: (id: string) => void;
  /** Cola uma cópia de imagem (Ctrl+V). */
  onColarImagem: (imagem: ElementoImagem) => void;
  /** Forma nova do tipo dado, ou uma forma pronta (colar com Ctrl+V). */
  onAdicionarForma: (forma: FormaTipo | FormaEncarte) => void;
  onMoverForma: (id: string, xPct: number, yPct: number) => void;
  onRedimensionarForma: (id: string, patch: Partial<FormaEncarte>) => void;
  onDefinirCorForma: (id: string, cor: string) => void;
  onRemoverForma: (id: string) => void;
  /** Trazer pra frente / mandar pra trás um passo — vale pra produto, imagem, forma e texto. */
  onReordenarCamada: (alvo: { tipo: CamadaTipo; id: string | number }, direcao: 'frente' | 'tras') => void;
  onAdicionarTexto: (texto: TextoEncarte) => void;
  /** avisa qual texto está selecionado (o painel lateral de edição abre/fecha com isso) */
  onTextoSelecionado?: (id: string | null) => void;
  /** muda de valor quando o painel lateral pede pra soltar a seleção do texto */
  soltarTextoToken?: number;
  /** troca os produtos de lugar entre si pelo preço (layout fica igual) */
  onOrdenarPorPreco: (ordem: 'asc' | 'desc') => void;
  /** Empurra todos os produtos juntos pra ficarem no meio da folha (esq = dir). */
  onCentralizarProdutos: () => void;
  /** Leve e Pague (Ultra 10 / Big 10) em todo o encarte; `null` desliga. Devolve quantos produtos ligou. */
  onLevePague: (valor: number | null) => number;
  onMoverTexto: (id: string, xPct: number, yPct: number) => void;
  onRedimensionarTexto: (id: string, wPct: number) => void;
  onEditarTexto: (id: string, conteudo: string) => void;
  onEstilizarTexto: (id: string, patch: Partial<TextoEncarte>) => void;
  onRemoverTexto: (id: string) => void;
  onAdicionarGuia: (guia: GuiaEncarte) => void;
  onMoverGuia: (id: string, pos: number) => void;
  onRemoverGuia: (id: string) => void;
  onLimparGuias: () => void;
  onGradeChange: (grade: GradeId) => void;
  /** grade Automática: onde começam os produtos (% da altura) */
  areaTopo?: number;
  onAreaTopoChange: (v: number) => void;
  onAdicionarVerso: () => void;
  onRemoverVerso: (lado: Lado) => void;
  /** Imagem/forma/texto pra outra página, mesma posição e tamanho (só com verso ativo). */
  onEnviarElementoParaOutroLado: (tipo: 'imagem' | 'forma' | 'texto', id: string, modo: 'copiar' | 'mover', destino: Lado | 'todos') => void;
  onLadoChange: (lado: Lado) => void;
  /** "Salvar": manda o encarte (frente + verso) pra aba Encartes pra editar depois. */
  onSalvarEncarte: (imagemPreview: string) => Promise<void>;
  onExportado?: (imagemPreview: string) => void;
}

interface DragState {
  tipo: 'produto' | 'divisor';
  id: string | number | undefined;
  pointerId: number;
  startX: number;
  startY: number;
  origXPct: number;
  origYPct: number;
  moved: boolean;
  /** pointerdown começou dentro do bloco nome/descrição — ver nota em
   * `handlePointerUp` sobre o atraso do "abrir detalhes" nesse caso. */
  origemNomeDesc?: boolean;
  /** Nome/descrição solto do produto arrastado, como estava ANTES desse
   * arraste começar — usado pra andar junto com o card (ver `handlePointerMove`),
   * `null`/`undefined` se o produto não tem nome/descrição solto. */
  origNomeDescAjuste?: AjusteNomeDescricao | null;
  /** Arraste de produto mexe direto no DOM (`el`/`ndEl`) e só grava no
   * estado no `pointerup` — ver nota em `handlePointerMove`. */
  el?: HTMLElement;
  ndEl?: HTMLElement | null;
  finalX?: number;
  finalY?: number;
  finalNd?: AjusteNomeDescricao | null;
}

interface ImagemDragState {
  tipo: 'mover' | 'resize';
  canto?: Canto;
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  orig: ElementoImagem;
}

interface GuiaDragState {
  id: string;
  orientacao: GuiaOrientacao;
  pointerId: number;
  ultimaPos: number;
}

interface TextoDragState {
  tipo: 'mover' | 'resize-e' | 'resize-w';
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  orig: TextoEncarte;
  moved: boolean;
}

interface FormaDragState {
  tipo: 'mover' | 'resize';
  canto?: Canto;
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  orig: FormaEncarte;
}

interface NomeDescDragState {
  tipo: 'mover' | 'resize';
  id: string | number;
  pointerId: number;
  startX: number;
  startY: number;
  orig: AjusteNomeDescricao;
  /** altura atual (medida do DOM), só pra calcular o encaixe — não muda durante o arraste. */
  alturaPct: number;
  /** caixas dos OUTROS produtos (soltos ou no lugar padrão), medidas uma vez no início do gesto. */
  siblings: CaixaRef[];
  /** mexeu de verdade (não foi só um clique) — ver `handleNomeDescPointerUp`. */
  moved?: boolean;
}

export default function EncarteCanvas({
  backgroundUrl,
  fundoPos,
  produtos,
  estilo,
  formato,
  grade,
  divisores,
  imagens,
  formas,
  textos,
  rodape,
  avisosLegais = null,
  ajusteAvisoLegal = null,
  onAjustarAvisoLegal = () => {},
  onAvisoSelecionado,
  soltarAvisoToken,
  ladoAtivo,
  temVerso,
  paginas,
  produtoDetalhadoId,
  podeDesfazer,
  podeRefazer,
  onDesfazer,
  onRefazer,
  onAdicionarProdutos,
  onAdicionarPlacaPreco,
  onAbrirDetalhes,
  onMoverProduto,
  onMoverGrupo,
  grupo,
  onGrupoChange: setGrupo,
  onAjustarFotoProduto,
  ehMedicamento,
  onAlternarFotoGenerica,
  onMoverPrecoProduto,
  onAjustarNomeDescricao,
  onMoverDivisor,
  onMoverImagem,
  onRedimensionarImagem,
  onRemoverImagem,
  onAdicionarForma,
  onColarImagem,
  onMoverForma,
  onRedimensionarForma,
  onDefinirCorForma,
  onRemoverForma,
  onReordenarCamada,
  onAdicionarTexto,
  onOrdenarPorPreco,
  onCentralizarProdutos,
  onLevePague,
  onMoverTexto,
  onRedimensionarTexto,
  onEditarTexto,
  onEstilizarTexto,
  onRemoverTexto,
  onTextoSelecionado,
  soltarTextoToken,
  onEnviarElementoParaOutroLado,
  guias,
  onAdicionarGuia,
  onMoverGuia,
  onRemoverGuia,
  onLimparGuias,
  onGradeChange,
  areaTopo,
  onAreaTopoChange,
  onAdicionarVerso,
  onRemoverVerso,
  onLadoChange,
  onSalvarEncarte,
  onExportado,
}: EncarteCanvasProps) {
  const [exportando, setExportando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [gradeAberta, setGradeAberta] = useState(false);
  const [formasAberta, setFormasAberta] = useState(false);
  const propFundo = useProporcaoImagem(backgroundUrl);
  const [ordenarAberto, setOrdenarAberto] = useState(false);
  const [leveAberto, setLeveAberto] = useState(false);
  const [leveValor, setLeveValor] = useState('');
  const [formaSelecionadaId, setFormaSelecionadaId] = useState<string | null>(null);
  const [imagemSelecionadaId, setImagemSelecionadaId] = useState<string | null>(null);
  // Seleção leve do produto no canvas (contorno + setas de camada), independente
  // do painel de Detalhes. Um clique no produto seleciona; abrir Detalhes é outra coisa.
  const [produtoSelecionadoId, setProdutoSelecionadoId] = useState<string | number | null>(null);
  // Foto de um produto "solta" do lugar padrão do card (duplo clique nela) —
  // guarda o id do PRODUTO (só um por vez), igual às outras seleções.
  const [fotoSelecionadaId, setFotoSelecionadaId] = useState<string | number | null>(null);
  /** Caixa (em % do canvas) da foto solta selecionada — medida do DOM a cada
   * render, pra desenhar as alças numa camada acima de TODO o encarte (ver
   * `renderAlcasFoto`). */
  const [fotoCaixa, setFotoCaixa] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  const fotoResizeRef = useRef<{
    id: string | number; canto: Canto; pointerId: number; startX: number; startY: number;
    orig: AjusteFotoProduto; baseW: number; baseH: number;
  } | null>(null);
  // Nome/descrição de um produto soltos do lugar padrão do card (duplo
  // clique num dos dois) — mesmo esquema da foto, mas livre por todo o
  // encarte em vez de preso ao card.
  const [nomeDescSelecionadoId, setNomeDescSelecionadoId] = useState<string | number | null>(null);
  const [reguasVisiveis, setReguasVisiveis] = useState(false);
  const [fontesAberta, setFontesAberta] = useState(false);
  const [fonteNova, setFonteNova] = useState('Montserrat');
  // Barra de ferramentas: encolhe pra só ícones quando falta largura
  // (janela menor, ou o usuário alargou o painel lateral).
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [tbCompacta, setTbCompacta] = useState(false);
  const [textoSelecionadoId, setTextoSelecionadoId] = useState<string | null>(null);
  const [textoEditandoId, setTextoEditandoId] = useState<string | null>(null);

  // Carrega as fontes extras do encarte (as básicas já vêm no index.css).
  useEffect(() => { carregarFontesEncarte(); }, []);
  // Cancela o "abrir Detalhes" pendente (ver `handlePointerUp`) se o
  // componente desmontar no meio da espera pelo duplo clique.
  useEffect(() => () => {
    if (abrirDetalhesPendenteRef.current) clearTimeout(abrirDetalhesPendenteRef.current);
  }, []);
  // O painel lateral (TextoDetalhes, no Builder) segue a seleção do texto.
  useEffect(() => { onTextoSelecionado?.(textoSelecionadoId); }, [textoSelecionadoId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (soltarTextoToken) { setTextoSelecionadoId(null); setTextoEditandoId(null); } }, [soltarTextoToken]);
  // Texto apagado (painel, desfazer, troca de página): solta a seleção.
  useEffect(() => {
    if (textoSelecionadoId && !textos.some((t) => t.id === textoSelecionadoId)) setTextoSelecionadoId(null);
  }, [textos, textoSelecionadoId]);

  // Seleção múltipla (Shift+clique) — ver `tratarGrupoNoPointerDown`.

  // Ctrl/Cmd+C copia a imagem/forma/texto selecionado — ou as imagens, formas e textos da
  // seleção múltipla; Ctrl/Cmd+V cola cópias deslocadas (cada colada seguida
  // desloca um pouco mais) e já deixa elas selecionadas. Vale entre frente e
  // verso. Não intercepta quando o foco está num campo/texto em edição (aí
  // fica o copiar/colar normal).
  type ItemCopiado =
    | { tipo: 'forma'; item: FormaEncarte }
    | { tipo: 'texto'; item: TextoEncarte }
    | { tipo: 'imagem'; item: ElementoImagem };
  const areaTransferenciaRef = useRef<ItemCopiado[]>([]);
  const coladasSeguidasRef = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'c' && k !== 'v') return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)) return;

      if (k === 'c') {
        const ids = (tipo: CamadaTipo, unico: string | null) =>
          grupo.length ? grupo.filter((m) => m.tipo === tipo).map((m) => String(m.id)) : unico ? [unico] : [];
        const idsForma = ids('forma', formaSelecionadaId);
        const idsTexto = ids('texto', textoSelecionadoId);
        const idsImagem = ids('imagem', imagemSelecionadaId);
        const copiados: ItemCopiado[] = [
          ...imagens.filter((im) => idsImagem.includes(im.id)).map((item) => ({ tipo: 'imagem' as const, item })),
          ...formas.filter((f) => idsForma.includes(f.id)).map((item) => ({ tipo: 'forma' as const, item })),
          ...textos.filter((t) => idsTexto.includes(t.id)).map((item) => ({ tipo: 'texto' as const, item })),
        ];
        if (!copiados.length) return; // deixa o Ctrl+C normal (texto selecionado na página etc.)
        e.preventDefault();
        areaTransferenciaRef.current = copiados;
        coladasSeguidasRef.current = 0;
        const nomeUm = { forma: 'Forma copiada', texto: 'Texto copiado', imagem: 'Imagem copiada' } as const;
        const so = copiados.length === 1 ? nomeUm[copiados[0].tipo] : `${copiados.length} elementos copiados`;
        toast.success(so, { duration: 1200 });
        return;
      }

      const copia = areaTransferenciaRef.current;
      if (!copia.length) return;
      e.preventDefault();
      coladasSeguidasRef.current += 1;
      const desloc = 3 * coladasSeguidasRef.current;
      setProdutoSelecionadoId(null);
      setFotoSelecionadaId(null);
      setImagemSelecionadaId(null);
      setFormaSelecionadaId(null);
      setTextoSelecionadoId(null);
      setTextoEditandoId(null);
      const colados: MembroGrupo[] = copia.map((c, i) => {
        const sufixo = `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
        const posicao = { xPct: c.item.xPct + desloc, yPct: c.item.yPct + desloc };
        if (c.tipo === 'imagem') {
          const nova: ElementoImagem = { ...c.item, ...posicao, id: `img_${sufixo}` };
          onColarImagem(nova);
          return { tipo: 'imagem', id: nova.id };
        }
        if (c.tipo === 'forma') {
          const nova: FormaEncarte = { ...c.item, ...posicao, id: `forma_${sufixo}` };
          onAdicionarForma(nova);
          return { tipo: 'forma', id: nova.id };
        }
        const novo: TextoEncarte = { ...c.item, ...posicao, id: `txt_${sufixo}` };
        onAdicionarTexto(novo);
        return { tipo: 'texto', id: novo.id };
      });
      if (colados.length > 1) {
        setGrupo(colados);
      } else {
        setGrupo([]);
        if (colados[0].tipo === 'forma') setFormaSelecionadaId(String(colados[0].id));
        else if (colados[0].tipo === 'imagem') setImagemSelecionadaId(String(colados[0].id));
        else setTextoSelecionadoId(String(colados[0].id));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [formaSelecionadaId, textoSelecionadoId, imagemSelecionadaId, grupo, formas, textos, imagens, onAdicionarForma, onAdicionarTexto, onColarImagem]);
  // Linhas/marcas do alinhamento inteligente, mostradas só enquanto arrasta.
  const [snapVisual, setSnapVisual] = useState<{ v: number[]; h: number[]; marcas: MarcaEspaco[] }>({
    v: [],
    h: [],
    marcas: [],
  });
  const canvasRef = useRef<HTMLDivElement>(null);
  const outrasPaginas = paginas.filter((l) => l !== ladoAtivo);
  const tresPaginas = paginas.length > 2;
  const nomeOutroLado = (outrasPaginas[0] ? NOME_LADO[outrasPaginas[0]] : 'verso').toLowerCase();
  const tituloOutroLado = tresPaginas
    ? 'Copiar ou mover pra outra página (mesma posição e tamanho)'
    : `Clique: copiar pro ${nomeOutroLado} · Dois cliques: mover pro ${nomeOutroLado} (mesma posição e tamanho)`;
  /** Com 3 páginas o botão abre um menu pra escolher a página de destino. */
  const [menuOutroLado, setMenuOutroLado] = useState<
    { tipo: 'imagem' | 'forma' | 'texto'; id: string; desmarcar: () => void; x: number; y: number } | null
  >(null);
  const escolherOutroLado = (modo: 'copiar' | 'mover', destino: Lado | 'todos') => {
    const m = menuOutroLado;
    if (!m) return;
    setMenuOutroLado(null);
    onEnviarElementoParaOutroLado(m.tipo, m.id, modo, destino);
    const alvo = destino === 'todos' ? 'as outras páginas' : `o ${NOME_LADO[destino].toLowerCase()}`;
    if (modo === 'mover') m.desmarcar();
    toast.success(`${modo === 'copiar' ? 'Copiado' : 'Movido'} pra ${alvo}.`);
  };
  /** Botão de outro lado: clique simples copia, duplo clique move. O clique
   * simples espera 250ms pra ver se vem o segundo (senão copiaria e moveria). */
  const cliqueOutroLadoRef = useRef<{ chave: string; timer: number } | null>(null);
  const cliqueOutroLado = (tipo: 'imagem' | 'forma' | 'texto', id: string, desmarcar: () => void, e?: React.MouseEvent) => {
    if (tresPaginas) {
      const r = (e?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect();
      setMenuOutroLado({ tipo, id, desmarcar, x: r ? r.left : 100, y: r ? r.bottom + 4 : 100 });
      return;
    }
    const destino = outrasPaginas[0] ?? 'verso';
    const chave = `${tipo}:${id}`;
    const pendente = cliqueOutroLadoRef.current;
    if (pendente && pendente.chave === chave) {
      window.clearTimeout(pendente.timer);
      cliqueOutroLadoRef.current = null;
      onEnviarElementoParaOutroLado(tipo, id, 'mover', destino);
      desmarcar();
      toast.success(`Movido pro ${nomeOutroLado}.`);
      return;
    }
    if (pendente) window.clearTimeout(pendente.timer);
    const timer = window.setTimeout(() => {
      cliqueOutroLadoRef.current = null;
      onEnviarElementoParaOutroLado(tipo, id, 'copiar', destino);
      toast.success(`Copiado pro ${nomeOutroLado}.`);
    }, 250);
    cliqueOutroLadoRef.current = { chave, timer };
  };
  const dragRef = useRef<DragState | null>(null);
  /** "Abrir Detalhes" pendente (ver `handlePointerUp`) — cancelado se um
   * duplo clique no nome/descrição chegar antes dos 400ms (ver
   * `iniciarAjusteNomeDescricao`). */
  const abrirDetalhesPendenteRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Último clique parado que começou no nome/descrição (id + hora) — usado
   * por `handlePointerUp` pra detectar duplo clique NA MÃO (ver nota lá). */
  const ultimoCliqueNomeDescRef = useRef<{ id: string | number | undefined; time: number } | null>(null);
  const imgDragRef = useRef<ImagemDragState | null>(null);
  const guiaDragRef = useRef<GuiaDragState | null>(null);
  const formaDragRef = useRef<FormaDragState | null>(null);
  const textoDragRef = useRef<TextoDragState | null>(null);
  const nomeDescDragRef = useRef<NomeDescDragState | null>(null);

  const [downloadAberto, setDownloadAberto] = useState(false);
  const [zoom, setZoom] = useState(1);
  // Zoom "caber na tela": o encarte ocupa a área livre até a pessoa mexer no zoom.
  const previewRef = useRef<HTMLDivElement>(null);
  const [zoomManual, setZoomManual] = useState(false);
  const zoomQueCabe = useCallback(() => {
    const el = previewRef.current;
    if (!el) return 1;
    const w = el.clientWidth - 140; // folga lateral + miniaturas das páginas
    const h = el.clientHeight - 40;
    const z = Math.min(w / 480, h / (480 / formato.ratio));
    return clamp(Math.floor(z * 100) / 100, ZOOM_MIN, 1.6);
  }, [formato.ratio]);
  useEffect(() => {
    if (zoomManual) return;
    const el = previewRef.current;
    if (!el) return;
    const aplicar = () => setZoom(zoomQueCabe());
    aplicar();
    const ro = new ResizeObserver(aplicar);
    ro.observe(el);
    return () => ro.disconnect();
  }, [zoomManual, zoomQueCabe]);

  const ajustarZoom = (delta: number) => {
    setZoomManual(true);
    setZoom((z) => clamp(Math.round((z + delta) * 100) / 100, ZOOM_MIN, ZOOM_MAX));
  };

  // Observa a largura real da barra e alterna pro modo compacto (só ícones)
  // com histerese, pra não ficar piscando exatamente no limite.
  useEffect(() => {
    const el = toolbarRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      // histerese: vira compacta abaixo de 1120, volta a mostrar rótulos só acima de 1220
      setTbCompacta((atual) => (atual ? w < 1220 : w < 1120));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /**
   * Renderiza o canvas do encarte em alta resolução. O preview em tela é sempre
   * CANVAS_W (480px) de largura, não importa o formato — a escala leva pra
   * resolução nominal de cada formato (formatos.ts), não um valor fixo. É isso
   * que garante alta qualidade de verdade: A4 sai em ~2480px, não ~1440px.
   * O `zoom` da visualização não entra aqui: ele fica numa camada acima do
   * `canvasRef`, então o arquivo gerado sai sempre no tamanho real.
   *
   * `qualidade` multiplica essa escala nominal — usado no download de PNG/PDF
   * pra capturar em resolução bem acima do formato de referência (detalhe fino
   * de texto/ícones/gradiente), sem inflar o preview nem o compartilhar/salvar
   * (que priorizam arquivo leve pra WhatsApp/redes).
   */
  /** Espera dois frames — dá tempo do navegador terminar o reflow/repaint de
   * qualquer mudança de UI recente (ex.: fechar o menu de download) antes da
   * gente medir/capturar o elemento. Sem isso o html2canvas às vezes mede o
   * card com o layout ainda "em trânsito" e gera um canvas 0×0. */
  const esperarFrame = () =>
    new Promise<void>((resolve) => {
      // Aba em segundo plano não dispara frame: no máximo 200ms de espera.
      const t = setTimeout(resolve, 200);
      requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); resolve(); }));
    });

  /** O html2canvas não entende `transform` em elemento PAI do capturado: ele
   * pega a posição de cada palavra já ampliada pelo zoom da visualização, mas
   * desenha a fonte no tamanho real — o arquivo saía com buracos entre as
   * palavras e o preço desmontado (só voltava ao normal com F5, que reseta o
   * zoom). No documento clonado a gente desliga a camada de zoom antes da
   * medição; a tela não é tocada. */
  const semZoomNoClone = (doc: Document) => {
    doc.querySelectorAll<HTMLElement>('[data-encarte-zoom]').forEach((el) => {
      el.style.transform = 'none';
    });
  };

  /** Prepara o documento clonado antes da medição:
   * 1. trava o encarte no tamanho exato (480 × 480/proporção) — nada no
   *    clone pode espremer a caixa;
   * 2. carrega no clone as MESMAS fontes que a tela já usa. O clone é um
   *    documento novo: na 1ª exportação as fontes ainda não estavam
   *    carregadas nele, os textos saíam com fonte reserva (mais larga) e
   *    empurravam/espremiam os cards — PNG fino, fundo escuro, tudo
   *    comprimido; na 2ª já vinham do cache e dava certo. */
  const prepararClone = async (doc: Document, alvo: HTMLElement) => {
    semZoomNoClone(doc);
    alvo.style.width = `${CANVAS_W}px`;
    alvo.style.minWidth = `${CANVAS_W}px`;
    alvo.style.height = `${CANVAS_W / formato.ratio}px`;
    alvo.style.flexShrink = '0';
    alvo.style.aspectRatio = 'auto';
    try {
      const usadas = new Set<string>();
      document.fonts?.forEach((f) => { if (f.status === 'loaded') usadas.add(`${f.family}|${f.weight}|${f.style}`); });
      const pendentes: Promise<unknown>[] = [];
      doc.fonts?.forEach((f) => {
        if (f.status !== 'loaded' && usadas.has(`${f.family}|${f.weight}|${f.style}`)) pendentes.push(f.load().catch(() => null));
      });
      void doc.body?.offsetHeight; // força o layout, que dispara as fontes que faltarem
      await Promise.race([
        Promise.all([...pendentes, doc.fonts?.ready]),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
    } catch { /* sem FontFace API: segue como antes */ }
    // Só um respiro pro layout assentar. NÃO usar requestAnimationFrame do
    // clone: ele fica num iframe escondido e fora da tela, e alguns
    // navegadores nunca disparam o frame dele — a exportação travava.
    void doc.body?.offsetHeight;
    await new Promise((r) => setTimeout(r, 30));
  };

  /** Nenhuma captura pode ficar presa pra sempre (botão girando e nada
   * baixa): passou do limite, vira erro e cai na próxima tentativa. */
  const comLimite = <T,>(p: Promise<T>, ms: number): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Captura do encarte passou de ${ms / 1000}s.`)), ms);
      p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
    });

  const capturarCanvas = async (qualidade = 1) => {
    // Garante que as fontes (as ~140 do encarte carregam sob demanda) e as
    // imagens já estejam prontas antes de capturar — senão o export sai com
    // fonte de fallback ou foto faltando.
    try { await (document as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready; } catch { /* ignora */ }
    await esperarFrame();
    return comLimite(html2canvas(canvasRef.current as HTMLElement, {
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#000000',
      scale: (formato.width / CANVAS_W) * qualidade,
      imageTimeout: 20000,
      logging: false,
      onclone: prepararClone,
    }), 60000);
  };

  /** `capturarCanvas` às vezes mede o elemento no meio de um reflow e devolve
   * um canvas 0×0 (o `toDataURL` disso vira `"data:,"` — um arquivo de 0
   * bytes que não abre). Detecta esse caso e tenta de novo antes de desistir. */
  const renderParaCanvas = async (qualidade = 1) => {
    // Saiu vazio ou fora da proporção do formato (ex.: estreito/espremido)?
    // Captura de novo — é o que o usuário fazia na mão exportando 2 vezes.
    const proporcaoErrada = (c: HTMLCanvasElement) =>
      Math.abs(c.width / c.height - formato.ratio) / formato.ratio > 0.02;
    let canvas: HTMLCanvasElement | null = null;
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      if (canvas) { liberarCanvas(canvas); await esperarFrame(); }
      canvas = await capturarCanvas(qualidade);
      if (canvas.width > 0 && canvas.height > 0 && !proporcaoErrada(canvas)) return canvas;
      // eslint-disable-next-line no-console
      console.warn(`Export do encarte saiu ${canvas.width}×${canvas.height} (esperado proporção ${formato.ratio.toFixed(3)}), tentando de novo.`);
    }
    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      throw new Error('Canvas de exportação saiu vazio (0×0) mesmo após nova tentativa.');
    }
    return canvas;
  };

  /** Zera o canvas pra o navegador devolver a memória na hora. Cada export
   * do A4 aloca ~60MB de canvas; deixando pro GC, depois de alguns exports o
   * navegador batia no teto de memória de canvas e TODO export seguinte
   * falhava até recarregar a página. */
  const liberarCanvas = (canvas: HTMLCanvasElement | null) => {
    if (!canvas) return;
    canvas.width = 0;
    canvas.height = 0;
  };

  /** Captura o encarte e entrega o canvas pra `usar`, tentando de novo em
   * resolução menor se falhar (memória apertada, toBlob nulo, html2canvas
   * caindo no meio). Sempre libera o canvas no fim — sem isso o erro "Não foi
   * possível gerar o arquivo" grudava e só sumia com F5. */
  const comCanvasExport = async <T,>(
    qualidades: number[],
    usar: (canvas: HTMLCanvasElement) => Promise<T> | T,
  ): Promise<T> => {
    let ultimoErro: unknown = new Error('Nenhuma tentativa de exportação.');
    for (const qualidade of [...new Set(qualidades)]) {
      let canvas: HTMLCanvasElement | null = null;
      try {
        canvas = await renderParaCanvas(qualidade);
        return await usar(canvas);
      } catch (err) {
        ultimoErro = err;
        // eslint-disable-next-line no-console
        console.warn(`Export do encarte falhou em ${qualidade.toFixed(2)}x:`, err);
      } finally {
        liberarCanvas(canvas);
      }
      await esperarFrame();
    }
    throw ultimoErro;
  };

  // Multiplicador extra de resolução só pro download (PNG/PDF): até dobra a
  // captura em cima da escala nominal do formato. Compartilhar/salvar não
  // usam isso.
  //
  // `MAX_LADO_EXPORT` trava o maior lado do canvas final — sem isso, dobrar
  // o A4 (3508px de altura nominal) gera um canvas de ~7016px que estourava
  // memória em alguns navegadores e derrubava o html2canvas no meio da
  // captura, sempre com o erro genérico "Não foi possível gerar o arquivo"
  // (reproduzido em produção 2026-09-12, logo depois do boost ir ao ar).
  // Formatos pequenos (digital/quadrado/stories) têm folga de sobra e levam
  // o dobro inteiro; só o A4 fica abaixo de 2x pra caber no teto.
  const MAX_LADO_EXPORT = 4500;
  const qualidadeSegura = (boost: number) =>
    Math.min(boost, MAX_LADO_EXPORT / Math.max(formato.width, formato.height));
  const QUALIDADE_DOWNLOAD = qualidadeSegura(2);
  // Se a captura em alta falhar, cai pra resolução nominal e depois pra uma
  // mais leve — melhor um arquivo um pouco menor que o erro.
  const QUALIDADES_DOWNLOAD = [QUALIDADE_DOWNLOAD, 1, 0.6];
  const QUALIDADES_COMPARTILHAR = [1, 0.6];

  /** "Salvar": gera uma miniatura leve e manda o encarte inteiro pra aba Encartes. */
  const salvarEncarte = async () => {
    if (!canvasRef.current || salvando || exportando) return;
    setSalvando(true);
    try {
      const canvas = await html2canvas(canvasRef.current, {
        useCORS: true,
        backgroundColor: '#000000',
        scale: 480 / CANVAS_W,
        onclone: prepararClone,
      });
      const thumb = gerarThumbnail(canvas);
      liberarCanvas(canvas);
      await onSalvarEncarte(thumb);
      toast.success('Encarte salvo! Veja na aba Encartes pra editar depois.');
    } catch (err) {
      // Mostra o motivo (ex.: servidor recusou porque encartes salvos sumiriam).
      toast.error(`Não foi possível salvar o encarte: ${(err as Error)?.message || 'tente de novo.'}`);
    } finally {
      setSalvando(false);
    }
  };

  /** Converte o canvas em Blob (evita gerar uma data URL gigante em base64 —
   * no A4, em alta escala, isso passava de 30-40MB de string, e em alguns
   * navegadores/mobile o link de download saía truncado = arquivo corrompido
   * que não abre). Blob + Object URL é o caminho recomendado para arquivos
   * grandes gerados em canvas. */
  const canvasParaBlob = (canvas: HTMLCanvasElement) =>
    new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('sem blob'))), 'image/png');
    });

  const baixarBlob = (blob: Blob, nomeArquivo: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = nomeArquivo;
    link.href = url;
    link.click();
    // Revoga só depois do próximo tick — alguns navegadores agendam o download
    // de forma assíncrona e revogar cedo demais derruba o arquivo no meio.
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  // Página aberta sempre atualizada (o PDF troca de página no meio do export).
  const ladoAtivoRef = useRef(ladoAtivo);
  ladoAtivoRef.current = ladoAtivo;

  /** Abre a página `l` no editor e espera ela desenhar (render + fotos carregadas). */
  const abrirPaginaParaExport = async (l: Lado) => {
    if (ladoAtivoRef.current !== l) onLadoChange(l);
    for (let i = 0; i < 60 && ladoAtivoRef.current !== l; i++) await new Promise((r) => setTimeout(r, 50));
    await esperarFrame();
    const imgs = Array.from(canvasRef.current?.querySelectorAll('img') ?? []).filter((im) => !im.complete);
    await Promise.race([
      Promise.all(imgs.map((im) => new Promise((r) => {
        im.addEventListener('load', r, { once: true });
        im.addEventListener('error', r, { once: true });
      }))),
      new Promise((r) => setTimeout(r, 10000)),
    ]);
    await esperarFrame();
  };

  /** PDF com TODAS as páginas do encarte (frente + versos), uma por folha. */
  const baixarPdfTodasPaginas = async () => {
    const original = ladoAtivoRef.current;
    const toastId = toast.loading(`Gerando PDF: página 1 de ${paginas.length}...`);
    let pdf: jsPDF | null = null;
    let tamanho: [number, number] = [0, 0];
    let thumb = '';
    try {
      for (let i = 0; i < paginas.length; i++) {
        const l = paginas[i];
        toast.loading(`Gerando PDF: página ${i + 1} de ${paginas.length}...`, { id: toastId });
        await abrirPaginaParaExport(l);
        await comCanvasExport(QUALIDADES_DOWNLOAD, (canvas) => {
          if (!pdf) {
            // todas as folhas com o tamanho da primeira (se uma página cair pra
            // resolução menor, a imagem só é esticada pro mesmo tamanho)
            tamanho = [canvas.width, canvas.height];
            pdf = new jsPDF({
              orientation: canvas.width >= canvas.height ? 'landscape' : 'portrait',
              unit: 'px',
              format: tamanho,
              compress: true,
            });
          } else {
            pdf.addPage(tamanho, tamanho[0] >= tamanho[1] ? 'landscape' : 'portrait');
          }
          pdf.addImage(canvas, 'PNG', 0, 0, tamanho[0], tamanho[1], undefined, 'FAST');
          if (i === 0) thumb = gerarThumbnail(canvas);
        });
      }
      (pdf as jsPDF | null)?.save(`encarte-${formato.id}-${paginas.length}-paginas-${Date.now()}.pdf`);
      onExportado?.(thumb);
      toast.success(`PDF baixado com ${paginas.length} páginas!`, { id: toastId });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Falha ao gerar PDF de todas as páginas:', err);
      toast.error('Não foi possível gerar o PDF do encarte. Tente novamente.', { id: toastId });
    } finally {
      if (ladoAtivoRef.current !== original) onLadoChange(original);
    }
  };

  const baixar = async (tipo: 'png' | 'pdf') => {
    if (!canvasRef.current || exportando) return;
    setDownloadAberto(false);
    if (tipo === 'pdf' && paginas.length > 1) {
      setExportando(true);
      try { await baixarPdfTodasPaginas(); } finally { setExportando(false); }
      return;
    }
    setExportando(true);
    try {
      const thumb = await comCanvasExport(QUALIDADES_DOWNLOAD, async (canvas) => {
        const nomeBase = `encarte-${formato.id}-${ladoAtivo}-${Date.now()}`;

        if (tipo === 'png') {
          const blob = await canvasParaBlob(canvas);
          baixarBlob(blob, `${nomeBase}.png`);
        } else {
          const pdf = new jsPDF({
            orientation: canvas.width >= canvas.height ? 'landscape' : 'portrait',
            unit: 'px',
            format: [canvas.width, canvas.height],
            compress: true,
          });
          // Passa o <canvas> direto pro jsPDF em vez de uma data URL — mesmo
          // motivo do PNG: menos memória e sem string gigante no meio do caminho.
          // (sem perdas — mantém texto/bordas nítidos e fiéis ao original)
          pdf.addImage(canvas, 'PNG', 0, 0, canvas.width, canvas.height, undefined, 'FAST');
          pdf.save(`${nomeBase}.pdf`);
        }
        return gerarThumbnail(canvas);
      });

      onExportado?.(thumb);
      toast.success(tipo === 'png' ? 'PNG baixado!' : 'PDF baixado!');
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Falha ao exportar encarte:', err);
      toast.error('Não foi possível gerar o arquivo do encarte. Tente novamente.');
    } finally {
      setExportando(false);
    }
  };

  const compartilhar = async (destino: DestinoCompartilhar) => {
    if (!canvasRef.current || exportando) return;
    // A aba precisa abrir no próprio gesto do clique — se abrisse depois do
    // `await` do html2canvas, o bloqueador de pop-up mataria ela.
    const aba = window.open('about:blank', '_blank');
    setExportando(true);
    try {
      const { blob, thumb } = await comCanvasExport(QUALIDADES_COMPARTILHAR, async (canvas) => ({
        blob: await canvasParaBlob(canvas),
        thumb: gerarThumbnail(canvas),
      }));
      const nome = `encarte-${formato.id}-${ladoAtivo}-${Date.now()}.png`;
      const file = new File([blob], nome, { type: 'image/png' });
      onExportado?.(thumb);

      // Caminho ideal (celular e parte dos desktops): compartilhamento nativo
      // com o PNG já anexado — o sistema mostra WhatsApp, Instagram, e-mail etc.
      // e o usuário escolhe pra onde vai.
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Encarte', text: 'Encarte gerado no SmartPrice' });
          aba?.close();
          toast.success('Encarte pronto pra compartilhar!');
          return;
        } catch (err) {
          if ((err as DOMException)?.name === 'AbortError') {
            aba?.close();
            return; // usuário cancelou a folha de compartilhamento
          }
          // qualquer outro erro: cai no fluxo de baixar + abrir o site
        }
      }

      // Fallback (WhatsApp Web / Instagram Web / Gmail no navegador): baixa o
      // PNG e abre o site escolhido em outra aba pra anexar o arquivo.
      baixarBlob(blob, nome);

      const { nome: nomeDestino, url } = DESTINOS_COMPARTILHAR[destino];
      if (aba) aba.location.href = url;
      else window.open(url, '_blank', 'noopener');
      toast.success(`PNG baixado! Anexe o arquivo no ${nomeDestino} que abrimos em outra aba.`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Falha ao compartilhar encarte:', err);
      aba?.close();
      toast.error('Não foi possível preparar o encarte pra compartilhar.');
    } finally {
      setExportando(false);
    }
  };

  /**
   * Produto cujo card VISÍVEL (já com o scale) está sob o ponto (x, y) da
   * tela — o de cima na pilha, se mais de um. Usado pra decidir QUEM o
   * clique seleciona pela geometria real, não por qual elemento recebeu o
   * evento: sobras invisíveis de um card (layout sem o scale, etiqueta
   * transbordando, etc.) às vezes ficavam por cima do vizinho e o clique no
   * preço de um produto selecionava o do lado.
   */
  const produtoSobPonto = (x: number, y: number): { ep: EncarteProduto; wrapper: HTMLElement } | null => {
    const canvasEl = canvasRef.current;
    if (!canvasEl) return null;
    const cards = new Map<string, HTMLElement>();
    canvasEl.querySelectorAll<HTMLElement>('[data-produto-card]').forEach((el) => {
      cards.set(el.getAttribute('data-produto-card') || '', el);
    });
    const ordem = [...produtos].sort((a, b) => ((b.z ?? 0) - (a.z ?? 0)) || (String(a.product.id) < String(b.product.id) ? 1 : -1));
    for (const ep of ordem) {
      const card = cards.get(String(ep.product.id));
      const r = card?.getBoundingClientRect();
      if (card?.parentElement && r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return { ep, wrapper: card.parentElement };
      }
    }
    return null;
  };

  const iniciarDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    tipo: 'produto' | 'divisor',
    idEvento: string | number | undefined,
    xEvento: number,
    yEvento: number,
  ) => {
    let id = idEvento;
    let xPct = xEvento;
    let yPct = yEvento;
    let el: HTMLElement = e.currentTarget;
    if (tipo === 'produto') {
      const sob = produtoSobPonto(e.clientX, e.clientY);
      if (sob && sob.ep.product.id !== idEvento) {
        id = sob.ep.product.id;
        xPct = sob.ep.xPct;
        yPct = sob.ep.yPct;
        el = sob.wrapper;
      }
      if (id != null && tratarGrupoNoPointerDown(e, { tipo: 'produto', id })) return;
    }
    if (tipo === 'produto') {
      // produto vira o "selecionado" pras setas de camada; larga forma/texto/imagem
      setProdutoSelecionadoId(id ?? null);
      setFormaSelecionadaId(null);
      setTextoSelecionadoId(null);
      setImagemSelecionadaId(null);
      setFotoSelecionadaId(null);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    // O clique pode ter começado dentro do bloco nome/descrição (que agora
    // também arrasta o card inteiro, ver nota em `handlePointerUp`) — marca
    // pra saber se precisa esperar um possível duplo clique antes de abrir
    // os Detalhes do produto.
    const origemNomeDesc = tipo === 'produto'
      && (e.target as HTMLElement).closest?.('[data-nome-desc-caixa]')?.getAttribute('data-nome-desc-caixa') === String(id);
    // Guarda o nome/descrição solto (se houver) como estava ANTES desse
    // arraste — usado em `handlePointerMove` pra andar junto com o card
    // enquanto ele não estiver selecionado (ver nota lá).
    const origNomeDescAjuste = tipo === 'produto' ? produtos.find((p) => p.product.id === id)?.nomeDescricaoAjuste ?? null : null;
    // Caixa solta do nome/descrição (só existe quando `origNomeDescAjuste`) —
    // não anda junto se o próprio nome/descrição estiver selecionado.
    const ndEl = origNomeDescAjuste && nomeDescSelecionadoId !== id ? buscarNomeDescCaixaEl(id) : null;
    dragRef.current = {
      tipo,
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: xPct,
      origYPct: yPct,
      moved: false,
      origemNomeDesc,
      origNomeDescAjuste,
      el,
      ndEl,
    };
  };

  /** Só troca o estado das guias quando elas mudam de fato — no arraste de
   * produto, re-renderizar o canvas a cada pixel era o que deixava o card
   * atrasado em relação ao mouse. */
  const atualizarGuias = (r: { v: number[]; h: number[]; marcas: MarcaEspaco[] }) => {
    setSnapVisual((prev) => (JSON.stringify(prev) === JSON.stringify(r) ? prev : r));
  };

  // Dimensões do card em % do canvas — pro alinhamento inteligente.
  const canvasHpx = CANVAS_W / formato.ratio;
  const cardWbasePct = ((CARD_W * estilo.escalaCard) / CANVAS_W) * 100;
  const cardHpct = ((CARD_H * estilo.escalaCard) / canvasHpx) * 100;
  const larguraProdutoPct = (p: EncarteProduto) => (p.emDestaque ? cardWbasePct * 2.2 : cardWbasePct) * (p.escalaCardProprio ?? 1);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (moverGrupoNoPointerMove(e)) return;
    const st = dragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!st || !rect || e.pointerId !== st.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) < 4) return;
    st.moved = true;

    if (st.tipo === 'divisor') {
      onMoverDivisor(String(st.id), clamp(st.origYPct + (dy / rect.height) * 100, 0, 92));
      return;
    }

    const arrastado = produtos.find((p) => p.product.id === st.id);
    // Sangria: o card pode sair pelas bordas do encarte; só trava com uma
    // faixa mínima (MIN_ELEMENTO) ainda dentro pra continuar dando pra pegar.
    const larguraCard = arrastado ? larguraProdutoPct(arrastado) : cardWbasePct;
    const minX = MIN_ELEMENTO - larguraCard;
    const minY = MIN_ELEMENTO - cardHpct;
    const maxX = 100 - MIN_ELEMENTO;
    const maxY = 100 - MIN_ELEMENTO;
    const alvoX = clamp(st.origXPct + (dx / rect.width) * 100, minX, maxX);
    const alvoY = clamp(st.origYPct + (dy / rect.height) * 100, minY, maxY);

    // O card anda DIRETO no DOM durante o arraste; o estado (e o passo de
    // desfazer) só é gravado uma vez, no `pointerup`. Antes cada movimento
    // do mouse gravava no estado e re-renderizava o encarte inteiro — com
    // muitos produtos o card ficava pra trás do cursor.
    // Nome/descrição solto anda junto com o card — a menos que o próprio
    // nome/descrição esteja selecionado (ver `iniciarDrag`). Desloca pela
    // MESMA distância total do card desde o início do arraste, a partir da
    // posição original — evita acumular erro de arredondamento.
    const moverComNomeDesc = (finalX: number, finalY: number) => {
      st.finalX = finalX;
      st.finalY = finalY;
      if (st.el) {
        st.el.style.left = `${finalX}%`;
        st.el.style.top = `${finalY}%`;
      }
      if (st.origNomeDescAjuste && st.ndEl) {
        st.finalNd = {
          ...st.origNomeDescAjuste,
          xPct: st.origNomeDescAjuste.xPct + (finalX - st.origXPct),
          yPct: st.origNomeDescAjuste.yPct + (finalY - st.origYPct),
        };
        st.ndEl.style.left = `${st.finalNd.xPct}%`;
        st.ndEl.style.top = `${st.finalNd.yPct}%`;
      }
    };

    // Segurar Shift durante o arraste desliga o alinhamento inteligente.
    if (arrastado && !e.shiftKey) {
      const outros = produtos.filter((p) => p.product.id !== st.id && !p.oculto);
      const tolX = (SNAP_PRODUTO_PX / rect.width) * 100;
      const tolY = (SNAP_PRODUTO_PX / rect.height) * 100;
      const r = calcularSnapProduto(alvoX, alvoY, arrastado, outros, larguraProdutoPct, cardHpct, {
        alinhaX: tolX, alinhaY: tolY, distX: tolX, distY: tolY,
      });
      atualizarGuias({ v: r.guiasV, h: r.guiasH, marcas: r.marcas });
      moverComNomeDesc(clamp(r.x, minX, maxX), clamp(r.y, minY, maxY));
    } else {
      atualizarGuias({ v: [], h: [], marcas: [] });
      moverComNomeDesc(clamp(alvoX, minX, maxX), clamp(alvoY, minY, maxY));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>, aoClicar?: () => void) => {
    if (soltarGrupo(e)) return;
    const st = dragRef.current;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
    if (snapVisual.v.length || snapVisual.h.length || snapVisual.marcas.length) {
      setSnapVisual({ v: [], h: [], marcas: [] });
    }
    // Grava a posição final do arraste de produto (ver `handlePointerMove`) —
    // um passo de desfazer só pro card + nome/descrição solto.
    if (st?.moved && st.tipo === 'produto' && st.finalX != null && st.finalY != null) {
      onMoverProduto(st.id, st.finalX, st.finalY);
      if (st.finalNd) onAjustarNomeDescricao(st.id, st.finalNd, { coalesce: `mover-produto-${st.id ?? 'x'}` });
    }
    if (!st || st.moved) return;
    // Produto: abre os Detalhes de quem foi de fato clicado (pode não ser o
    // dono do elemento que recebeu o evento — ver `produtoSobPonto`).
    if (st.tipo === 'produto') aoClicar = () => onAbrirDetalhes(st.id);
    if (st.origemNomeDesc) {
      // Clique parado que começou no nome/descrição. O navegador não dá mais
      // pra confiar num `dblclick` nativo aqui: como esse pointerdown também
      // captura o ponteiro no card inteiro (pra poder arrastar — ver
      // `iniciarDrag`), o Chrome redireciona os eventos de mouse DERIVADOS
      // (click/dblclick) pro card, não pro slot — então o duplo clique é
      // detectado NA MÃO aqui: 2 cliques parados no MESMO produto dentro de
      // ~400ms viram um duplo clique. Só o primeiro clique adia o "abrir
      // Detalhes" (também 400ms) — se o segundo chegar antes, cancela e
      // solta o nome/descrição em vez de abrir o modal.
      const agora = Date.now();
      const ultimo = ultimoCliqueNomeDescRef.current;
      if (ultimo && ultimo.id === st.id && agora - ultimo.time < 400) {
        ultimoCliqueNomeDescRef.current = null;
        if (abrirDetalhesPendenteRef.current) {
          clearTimeout(abrirDetalhesPendenteRef.current);
          abrirDetalhesPendenteRef.current = null;
        }
        const ep = produtos.find((p) => p.product.id === st.id);
        if (ep) iniciarAjusteNomeDescricao(ep);
        return;
      }
      ultimoCliqueNomeDescRef.current = { id: st.id, time: agora };
      abrirDetalhesPendenteRef.current = setTimeout(() => {
        abrirDetalhesPendenteRef.current = null;
        aoClicar?.();
      }, 400);
      return;
    }
    aoClicar?.();
  };

  // ── Nome/descrição soltos (livres por todo o encarte) ────────────────
  // Acha a caixa (no lugar padrão OU já solta — as duas têm o mesmo
  // `data-nome-desc-caixa`) de um produto específico, pra medir seu retângulo
  // atual na tela sem depender de guardar posição de quem ainda não foi solto.
  const buscarNomeDescCaixaEl = (id: string | number | undefined): HTMLElement | null => {
    const canvasEl = canvasRef.current;
    if (!canvasEl) return null;
    const alvo = String(id);
    const nodes = canvasEl.querySelectorAll<HTMLElement>('[data-nome-desc-caixa]');
    for (const el of Array.from(nodes)) {
      if (el.getAttribute('data-nome-desc-caixa') === alvo) return el;
    }
    return null;
  };

  /** Caixas de nome/descrição de TODOS os outros produtos (soltos ou no
   * lugar padrão), em % do canvas — usado pro alinhamento inteligente. */
  const medirCaixasNomeDesc = (excetoId: string | number | undefined): CaixaRef[] => {
    const canvasEl = canvasRef.current;
    const canvasRect = canvasEl?.getBoundingClientRect();
    if (!canvasEl || !canvasRect || !canvasRect.width || !canvasRect.height) return [];
    const alvo = String(excetoId);
    const out: CaixaRef[] = [];
    canvasEl.querySelectorAll<HTMLElement>('[data-nome-desc-caixa]').forEach((el) => {
      if (el.getAttribute('data-nome-desc-caixa') === alvo) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      out.push({
        xPct: ((r.left - canvasRect.left) / canvasRect.width) * 100,
        yPct: ((r.top - canvasRect.top) / canvasRect.height) * 100,
        wPct: (r.width / canvasRect.width) * 100,
        hPct: (r.height / canvasRect.height) * 100,
      });
    });
    return out;
  };

  // ── Seleção múltipla (Shift+clique) ─────────────────────────────────
  // Shift+clique em produto, imagem, forma ou texto põe/tira ele do grupo
  // (o que já estava selecionado entra junto). Arrastar qualquer membro move
  // o grupo inteiro num passo só de desfazer. Clique simples num membro sem
  // arrastar, clique no fundo ou Esc desfazem o grupo.
  const mesmoMembro = (a: MembroGrupo, b: MembroGrupo) => a.tipo === b.tipo && String(a.id) === String(b.id);
  const noGrupo = (tipo: CamadaTipo, id: string | number | undefined) =>
    id != null && grupo.some((m) => mesmoMembro(m, { tipo, id }));
  const grupoDragRef = useRef<{
    pointerId: number; startX: number; startY: number; moved: boolean; chave: string;
    alvo: MembroGrupo; orig: (PosicaoGrupo & { wPct: number; hPct: number })[];
  } | null>(null);

  const selecaoAtual = (): MembroGrupo | null =>
    formaSelecionadaId ? { tipo: 'forma', id: formaSelecionadaId }
    : textoSelecionadoId ? { tipo: 'texto', id: textoSelecionadoId }
    : imagemSelecionadaId ? { tipo: 'imagem', id: imagemSelecionadaId }
    : produtoSelecionadoId != null ? { tipo: 'produto', id: produtoSelecionadoId }
    : null;

  const selecionarUnico = (m: MembroGrupo) => {
    desselecionarOutros();
    if (m.tipo === 'forma') setFormaSelecionadaId(String(m.id));
    else if (m.tipo === 'texto') setTextoSelecionadoId(String(m.id));
    else if (m.tipo === 'imagem') setImagemSelecionadaId(String(m.id));
    else setProdutoSelecionadoId(m.id);
  };

  const alternarNoGrupo = (m: MembroGrupo) => {
    const atual = selecaoAtual();
    const base = grupo.length ? grupo : atual ? [atual] : [];
    const novo = base.some((x) => mesmoMembro(x, m)) ? base.filter((x) => !mesmoMembro(x, m)) : [...base, m];
    desselecionarOutros();
    setTextoEditandoId(null);
    setNomeDescSelecionadoId(null);
    if (novo.length === 1) {
      setGrupo([]);
      selecionarUnico(novo[0]);
    } else {
      setGrupo(novo);
    }
  };

  /** Posição/tamanho atual de um membro, em % do canvas (texto não tem altura conhecida). */
  const medidaMembro = (m: MembroGrupo): (PosicaoGrupo & { wPct: number; hPct: number }) | null => {
    const igual = (id: string | number | undefined) => String(id) === String(m.id);
    if (m.tipo === 'produto') {
      const p = produtos.find((x) => igual(x.product.id));
      return p ? { ...m, xPct: p.xPct, yPct: p.yPct, wPct: larguraProdutoPct(p), hPct: cardHpct * (p.escalaCardProprio ?? 1), nomeDescricaoAjuste: p.nomeDescricaoAjuste ?? null } : null;
    }
    const lista: { id: string; xPct: number; yPct: number; wPct: number; hPct?: number }[] =
      m.tipo === 'forma' ? formas : m.tipo === 'texto' ? textos : imagens;
    const el = lista.find((x) => igual(x.id));
    return el ? { ...m, xPct: el.xPct, yPct: el.yPct, wPct: el.wPct, hPct: el.hPct ?? 0 } : null;
  };

  /** Chamado no pointerdown de cada elemento. Devolve true se a seleção
   * múltipla tratou o evento (aí o arraste individual não começa). */
  const tratarGrupoNoPointerDown = (e: React.PointerEvent<HTMLDivElement>, m: MembroGrupo): boolean => {
    if (e.shiftKey) {
      e.stopPropagation();
      alternarNoGrupo(m);
      return true;
    }
    if (grupo.length >= 2 && noGrupo(m.tipo, m.id)) {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      grupoDragRef.current = {
        pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false,
        chave: `${Date.now()}`, alvo: m,
        orig: grupo.map(medidaMembro).filter((x): x is NonNullable<typeof x> => x != null),
      };
      return true;
    }
    if (grupo.length) setGrupo([]);
    return false;
  };

  /** pointermove do arraste do grupo — true se estava arrastando o grupo. */
  const moverGrupoNoPointerMove = (e: React.PointerEvent<HTMLDivElement>): boolean => {
    const st = grupoDragRef.current;
    if (!st || e.pointerId !== st.pointerId) return false;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return true;
    if (!st.moved && Math.hypot(e.clientX - st.startX, e.clientY - st.startY) < 4) return true;
    st.moved = true;
    const dx = ((e.clientX - st.startX) / rect.width) * 100;
    const dy = ((e.clientY - st.startY) / rect.height) * 100;
    onMoverGrupo(
      st.orig.map(({ wPct, hPct, ...o }) => {
        const xPct = clamp(o.xPct + dx, MIN_ELEMENTO - wPct, 100 - MIN_ELEMENTO);
        const yPct = clamp(o.yPct + dy, o.tipo === 'texto' ? -40 : MIN_ELEMENTO - hPct, 100 - MIN_ELEMENTO);
        const nd = o.nomeDescricaoAjuste;
        return {
          ...o,
          xPct,
          yPct,
          ...(nd ? { nomeDescricaoAjuste: { ...nd, xPct: nd.xPct + (xPct - o.xPct), yPct: nd.yPct + (yPct - o.yPct) } } : {}),
        };
      }),
      st.chave,
    );
    return true;
  };

  /** pointerup do arraste do grupo — true se estava arrastando o grupo. */
  const soltarGrupo = (e: React.PointerEvent<HTMLDivElement>): boolean => {
    const st = grupoDragRef.current;
    if (!st || e.pointerId !== st.pointerId) return false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    grupoDragRef.current = null;
    // Clique parado num membro: sai do grupo e fica só ele selecionado.
    if (!st.moved) {
      setGrupo([]);
      selecionarUnico(st.alvo);
    }
    return true;
  };

  /** Selecionar tudo da página (botão ou Ctrl/Cmd+A): todos os produtos
   * visíveis, imagens, formas e textos entram no grupo — arrastar qualquer um
   * move tudo junto. */
  const selecionarTudo = () => {
    const todos: MembroGrupo[] = [
      ...produtos.filter((p) => !p.oculto && p.product.id != null).map((p) => ({ tipo: 'produto' as const, id: p.product.id! })),
      ...imagens.map((im) => ({ tipo: 'imagem' as const, id: im.id })),
      ...formas.map((fm) => ({ tipo: 'forma' as const, id: fm.id })),
      ...textos.map((t) => ({ tipo: 'texto' as const, id: t.id })),
    ];
    if (!todos.length) return;
    desselecionarOutros();
    setTextoEditandoId(null);
    setNomeDescSelecionadoId(null);
    if (todos.length === 1) { setGrupo([]); selecionarUnico(todos[0]); } else setGrupo(todos);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'a') return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable)) return;
      e.preventDefault();
      selecionarTudo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Esc desfaz a seleção múltipla; trocar de lado (frente/verso) também.
  useEffect(() => {
    if (!grupo.length) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setGrupo([]); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [grupo.length]);
  useEffect(() => { setGrupo([]); }, [ladoAtivo]);

  const desselecionarOutros = () => {
    setFormaSelecionadaId(null);
    setTextoSelecionadoId(null);
    setImagemSelecionadaId(null);
    setProdutoSelecionadoId(null);
    setFotoSelecionadaId(null);
  };

  /**
   * Duplo clique no nome/descrição (só quando ainda no lugar padrão): mede
   * a caixa onde ele está agora (relativa ao CANVAS INTEIRO, diferente da
   * foto que é relativa só ao card) e usa isso como ponto de partida do
   * ajuste manual — nasce exatamente onde já estava, sem pulo, mas já pode
   * ser arrastado livremente pra qualquer lugar do encarte.
   *
   * Não depende mais do evento nativo `onDoubleClick` do slot: como agora o
   * card inteiro também é arrastável a partir dessa área (ver `iniciarDrag`),
   * o card captura o ponteiro (`setPointerCapture`) já no primeiro toque —
   * e o Chrome redireciona os eventos de mouse DERIVADOS (click/dblclick)
   * pro elemento que capturou, não pro slot em si, então o navegador nunca
   * chegava a montar um `dblclick` de verdade nele. Em vez disso, quem
   * detecta o duplo clique é `handlePointerUp` (2 cliques parados no mesmo
   * produto dentro de ~400ms), chamando essa função direto por id.
   */
  const iniciarAjusteNomeDescricao = (ep: EncarteProduto) => {
    // Cancela o "abrir Detalhes" que o primeiro toque do duplo clique deixou
    // pendente (ver `handlePointerUp`) — sem isso, o modal de Detalhes abria
    // sozinho ~400ms depois de soltar o nome/descrição.
    if (abrirDetalhesPendenteRef.current) {
      clearTimeout(abrirDetalhesPendenteRef.current);
      abrirDetalhesPendenteRef.current = null;
    }
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;
    const canvasRect = canvasEl.getBoundingClientRect();
    const sRect = buscarNomeDescCaixaEl(ep.product.id)?.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height || !sRect) return;
    onAjustarNomeDescricao(ep.product.id, {
      xPct: ((sRect.left - canvasRect.left) / canvasRect.width) * 100,
      yPct: ((sRect.top - canvasRect.top) / canvasRect.height) * 100,
      wPct: (sRect.width / canvasRect.width) * 100,
    });
    setNomeDescSelecionadoId(ep.product.id ?? null);
    desselecionarOutros();
  };

  const iniciarNomeDescDrag = (e: React.PointerEvent<HTMLDivElement>, tipo: 'mover' | 'resize', ep: EncarteProduto) => {
    const ajuste = ep.nomeDescricaoAjuste;
    if (!ajuste) return;
    e.stopPropagation();
    setNomeDescSelecionadoId(ep.product.id ?? null);
    desselecionarOutros();
    e.currentTarget.setPointerCapture(e.pointerId);
    const canvasRect = canvasRef.current?.getBoundingClientRect();
    const caixaRect = buscarNomeDescCaixaEl(ep.product.id)?.getBoundingClientRect();
    const alturaPct = canvasRect && caixaRect && canvasRect.height ? (caixaRect.height / canvasRect.height) * 100 : 8;
    nomeDescDragRef.current = {
      tipo,
      id: ep.product.id as string | number,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      orig: ajuste,
      alturaPct,
      siblings: medirCaixasNomeDesc(ep.product.id),
    };
  };

  const handleNomeDescPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = nomeDescDragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!st || !rect || e.pointerId !== st.pointerId) return;
    const dxPct = ((e.clientX - st.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - st.startY) / rect.height) * 100;
    if (!st.moved && Math.hypot(e.clientX - st.startX, e.clientY - st.startY) < 4) return;
    st.moved = true;
    const o = st.orig;
    const chaveCoalesce = `nomedesc-${st.tipo}-${st.id}`;

    if (st.tipo === 'mover') {
      const alvoX = clamp(o.xPct + dxPct, MIN_ELEMENTO - o.wPct, 100 - MIN_ELEMENTO);
      const alvoY = clamp(o.yPct + dyPct, -40, 100 - MIN_ELEMENTO);
      if (!e.shiftKey) {
        const r = calcularSnapCaixa(alvoX, alvoY, o.wPct, st.alturaPct, st.siblings);
        setSnapVisual({ v: r.guiasV, h: r.guiasH, marcas: r.marcas });
        onAjustarNomeDescricao(st.id, { ...o, xPct: r.x, yPct: r.y }, { coalesce: chaveCoalesce });
      } else {
        if (snapVisual.v.length || snapVisual.h.length || snapVisual.marcas.length) setSnapVisual({ v: [], h: [], marcas: [] });
        onAjustarNomeDescricao(st.id, { ...o, xPct: alvoX, yPct: alvoY }, { coalesce: chaveCoalesce });
      }
      return;
    }

    // resize: largura pela borda direita (altura sempre automática, pelo conteúdo)
    const wPct = clamp(o.wPct + dxPct, MIN_ELEMENTO, 100 + SANGRIA - o.xPct);
    onAjustarNomeDescricao(st.id, { ...o, wPct }, { coalesce: chaveCoalesce });
  };

  const handleNomeDescPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const st = nomeDescDragRef.current;
    nomeDescDragRef.current = null;
    // Clique simples (sem arrastar) no nome/descrição solto também seleciona
    // o PRODUTO e abre os Detalhes, igual clicar no card. Sem isso, um
    // produto com nome E foto soltos não tinha como ser selecionado: o nome
    // selecionava só o nome, a foto só a foto.
    if (st && st.tipo === 'mover' && !st.moved) onAbrirDetalhes(st.id);
    if (snapVisual.v.length || snapVisual.h.length || snapVisual.marcas.length) setSnapVisual({ v: [], h: [], marcas: [] });
  };

  const iniciarImagemDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    tipo: 'mover' | 'resize',
    im: ElementoImagem,
    canto?: Canto,
  ) => {
    if (tipo === 'mover' && tratarGrupoNoPointerDown(e, { tipo: 'imagem', id: im.id })) return;
    e.stopPropagation();
    setImagemSelecionadaId(im.id);
    setFormaSelecionadaId(null);
    setTextoSelecionadoId(null);
    setProdutoSelecionadoId(null);
    setFotoSelecionadaId(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    imgDragRef.current = { tipo, canto, id: im.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, orig: im };
  };

  const handleImagemPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (moverGrupoNoPointerMove(e)) return;
    const st = imgDragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!st || !rect || e.pointerId !== st.pointerId) return;
    const dxPct = ((e.clientX - st.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - st.startY) / rect.height) * 100;
    const o = st.orig;

    if (st.tipo === 'mover') {
      // Sangria: a imagem pode sair pelas bordas — o encarte recorta o excesso.
      // Trava só com MIN_ELEMENTO ainda dentro pra não sumir de vez.
      onMoverImagem(
        st.id,
        clamp(o.xPct + dxPct, MIN_ELEMENTO - o.wPct, 100 - MIN_ELEMENTO),
        clamp(o.yPct + dyPct, MIN_ELEMENTO - o.hPct, 100 - MIN_ELEMENTO),
      );
      return;
    }

    // Redimensionar também passa das bordas e pode ficar maior que o encarte.
    let { xPct, yPct, wPct, hPct } = o;
    const oesteMax = o.xPct + o.wPct - MIN_ELEMENTO;
    const norteMax = o.yPct + o.hPct - MIN_ELEMENTO;
    if (st.canto === 'nw' || st.canto === 'sw') {
      xPct = clamp(o.xPct + dxPct, -SANGRIA, oesteMax);
      wPct = o.xPct + o.wPct - xPct;
    }
    if (st.canto === 'ne' || st.canto === 'se') {
      wPct = clamp(o.wPct + dxPct, MIN_ELEMENTO, 100 + SANGRIA - o.xPct);
    }
    if (st.canto === 'nw' || st.canto === 'ne') {
      yPct = clamp(o.yPct + dyPct, -SANGRIA, norteMax);
      hPct = o.yPct + o.hPct - yPct;
    }
    if (st.canto === 'sw' || st.canto === 'se') {
      hPct = clamp(o.hPct + dyPct, MIN_ELEMENTO, 100 + SANGRIA - o.yPct);
    }
    onRedimensionarImagem(st.id, { xPct, yPct, wPct, hPct });
  };

  const handleImagemPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (soltarGrupo(e)) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    imgDragRef.current = null;
  };

  // ── Formas: mesmo esquema de arraste/redimensionamento das imagens ──
  const iniciarFormaDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    tipo: 'mover' | 'resize',
    fm: FormaEncarte,
    canto?: Canto,
  ) => {
    if (tipo === 'mover' && tratarGrupoNoPointerDown(e, { tipo: 'forma', id: fm.id })) return;
    e.stopPropagation();
    setFormaSelecionadaId(fm.id);
    setTextoSelecionadoId(null);
    setImagemSelecionadaId(null);
    setProdutoSelecionadoId(null);
    setFotoSelecionadaId(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    formaDragRef.current = { tipo, canto, id: fm.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, orig: fm };
  };

  const handleFormaPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (moverGrupoNoPointerMove(e)) return;
    const st = formaDragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!st || !rect || e.pointerId !== st.pointerId) return;
    const dxPct = ((e.clientX - st.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - st.startY) / rect.height) * 100;
    const o = st.orig;

    if (st.tipo === 'mover') {
      // Liberdade total: a forma pode sair pelas bordas (sangria) — o encarte
      // recorta o excesso. Só trava com uma alça mínima ainda dentro pra não
      // sumir e ficar impossível de pegar de volta.
      onMoverForma(
        st.id,
        clamp(o.xPct + dxPct, MIN_ELEMENTO - o.wPct, 100 - MIN_ELEMENTO),
        clamp(o.yPct + dyPct, MIN_ELEMENTO - o.hPct, 100 - MIN_ELEMENTO),
      );
      return;
    }

    // Forma: sem limite de tamanho — nem mínimo nem máximo. O `0.01` é só uma
    // trava técnica pra largura/altura nunca zerar ou inverter (o que
    // quebraria o desenho), não um limite de verdade pro usuário perceber.
    let { xPct, yPct, wPct, hPct } = o;
    if (st.canto === 'nw' || st.canto === 'sw') {
      wPct = Math.max(0.01, o.xPct + o.wPct - (o.xPct + dxPct));
      xPct = o.xPct + o.wPct - wPct;
    }
    if (st.canto === 'ne' || st.canto === 'se') {
      wPct = Math.max(0.01, o.wPct + dxPct);
    }
    if (st.canto === 'nw' || st.canto === 'ne') {
      hPct = Math.max(0.01, o.yPct + o.hPct - (o.yPct + dyPct));
      yPct = o.yPct + o.hPct - hPct;
    }
    if (st.canto === 'sw' || st.canto === 'se') {
      hPct = Math.max(0.01, o.hPct + dyPct);
    }
    onRedimensionarForma(st.id, { xPct, yPct, wPct, hPct });
  };

  const handleFormaPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (soltarGrupo(e)) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    formaDragRef.current = null;
  };

  // ── Guias / réguas ─────────────────────────────────────────────────
  /** Posição do ponteiro no eixo pedido, em % do canvas (pode passar de 0..100). */
  const posPonteiroPct = (e: React.PointerEvent, eixo: 'x' | 'y') => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return eixo === 'x'
      ? ((e.clientX - rect.left) / rect.width) * 100
      : ((e.clientY - rect.top) / rect.height) * 100;
  };

  /** Puxou uma guia nova da régua (topo = vertical, lateral = horizontal). */
  const iniciarNovaGuia = (e: React.PointerEvent<HTMLDivElement>, orientacao: GuiaOrientacao) => {
    e.stopPropagation();
    const pos = clamp(posPonteiroPct(e, orientacao === 'vertical' ? 'x' : 'y'), 0, 100);
    const guia = criarGuia(orientacao, pos);
    onAdicionarGuia(guia);
    e.currentTarget.setPointerCapture(e.pointerId);
    guiaDragRef.current = { id: guia.id, orientacao, pointerId: e.pointerId, ultimaPos: pos };
  };

  /** Pegou uma guia já existente pra reposicionar. */
  const iniciarGuiaDrag = (e: React.PointerEvent<HTMLDivElement>, guia: GuiaEncarte) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    guiaDragRef.current = { id: guia.id, orientacao: guia.orientacao, pointerId: e.pointerId, ultimaPos: guia.pos };
  };

  const handleGuiaPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = guiaDragRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    // deixa passar um pouco das bordas: solta fora = apaga a guia
    const pos = clamp(posPonteiroPct(e, st.orientacao === 'vertical' ? 'x' : 'y'), -4, 104);
    st.ultimaPos = pos;
    onMoverGuia(st.id, pos);
  };

  const handleGuiaPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = guiaDragRef.current;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    guiaDragRef.current = null;
    if (st && (st.ultimaPos < 0.5 || st.ultimaPos > 99.5)) onRemoverGuia(st.id);
  };

  /** Uma forma no canvas — arrastar pelo corpo, redimensionar pelos 4 cantos. */
  const renderForma = (fm: FormaEncarte) => {
    const selecionada = fm.id === formaSelecionadaId;
    return (
      <div
        key={fm.id}
        className="absolute touch-none"
        style={{
          left: `${fm.xPct}%`,
          top: `${fm.yPct}%`,
          width: `${fm.wPct}%`,
          height: `${fm.hPct}%`,
          ...(fm.rotacao ? { transform: `rotate(${fm.rotacao}deg)` } : {}),
          // Sem zIndex forçado: a forma fica na camada que o `z` dela mandar,
          // pra as setas ↑ ↓ terem efeito visível na hora.
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={cn('w-full h-full cursor-grab active:cursor-grabbing', noGrupo('forma', fm.id) && 'outline outline-2 outline-dashed outline-sky-400')}
          style={{
            background: fm.gradiente
              ? `linear-gradient(${fm.anguloGrad ?? 135}deg, ${fm.cor}, ${fm.cor2 ?? fm.cor})`
              : fm.cor,
            borderRadius: fm.tipo === 'circulo' ? '50%' : `${fm.raioBorda ?? 0}px`,
          }}
          onPointerDown={(e) => iniciarFormaDrag(e, 'mover', fm)}
          onPointerMove={handleFormaPointerMove}
          onPointerUp={handleFormaPointerUp}
          onPointerCancel={handleFormaPointerUp}
        />

        {selecionada && (
          <>
            {/* Barra de cor / remover — não entra no PNG exportado.
                A ordem de camada é pelas setas ↑ ↓ da barra de ferramentas. */}
            <div
              data-html2canvas-ignore="true"
              className="absolute -top-9 left-0 flex items-center gap-1 bg-zinc-900 border border-zinc-700 rounded-lg px-1.5 py-1 shadow-lg"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <input
                type="color"
                value={fm.cor}
                onChange={(e) => onDefinirCorForma(fm.id, e.target.value)}
                title={fm.gradiente ? 'Cor inicial' : 'Cor da forma'}
                className="w-6 h-6 rounded cursor-pointer bg-transparent border-0 p-0"
              />
              <button
                onClick={() => onRedimensionarForma(fm.id, { gradiente: !fm.gradiente, cor2: fm.cor2 ?? '#ffd24a' })}
                title={fm.gradiente ? 'Desligar degradê' : 'Degradê'}
                className={cn('p-1 transition-colors', fm.gradiente ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-100')}
              >
                <Blend className="w-3.5 h-3.5" />
              </button>
              {fm.gradiente && (
                <>
                  <input
                    type="color"
                    value={fm.cor2 ?? '#ffd24a'}
                    onChange={(e) => onRedimensionarForma(fm.id, { cor2: e.target.value })}
                    title="Cor final"
                    className="w-6 h-6 rounded cursor-pointer bg-transparent border-0 p-0"
                  />
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    value={fm.anguloGrad ?? 135}
                    onChange={(e) => onRedimensionarForma(fm.id, { anguloGrad: Number(e.target.value) })}
                    title="Direção do degradê"
                    className="w-12 accent-emerald-500 cursor-pointer"
                  />
                </>
              )}
              {fm.tipo !== 'circulo' && (
                <>
                  <span className="w-px h-4 bg-zinc-700 mx-0.5" />
                  <SquareRoundCorner
                    className={cn('w-3.5 h-3.5 flex-shrink-0', (fm.raioBorda ?? 0) > 0 ? 'text-emerald-400' : 'text-zinc-500')}
                  />
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={1}
                    value={fm.raioBorda ?? 0}
                    onChange={(e) => onRedimensionarForma(fm.id, { raioBorda: Number(e.target.value) })}
                    title="Arredondar os cantos"
                    className="w-16 accent-emerald-500 cursor-pointer"
                  />
                  <span className="w-px h-4 bg-zinc-700 mx-0.5" />
                </>
              )}
              {temVerso && (
                <button
                  onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => cliqueOutroLado('forma', fm.id, () => setFormaSelecionadaId(null), e)}
                  title={tituloOutroLado}
                  className="p-1 text-zinc-400 hover:text-emerald-400 transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => { onRemoverForma(fm.id); setFormaSelecionadaId(null); }}
                title="Remover forma"
                className="p-1 text-zinc-400 hover:text-red-400 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {(['nw', 'ne', 'sw', 'se'] as Canto[]).map((canto) => (
              <div
                key={canto}
                onPointerDown={(e) => iniciarFormaDrag(e, 'resize', fm, canto)}
                onPointerMove={handleFormaPointerMove}
                onPointerUp={handleFormaPointerUp}
                onPointerCancel={handleFormaPointerUp}
                data-html2canvas-ignore="true"
                className={cn(
                  'absolute w-3 h-3 rounded-sm bg-emerald-500 border-2 border-white shadow',
                  canto === 'nw' && 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
                  canto === 'ne' && 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
                  canto === 'sw' && 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
                  canto === 'se' && 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
                )}
              />
            ))}
            <AlcaGirar rotacao={fm.rotacao ?? 0} onGirar={(rotacao) => onRedimensionarForma(fm.id, { rotacao })} />
          </>
        )}
      </div>
    );
  };

  // ── Textos ─────────────────────────────────────────────────────────
  const iniciarTextoDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    tipo: TextoDragState['tipo'],
    t: TextoEncarte,
  ) => {
    if (tipo === 'mover' && tratarGrupoNoPointerDown(e, { tipo: 'texto', id: t.id })) return;
    e.stopPropagation();
    setTextoSelecionadoId(t.id);
    setFormaSelecionadaId(null);
    setImagemSelecionadaId(null);
    setProdutoSelecionadoId(null);
    setFotoSelecionadaId(null);
    if (textoEditandoId && textoEditandoId !== t.id) setTextoEditandoId(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    textoDragRef.current = {
      tipo, id: t.id, pointerId: e.pointerId,
      startX: e.clientX, startY: e.clientY, orig: t, moved: false,
    };
  };

  const handleTextoPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (moverGrupoNoPointerMove(e)) return;
    const st = textoDragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!st || !rect || e.pointerId !== st.pointerId) return;
    const dxPct = ((e.clientX - st.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - st.startY) / rect.height) * 100;
    if (!st.moved && Math.abs(e.clientX - st.startX) + Math.abs(e.clientY - st.startY) < 3) return;
    st.moved = true;
    const o = st.orig;
    if (st.tipo === 'mover') {
      // Sangria: o texto também passa das bordas. No eixo Y a caixa não tem
      // altura conhecida, então limita o quanto pode subir pra não sumir.
      onMoverTexto(
        st.id,
        clamp(o.xPct + dxPct, MIN_ELEMENTO - o.wPct, 100 - MIN_ELEMENTO),
        clamp(o.yPct + dyPct, -40, 100 - MIN_ELEMENTO),
      );
    } else {
      // resize-e: largura pela borda direita (altura acompanha o texto)
      onRedimensionarTexto(st.id, clamp(o.wPct + dxPct, MIN_ELEMENTO, 100 + SANGRIA - o.xPct));
    }
  };

  const handleTextoPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (soltarGrupo(e)) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    textoDragRef.current = null;
  };

  const ajustarTamanhoTexto = (t: TextoEncarte, delta: number) =>
    onEstilizarTexto(t.id, { tamanho: clamp(t.tamanho + delta, TAMANHO_TEXTO_MIN, TAMANHO_TEXTO_MAX) });

  const estiloDoTexto = (t: TextoEncarte): React.CSSProperties => ({
    fontFamily: `'${t.fontFamily}', sans-serif`,
    fontSize: t.tamanho,
    lineHeight: 1.15,
    color: t.cor,
    fontWeight: t.negrito ? 800 : 400,
    fontStyle: t.italico ? 'italic' : 'normal',
    textAlign: t.alinhamento,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  });

  /** Uma caixa de texto no canvas — mover pelo corpo, editar com 2 cliques, largura pela borda direita. */
  const renderTexto = (t: TextoEncarte) => {
    const selecionada = t.id === textoSelecionadoId;
    const editando = t.id === textoEditandoId;
    return (
      <div
        key={t.id}
        className="absolute"
        style={{
          left: `${t.xPct}%`, top: `${t.yPct}%`, width: `${t.wPct}%`,
          ...(t.rotacao ? { transform: `rotate(${t.rotacao}deg)` } : {}),
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {editando ? (
          <textarea
            data-html2canvas-ignore="true"
            autoFocus
            value={t.texto}
            onChange={(e) => onEditarTexto(t.id, e.target.value)}
            onInput={(e) => {
              const el = e.currentTarget;
              el.style.height = 'auto';
              el.style.height = `${el.scrollHeight}px`;
            }}
            onBlur={() => {
              setTextoEditandoId(null);
              if (!t.texto.trim()) onRemoverTexto(t.id);
            }}
            onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.blur(); }}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-full bg-white/10 outline outline-1 outline-emerald-400 rounded-sm resize-none block"
            style={{ ...estiloDoTexto(t), minHeight: t.tamanho * 2.4 }}
          />
        ) : (
          <div
            className={cn('w-full cursor-move select-none', noGrupo('texto', t.id) && 'outline outline-2 outline-dashed outline-sky-400')}
            style={{ ...estiloDoTexto(t), minHeight: t.tamanho }}
            onPointerDown={(e) => iniciarTextoDrag(e, 'mover', t)}
            onPointerMove={handleTextoPointerMove}
            onPointerUp={handleTextoPointerUp}
            onPointerCancel={handleTextoPointerUp}
            onDoubleClick={() => { setTextoSelecionadoId(t.id); setTextoEditandoId(t.id); }}
          >
            {t.texto ? textoComIcones(t.texto, t.cor, t.id) : ' '}
          </div>
        )}

        {selecionada && !editando && (
          <>
            {/* Contorno + alça de largura na borda direita */}
            <div data-html2canvas-ignore="true" className="absolute inset-0 outline outline-1 outline-emerald-400/70 pointer-events-none" />
            <div
              data-html2canvas-ignore="true"
              onPointerDown={(e) => iniciarTextoDrag(e, 'resize-e', t)}
              onPointerMove={handleTextoPointerMove}
              onPointerUp={handleTextoPointerUp}
              onPointerCancel={handleTextoPointerUp}
              className="absolute top-1/2 right-0 w-3 h-3 -translate-y-1/2 translate-x-1/2 rounded-sm bg-emerald-500 border-2 border-white shadow cursor-ew-resize"
            />
            <AlcaGirar rotacao={t.rotacao ?? 0} onGirar={(rotacao) => onEstilizarTexto(t.id, { rotacao })} />
          </>
        )}
      </div>
    );
  };

  const textoAtivo = textos.find((t) => t.id === textoSelecionadoId) ?? null;

  /** Um produto no canvas — arrastar pelo corpo, clicar (sem arrastar) abre os detalhes. */
  const renderProduto = (ep: EncarteProduto) => (
    <div
      key={`p:${ep.product.id}`}
      // `pointer-events-none` aqui e `auto` na raiz do card: o card é
      // encolhido com `transform: scale(escalaCard)`, que NÃO muda o tamanho
      // de layout — este wrapper continuava do tamanho ORIGINAL do card e a
      // sobra invisível (à direita e embaixo) cobria o produto vizinho, que
      // não dava pra selecionar. Assim só o card visível recebe o clique; os
      // eventos continuam subindo pros handlers deste wrapper.
      className="absolute touch-none cursor-grab active:cursor-grabbing pointer-events-none"
      style={{ left: `${ep.xPct}%`, top: `${ep.yPct}%` }}
      onPointerDown={(e) => iniciarDrag(e, 'produto', ep.product.id, ep.xPct, ep.yPct)}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => handlePointerUp(e, () => onAbrirDetalhes(ep.product.id))}
      onPointerCancel={(e) => handlePointerUp(e)}
      onClick={(e) => e.stopPropagation()}
    >
      <EncarteProductCard
        produto={ep}
        estilo={estilo}
        selecionado={ep.product.id === produtoDetalhadoId || ep.product.id === produtoSelecionadoId || noGrupo('produto', ep.product.id)}
        fotoSelecionada={ep.product.id === fotoSelecionadaId}
        onCliqueFoto={() => onAbrirDetalhes(ep.product.id)}
        onSelecionarFoto={() => {
          setFotoSelecionadaId(ep.product.id);
          setFormaSelecionadaId(null);
          setTextoSelecionadoId(null);
          setImagemSelecionadaId(null);
          setProdutoSelecionadoId(null);
        }}
        onAjustarFoto={(ajuste, opcoes) => onAjustarFotoProduto(ep.product.id, ajuste, opcoes)}
        onMoverPreco={(desloc, opcoes) => onMoverPrecoProduto(ep.product.id, desloc, opcoes)}
      />
    </div>
  );

  // Mede a foto solta selecionada (em % do canvas) depois de cada render —
  // só troca o estado quando muda, então não entra em loop.
  useLayoutEffect(() => {
    const canvasEl = canvasRef.current;
    const el = fotoSelecionadaId == null || !canvasEl
      ? null
      : Array.from(canvasEl.querySelectorAll<HTMLElement>('[data-foto-id]'))
          .find((n) => n.getAttribute('data-foto-id') === String(fotoSelecionadaId)) ?? null;
    if (!el || !canvasEl) {
      if (fotoCaixa) setFotoCaixa(null);
      return;
    }
    const c = canvasEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const nova = {
      l: ((r.left - c.left) / c.width) * 100,
      t: ((r.top - c.top) / c.height) * 100,
      w: (r.width / c.width) * 100,
      h: (r.height / c.height) * 100,
    };
    if (!fotoCaixa || Math.abs(nova.l - fotoCaixa.l) + Math.abs(nova.t - fotoCaixa.t) + Math.abs(nova.w - fotoCaixa.w) + Math.abs(nova.h - fotoCaixa.h) > 0.01) {
      setFotoCaixa(nova);
    }
  });

  const iniciarFotoResize = (e: React.PointerEvent<HTMLDivElement>, ep: EncarteProduto, canto: Canto) => {
    e.stopPropagation();
    if (!ep.fotoAjuste || ep.product.id == null) return;
    // Base das % da foto = o bloco onde ela está posicionada (o card), medido na tela.
    const el = Array.from(canvasRef.current?.querySelectorAll<HTMLElement>('[data-foto-id]') ?? [])
      .find((n) => n.getAttribute('data-foto-id') === String(ep.product.id));
    const base = (el?.offsetParent as HTMLElement | null)?.getBoundingClientRect();
    if (!base) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fotoResizeRef.current = {
      id: ep.product.id, canto, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
      orig: ep.fotoAjuste, baseW: base.width, baseH: base.height,
    };
  };

  const handleFotoResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = fotoResizeRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    const dxPct = ((e.clientX - st.startX) / st.baseW) * 100;
    const dyPct = ((e.clientY - st.startY) / st.baseH) * 100;
    onAjustarFotoProduto(st.id, redimensionarFoto(st.orig, st.canto, dxPct, dyPct), {
      coalesce: `ajustar-foto-resize-${st.canto}-${st.id}`,
    });
  };

  const handleFotoResizeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    fotoResizeRef.current = null;
  };

  /**
   * Alças + botões da foto solta selecionada, numa camada ACIMA de todo o
   * encarte. Dentro do card elas ficavam cobertas pela área de clique do
   * nome/descrição e pelos cards vizinhos — só o canto livre respondia.
   */
  const renderAlcasFoto = () => {
    if (fotoSelecionadaId == null || !fotoCaixa) return null;
    const ep = produtos.find((p) => p.product.id === fotoSelecionadaId);
    const ajuste = ep?.fotoAjuste;
    if (!ep || !ajuste) return null;
    return (
      <div
        data-foto-overlay="true"
        data-html2canvas-ignore="true"
        className="absolute pointer-events-none"
        style={{ left: `${fotoCaixa.l}%`, top: `${fotoCaixa.t}%`, width: `${fotoCaixa.w}%`, height: `${fotoCaixa.h}%`, zIndex: 45 }}
      >
        <button
          onClick={(e) => { e.stopPropagation(); onAjustarFotoProduto(ep.product.id, { ...ajuste, naFrente: !ajuste.naFrente }, { coalesce: `ajustar-foto-naFrente-${ep.product.id}` }); }}
          onPointerDown={(e) => e.stopPropagation()}
          title={ajuste.naFrente ? 'Enviar produto pra trás da etiqueta' : 'Trazer produto pra frente da etiqueta'}
          className="pointer-events-auto absolute -top-8 right-8 flex items-center justify-center w-6 h-6 rounded-md bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-emerald-400 hover:border-emerald-500/50 shadow-lg transition-colors"
        >
          {ajuste.naFrente ? <SendToBack className="w-3.5 h-3.5" /> : <BringToFront className="w-3.5 h-3.5" />}
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onAjustarFotoProduto(ep.product.id, null); setFotoSelecionadaId(null); }}
          onPointerDown={(e) => e.stopPropagation()}
          title="Restaurar a foto pro lugar padrão do card"
          className="pointer-events-auto absolute -top-8 right-0 flex items-center justify-center w-6 h-6 rounded-md bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-emerald-400 hover:border-emerald-500/50 shadow-lg transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        {onAlternarFotoGenerica && (ep.fotoOriginal || ehMedicamento?.(ep.product)) && (
          <button
            onClick={(e) => { e.stopPropagation(); onAlternarFotoGenerica(ep.product.id); }}
            onPointerDown={(e) => e.stopPropagation()}
            title={ep.fotoOriginal ? 'Voltar a foto original do produto' : 'Trocar pela caixa de medicamento genérico'}
            className={cn(
              'pointer-events-auto absolute -top-8 right-16 flex items-center gap-1 h-6 px-1.5 rounded-md bg-zinc-900 border shadow-lg transition-colors text-[10px] font-bold whitespace-nowrap',
              ep.fotoOriginal ? 'border-emerald-500/60 text-emerald-400' : 'border-zinc-700 text-zinc-300 hover:text-emerald-400 hover:border-emerald-500/50',
            )}
          >
            <Pill className="w-3.5 h-3.5" />
            {ep.fotoOriginal ? 'Foto original' : 'Genérico'}
          </button>
        )}
        {(['nw', 'ne', 'sw', 'se'] as Canto[]).map((canto) => (
          <div
            key={canto}
            onPointerDown={(e) => iniciarFotoResize(e, ep, canto)}
            onPointerMove={handleFotoResizeMove}
            onPointerUp={handleFotoResizeUp}
            onPointerCancel={handleFotoResizeUp}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'pointer-events-auto absolute w-3 h-3 rounded-sm bg-emerald-500 border-2 border-white shadow touch-none',
              canto === 'nw' && 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
              canto === 'ne' && 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
              canto === 'sw' && 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
              canto === 'se' && 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
            )}
          />
        ))}
      </div>
    );
  };

  /**
   * Nome/descrição de um produto, já soltos do card — livres por todo o
   * encarte (arrastar pelo corpo, redimensionar a largura pela borda
   * direita, altura sempre automática pelo conteúdo).
   */
  const renderNomeDescricaoAjustavel = (ep: EncarteProduto) => {
    const ajuste = ep.nomeDescricaoAjuste;
    if (!ajuste) return null;
    const selecionada = ep.product.id === nomeDescSelecionadoId;
    const medida = [ep.medidaQtd, ep.medidaUnidade].filter(Boolean).join(' ').trim();
    return (
      <div
        key={`nd:${ep.product.id}`}
        data-nome-desc-caixa={String(ep.product.id)}
        className="absolute touch-none pointer-events-auto"
        style={{ left: `${ajuste.xPct}%`, top: `${ajuste.yPct}%`, width: `${ajuste.wPct}%`, zIndex: 6 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={cn('cursor-grab active:cursor-grabbing', selecionada && 'outline outline-1 outline-emerald-400/70')}
          onPointerDown={(e) => iniciarNomeDescDrag(e, 'mover', ep)}
          onPointerMove={handleNomeDescPointerMove}
          onPointerUp={handleNomeDescPointerUp}
          onPointerCancel={handleNomeDescPointerUp}
        >
          <p className="font-black uppercase leading-[1.1] break-normal" style={{ fontSize: 11 * (ep.escalaNomeDestaque ?? 1) * (estilo.escalaFonte ?? 1), color: estilo.corNome }}>
            {protegerMedidaNoTexto(ep.nome)}
          </p>
          {ep.descricao && (
            <p className="font-semibold leading-[1.15] mt-0.5 break-normal" style={{ fontSize: 8 * (ep.escalaDescricaoDestaque ?? 1) * (estilo.escalaFonte ?? 1), color: estilo.corDescricao }}>
              {protegerMedidaNoTexto(ep.descricao)}
            </p>
          )}
          {medida && <p className="font-semibold mt-0.5 whitespace-nowrap" style={{ fontSize: 8 * (ep.escalaDescricaoDestaque ?? 1) * (estilo.escalaFonte ?? 1), color: estilo.corDescricao }}>C/ {medida}</p>}
        </div>

        {selecionada && (
          <button
            onClick={(e) => { e.stopPropagation(); onAjustarNomeDescricao(ep.product.id, null); }}
            onPointerDown={(e) => e.stopPropagation()}
            data-html2canvas-ignore="true"
            title="Restaurar nome/descrição pro lugar padrão do card"
            className="absolute -top-8 left-0 flex items-center justify-center w-6 h-6 rounded-md bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-emerald-400 hover:border-emerald-500/50 shadow-lg transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}

        {selecionada && (
          <div
            onPointerDown={(e) => iniciarNomeDescDrag(e, 'resize', ep)}
            onPointerMove={handleNomeDescPointerMove}
            onPointerUp={handleNomeDescPointerUp}
            onPointerCancel={handleNomeDescPointerUp}
            data-html2canvas-ignore="true"
            className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 w-3 h-3 rounded-sm bg-emerald-500 border-2 border-white shadow cursor-ew-resize"
          />
        )}
      </div>
    );
  };

  /** Uma imagem livre no canvas — arrastar pelo corpo, redimensionar pelos 4 cantos. */
  const renderImagem = (im: ElementoImagem) => {
    const selecionada = im.id === imagemSelecionadaId;
    return (
      <div
        key={`i:${im.id}`}
        className="absolute group touch-none"
        style={{
          left: `${im.xPct}%`, top: `${im.yPct}%`, width: `${im.wPct}%`, height: `${im.hPct}%`,
          ...(im.rotacao ? { transform: `rotate(${im.rotacao}deg)` } : {}),
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={cn(
            'w-full h-full cursor-grab active:cursor-grabbing',
            selecionada && 'outline outline-1 outline-emerald-400/70',
            noGrupo('imagem', im.id) && 'outline outline-2 outline-dashed outline-sky-400',
          )}
          onPointerDown={(e) => iniciarImagemDrag(e, 'mover', im)}
          onPointerMove={handleImagemPointerMove}
          onPointerUp={handleImagemPointerUp}
          onPointerCancel={handleImagemPointerUp}
        >
          <img
            src={getProxyUrl(im.url)}
            className="w-full h-full object-contain pointer-events-none"
            draggable={false}
            referrerPolicy="no-referrer"
            crossOrigin="anonymous"
          />
        </div>

        {temVerso && (
          <button
            onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => cliqueOutroLado('imagem', im.id, () => setImagemSelecionadaId(null), e)}
            onPointerDown={(e) => e.stopPropagation()}
            data-html2canvas-ignore="true"
            title={tituloOutroLado}
            className={cn(
              'absolute -top-8 right-7 flex items-center justify-center w-6 h-6 rounded-md bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-emerald-400 hover:border-emerald-500/50 shadow-lg transition-colors',
              selecionada ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          onClick={() => { onRemoverImagem(im.id); setImagemSelecionadaId(null); }}
          onPointerDown={(e) => e.stopPropagation()}
          data-html2canvas-ignore="true"
          title="Apagar elemento do encarte"
          className={cn(
            'absolute -top-8 right-0 flex items-center justify-center w-6 h-6 rounded-md bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-red-400 hover:border-red-500/50 shadow-lg transition-colors',
            selecionada ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>

        {(['nw', 'ne', 'sw', 'se'] as Canto[]).map((canto) => (
          <div
            key={canto}
            onPointerDown={(e) => iniciarImagemDrag(e, 'resize', im, canto)}
            onPointerMove={handleImagemPointerMove}
            onPointerUp={handleImagemPointerUp}
            onPointerCancel={handleImagemPointerUp}
            data-html2canvas-ignore="true"
            className={cn(
              'absolute w-3 h-3 rounded-sm bg-emerald-500 border-2 border-white shadow opacity-0 group-hover:opacity-100 transition-opacity',
              canto === 'nw' && 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
              canto === 'ne' && 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
              canto === 'sw' && 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
              canto === 'se' && 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
            )}
          />
        ))}

        {selecionada && (
          <AlcaGirar rotacao={im.rotacao ?? 0} onGirar={(rotacao) => onRedimensionarImagem(im.id, { rotacao })} />
        )}
      </div>
    );
  };

  // Pilha única: produtos, imagens, formas e textos empilhados pelo `z`
  // (maior = mais pra frente), em vez de camadas fixas por tipo.
  const camadas: { chave: string; z: number; el: React.ReactNode }[] = [
    ...produtos.filter((ep) => !ep.oculto).map((ep) => ({ chave: `p:${ep.product.id}`, z: ep.z ?? 0, el: renderProduto(ep) })),
    ...imagens.map((im) => ({ chave: `i:${im.id}`, z: im.z ?? 0, el: renderImagem(im) })),
    ...formas.map((fm) => ({ chave: `f:${fm.id}`, z: fm.z ?? 0, el: renderForma(fm) })),
    ...textos.map((t) => ({ chave: `t:${t.id}`, z: t.z ?? 0, el: renderTexto(t) })),
  ].sort((a, b) => (a.z - b.z) || (a.chave < b.chave ? -1 : 1));

  // Elemento que as setas ↑ ↓ de camada vão mexer — o último que o usuário
  // clicou no canvas (forma, texto, imagem OU produto). Produto usa seleção
  // própria (`produtoSelecionadoId`), não depende do painel de Detalhes.
  const alvoCamada: { tipo: CamadaTipo; id: string | number } | null =
    formaSelecionadaId ? { tipo: 'forma', id: formaSelecionadaId }
    : textoSelecionadoId ? { tipo: 'texto', id: textoSelecionadoId }
    : imagemSelecionadaId ? { tipo: 'imagem', id: imagemSelecionadaId }
    : produtoSelecionadoId != null ? { tipo: 'produto', id: produtoSelecionadoId }
    : null;
  const idxAlvoCamada = alvoCamada
    ? camadas.findIndex((c) => c.chave === `${alvoCamada.tipo[0]}:${alvoCamada.id}`)
    : -1;
  // Basta ter um elemento selecionado pras setas ficarem disponíveis — nos
  // extremos da pilha o clique é um no-op silencioso (ver `reordenarCamada`).
  const temAlvoCamada = idxAlvoCamada >= 0;

  const marcasX = reguasVisiveis ? marcasRegua(formato.width) : [];
  const marcasY = reguasVisiveis ? marcasRegua(formato.height) : [];
  // margem externa que as réguas ocupam ao redor do encarte (0 quando escondidas)
  const reguaExtra = reguasVisiveis ? REGUA_PX : 0;

  return (
    <div className="flex-grow flex flex-col bg-zinc-950 relative">
      {/* Barra de ferramentas — encolhe pra só ícones e quebra linha se faltar espaço */}
      <div
        ref={toolbarRef}
        className="flex-shrink-0 border-b border-zinc-800 flex items-center justify-between gap-2 px-3 py-1"
      >
        <div className="flex flex-1 min-w-0 flex-wrap items-center gap-1">
          <button
            onClick={onDesfazer}
            disabled={!podeDesfazer}
            className="whitespace-nowrap flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            title="Desfazer (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
            Desfazer
          </button>
          <button
            onClick={onRefazer}
            disabled={!podeRefazer}
            className="whitespace-nowrap flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            title="Refazer (Ctrl+Shift+Z)"
          >
            <Redo2 className="w-4 h-4" />
            Refazer
          </button>
          {!tbCompacta && <div className="w-px h-5 bg-zinc-800 mx-1" />}

          {/* Grade */}
          <div className="relative">
            <button
              onClick={() => setGradeAberta((v) => !v)}
              className={cn(
                'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold',
                tbCompacta ? 'px-2' : 'px-3',
              )}
              title="Produtos por página"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Grade: {getGrade(grade).nome}
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {gradeAberta && (
              <div className="absolute top-full left-0 mt-1 w-72 max-w-[calc(100vw-2rem)] bg-zinc-900 border border-zinc-800 rounded-xl shadow-xl z-50 p-3">
                <p className="text-[13px] font-bold text-zinc-100">Layout da Grade</p>
                <p className="text-[11px] text-zinc-500">
                  {produtos.length} {produtos.length === 1 ? 'produto' : 'produtos'} nesta página
                </p>
                {grade !== 'livre' && (
                  <div className="mt-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                    {grade === 'auto' && (
                      <p className="text-[11px] text-emerald-200 leading-snug">
                        Automática: cada produto que entra ou sai realinha todos, com o mesmo espaço entre eles.
                      </p>
                    )}
                    <label className="block mt-2">
                      <span className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                        Produtos começam em <span className="font-mono text-zinc-300">{Math.round(areaTopo ?? AREA_TOPO_PADRAO)}%</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        value={areaTopo ?? AREA_TOPO_PADRAO}
                        onChange={(e) => onAreaTopoChange(Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                      <span className="block text-[10px] text-zinc-500">Desça até sair de cima do cabeçalho do tema (a linha tracejada mostra).</span>
                    </label>
                  </div>
                )}
                <p className="mt-2.5 mb-1.5 text-[9px] font-black uppercase tracking-widest text-zinc-600">Regular</p>
                <div className="grid grid-cols-3 gap-2">
                  {GRADES.map((g) => {
                    const ativa = grade === g.id;
                    return (
                      <button
                        key={g.id}
                        onClick={() => { onGradeChange(g.id); setGradeAberta(false); }}
                        className={cn(
                          'relative rounded-lg border p-1.5 flex flex-col items-center gap-1.5 transition-colors',
                          ativa ? 'border-emerald-500/70 bg-emerald-500/5' : 'border-zinc-800 hover:border-zinc-600',
                        )}
                      >
                        <MiniGrade cols={g.cols} rows={g.rows} ativa={ativa} auto={g.id === 'auto'} />
                        <span className={cn('text-[10px] font-semibold', ativa ? 'text-emerald-300' : 'text-zinc-400')}>
                          {g.nome}
                        </span>
                        {ativa && (
                          <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 text-white" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Frente / Verso */}
          {temVerso ? (
            <div className="flex items-center rounded-lg border border-zinc-700 overflow-hidden ml-1">
              {paginas.map((l) => (
                <button
                  key={l}
                  onClick={() => onLadoChange(l)}
                  className={cn(
                    'whitespace-nowrap px-3 py-1.5 text-xs font-semibold transition-colors',
                    ladoAtivo === l ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:bg-zinc-800',
                  )}
                >
                  {NOME_LADO[l]}
                </button>
              ))}
              {paginas.length < MAX_PAGINAS && (
                <button
                  onClick={onAdicionarVerso}
                  title={`Adicionar ${paginas.length}º verso (até ${MAX_PAGINAS} páginas) — leva os elementos da frente, sem os produtos`}
                  className="px-2 py-1.5 text-zinc-500 hover:text-emerald-400 hover:bg-zinc-800 transition-colors border-l border-zinc-700"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
              {(() => {
                const alvo: Lado = ladoAtivo !== 'frente' ? ladoAtivo : paginas[paginas.length - 1];
                return (
                  <button
                    onClick={() => onRemoverVerso(alvo)}
                    title={`Remover ${NOME_LADO[alvo].toLowerCase()}`}
                    className="px-2 py-1.5 text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition-colors border-l border-zinc-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                );
              })()}
            </div>
          ) : (
            <button
              onClick={onAdicionarVerso}
              title="Adicionar verso — leva os elementos da frente, sem os produtos"
              className={cn(
                'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold ml-1',
                tbCompacta ? 'px-2' : 'px-3',
              )}
            >
              <Copy className="w-3.5 h-3.5" />
              Adicionar verso
            </button>
          )}

          {!tbCompacta && <div className="w-px h-5 bg-zinc-800 mx-1" />}

          {/* Formas */}
          <div className="relative">
            <button
              onClick={() => setFormasAberta((v) => !v)}
              title="Adicionar forma"
              className={cn(
                'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold',
                tbCompacta ? 'px-2' : 'px-3',
              )}
            >
              <Shapes className="w-3.5 h-3.5" />
              Formas
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {formasAberta && (
              <div className="absolute top-full left-0 mt-1 w-44 bg-zinc-900 border border-zinc-800 rounded-xl shadow-xl overflow-hidden z-50">
                <p className="px-3 pt-2 pb-1 text-[9px] font-black uppercase tracking-widest text-zinc-600">
                  Adicionar forma
                </p>
                {FORMAS_DISPONIVEIS.map(({ tipo, nome }) => {
                  const Icone = ICONE_FORMA[tipo];
                  return (
                    <button
                      key={tipo}
                      onClick={() => { onAdicionarForma(tipo); setFormasAberta(false); }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200"
                    >
                      <Icone className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                      {nome}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Texto */}
          <button
            onClick={() => {
              const t = criarTexto(fonteNova);
              onAdicionarTexto(t);
              setTextoSelecionadoId(t.id);
              setTextoEditandoId(t.id);
              setFormaSelecionadaId(null);
              setImagemSelecionadaId(null);
              setProdutoSelecionadoId(null);
              setFotoSelecionadaId(null);
            }}
            title="Adicionar caixa de texto"
            className={cn(
              'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold',
              tbCompacta ? 'px-2' : 'px-3',
            )}
          >
            <Type className="w-3.5 h-3.5" />
            Texto
          </button>

          {/* Endereço da loja (escolhe o CNPJ → endereço vira caixa de texto) */}
          <EnderecoPicker
            compacto={tbCompacta}
            onEndereco={(endereco) => {
              // Sempre no rodapé: calcula a altura do bloco e encosta embaixo.
              const tamanho = 12;
              const linhas = endereco.split('\n').length;
              const alturaPx = linhas * tamanho * 1.15 + 10;
              const t: TextoEncarte = {
                ...criarTexto('Montserrat'),
                texto: endereco,
                auto: 'endereco',
                xPct: 4,
                yPct: Math.max(0, 100 - (alturaPx / (CANVAS_W / formato.ratio)) * 100),
                wPct: 92,
                tamanho,
                cor: '#ffffff',
                negrito: true,
                alinhamento: 'center',
              };
              onAdicionarTexto(t);
              setTextoSelecionadoId(t.id);
              setFormaSelecionadaId(null);
              setImagemSelecionadaId(null);
              setProdutoSelecionadoId(null);
              setFotoSelecionadaId(null);
            }}
          />

          {/* Ordenar produtos pelo preço (trocam de lugar entre si; layout igual) */}
          <div className="relative">
            <button
              onClick={() => setOrdenarAberto((v) => !v)}
              title="Ordenar produtos pelo preço"
              className={cn(
                'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg transition-colors text-xs font-semibold',
                tbCompacta ? 'px-2' : 'px-3',
                ordenarAberto ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
              )}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              Ordenar preço
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {ordenarAberto && (
              <div className="absolute top-full left-0 mt-1 w-56 bg-zinc-900 border border-zinc-800 rounded-xl shadow-xl overflow-hidden z-50">
                <p className="px-3 pt-2 pb-1 text-[9px] font-black uppercase tracking-widest text-zinc-600">
                  Ordenar pelo preço
                </p>
                {([['asc', 'Menor preço primeiro', ArrowUpNarrowWide], ['desc', 'Maior preço primeiro', ArrowDownWideNarrow]] as const).map(([ordem, nome, Icone]) => (
                  <button
                    key={ordem}
                    onClick={() => {
                      onOrdenarPorPreco(ordem);
                      setOrdenarAberto(false);
                      toast.success(ordem === 'asc' ? 'Produtos do menor pro maior preço.' : 'Produtos do maior pro menor preço.', { description: 'Ctrl+Z desfaz.' });
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200"
                  >
                    <Icone className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                    {nome}
                  </button>
                ))}
                <p className="px-3.5 pb-2.5 pt-1 text-[10px] text-zinc-500">
                  Os produtos trocam de lugar entre si, da esquerda pra direita e de cima pra baixo. O layout continua igual.
                </p>
              </div>
            )}
          </div>

          {/* Centralizar o bloco de produtos na largura da folha */}
          <button
            onClick={() => {
              onCentralizarProdutos();
              toast.success('Produtos centralizados na folha.', { description: 'Ctrl+Z desfaz.' });
            }}
            title="Deixar os produtos no meio da folha (mesmo espaço na esquerda e na direita)"
            className={cn(
              'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg transition-colors text-xs font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
              tbCompacta ? 'px-2' : 'px-3',
            )}
          >
            <AlignCenter className="w-3.5 h-3.5" />
            Centralizar
          </button>

          {/* Leve e Pague — encarte Ultra 10 / Big 10 ("LEVE 5 · Pague R$ 10,00") */}
          <div className="relative">
            <button
              onClick={() => setLeveAberto((v) => !v)}
              title="Modelo Leve e Pague (Ultra 10, Big 10...)"
              className={cn(
                'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg transition-colors text-xs font-semibold',
                tbCompacta ? 'px-2' : 'px-3',
                leveAberto ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
              )}
            >
              <Tag className="w-3.5 h-3.5" />
              Leve e Pague
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {leveAberto && (
              <div className="absolute top-full left-0 mt-1 w-64 bg-zinc-900 border border-zinc-800 rounded-xl shadow-xl overflow-hidden z-50">
                <p className="px-3 pt-2 pb-1 text-[9px] font-black uppercase tracking-widest text-zinc-600">
                  Leve e Pague (Ultra / Big)
                </p>
                {(() => {
                  const ligar = (valor: number) => {
                    const n = onLevePague(valor);
                    setLeveAberto(false);
                    if (n) toast.success(`Leve e Pague R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} em ${n} produto${n > 1 ? 's' : ''}.`, { description: 'A quantidade de cada um sai do preço unitário. Ajuste em Detalhes. Ctrl+Z desfaz.' });
                    else toast.error('Nenhum produto no encarte.');
                  };
                  return (
                    <>
                      {[10, 20].map((v) => (
                        <button
                          key={v}
                          onClick={() => ligar(v)}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200"
                        >
                          <Tag className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                          Ultra / Big {v} — pague R$ {v},00
                        </button>
                      ))}
                      <form
                        className="flex items-center gap-2 px-3.5 py-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const v = parseFloat(leveValor.replace(/\./g, '').replace(',', '.'));
                          if (Number.isFinite(v) && v > 0) ligar(v);
                        }}
                      >
                        <span className="text-xs text-zinc-400">Outro: R$</span>
                        <input
                          value={leveValor}
                          onChange={(e) => setLeveValor(e.target.value.replace(/[^\d.,]/g, ''))}
                          inputMode="decimal"
                          placeholder="15,00"
                          className="w-20 px-2 py-1 bg-zinc-800 border border-zinc-700 rounded-md text-xs text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <button type="submit" className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">Aplicar</button>
                      </form>
                      <button
                        onClick={() => {
                          onLevePague(null);
                          setLeveAberto(false);
                          toast.success('Leve e Pague desligado — preços unitários de volta.', { description: 'Ctrl+Z desfaz.' });
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 border-t border-zinc-800 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-300"
                      >
                        <X className="w-3.5 h-3.5 text-zinc-500 flex-shrink-0" />
                        Tirar Leve e Pague
                      </button>
                      <p className="px-3.5 pb-2.5 pt-1 text-[10px] text-zinc-500">
                        Vale pra todas as páginas. Ex.: produto de R$ 2,00 vira "LEVE 5 · Pague R$ 10,00". Produto caro ou sem preço entra como "LEVE 1" — ajuste em Detalhes.
                      </p>
                    </>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Validade da promoção (datas → frase no rodapé, acima do endereço) */}
          <ValidadePicker
            compacto={tbCompacta}
            onValidade={(frase) => {
              const tamanho = 11;
              const hPx = CANVAS_W / formato.ratio;
              // Fica logo acima do bloco de endereço (2 linhas de 12px no rodapé).
              const reservaEndereco = 2 * 12 * 1.15 + 10;
              const alturaPx = tamanho * 1.15 + 4;
              const t: TextoEncarte = {
                ...criarTexto('Montserrat'),
                texto: frase,
                auto: 'validade',
                xPct: 4,
                yPct: Math.max(0, 100 - ((reservaEndereco + alturaPx) / hPx) * 100),
                wPct: 92,
                tamanho,
                cor: '#ffffff',
                negrito: true,
                alinhamento: 'center',
              };
              onAdicionarTexto(t);
              setTextoSelecionadoId(t.id);
              setFormaSelecionadaId(null);
              setImagemSelecionadaId(null);
              setProdutoSelecionadoId(null);
              setFotoSelecionadaId(null);
            }}
          />

          {/* Limite por cliente (quantidade máxima → frase no rodapé, acima da validade) */}
          <LimitePicker
            compacto={tbCompacta}
            onLimite={(frase) => {
              const tamanho = 11;
              const hPx = CANVAS_W / formato.ratio;
              // Fica acima da validade (1 linha de 11px) e do endereço (2 linhas de 12px).
              const reserva = 2 * 12 * 1.15 + 10 + (11 * 1.15 + 4);
              const alturaPx = tamanho * 1.15 + 4;
              const t: TextoEncarte = {
                ...criarTexto('Montserrat'),
                texto: frase,
                auto: 'limite',
                xPct: 4,
                yPct: Math.max(0, 100 - ((reserva + alturaPx) / hPx) * 100),
                wPct: 92,
                tamanho,
                cor: '#ffffff',
                negrito: true,
                alinhamento: 'center',
              };
              onAdicionarTexto(t);
              setTextoSelecionadoId(t.id);
              setFormaSelecionadaId(null);
              setImagemSelecionadaId(null);
              setProdutoSelecionadoId(null);
              setFotoSelecionadaId(null);
            }}
          />

          {/* Fontes */}
          <div className="relative">
            <button
              onClick={() => setFontesAberta((v) => !v)}
              title="Fontes do texto"
              className={cn(
                'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg transition-colors text-xs font-semibold',
                tbCompacta ? 'px-2' : 'px-3',
                fontesAberta ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
              )}
            >
              <Type className="w-3.5 h-3.5" />
              Fontes
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {fontesAberta && (
              <div className="absolute top-full left-0 mt-1">
                <FontePicker
                  valor={textoAtivo ? textoAtivo.fontFamily : fonteNova}
                  titulo={textoAtivo ? 'Fonte do texto selecionado' : 'Fonte dos próximos textos'}
                  onEscolher={(f) => {
                    if (textoAtivo) onEstilizarTexto(textoAtivo.id, { fontFamily: f });
                    else setFonteNova(f);
                  }}
                  onFechar={() => setFontesAberta(false)}
                />
              </div>
            )}
          </div>

          {/* Selecionar tudo da página (Ctrl/Cmd+A) */}
          <button
            onClick={selecionarTudo}
            title="Selecionar tudo da página (Ctrl+A) — arraste qualquer item pra mover tudo junto; Esc desfaz"
            className={cn(
              'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg transition-colors text-xs font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
              tbCompacta ? 'px-2' : 'px-3',
            )}
          >
            <BoxSelect className="w-3.5 h-3.5" />
            Selecionar tudo
          </button>

          {/* Réguas / guias */}
          <button
            onClick={() => setReguasVisiveis((v) => !v)}
            title="Réguas e guias de alinhamento — arraste da régua pra criar uma linha"
            className={cn(
              'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg transition-colors text-xs font-semibold',
              tbCompacta ? 'px-2' : 'px-3',
              reguasVisiveis
                ? 'bg-cyan-500/15 text-cyan-300'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
            )}
          >
            <Ruler className="w-3.5 h-3.5" />
            Réguas
          </button>

          {/* Camada: trazer pra frente / mandar pra trás o elemento selecionado */}
          <button
            onClick={() => alvoCamada && onReordenarCamada(alvoCamada, 'frente')}
            disabled={!temAlvoCamada}
            title={temAlvoCamada ? 'Trazer pra frente (um passo)' : 'Selecione um elemento pra mudar a camada'}
            className={cn(
              'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent',
              tbCompacta ? 'px-2' : 'px-3',
            )}
          >
            <ArrowUp className="w-3.5 h-3.5" />
            Trazer pra frente
          </button>
          <button
            onClick={() => alvoCamada && onReordenarCamada(alvoCamada, 'tras')}
            disabled={!temAlvoCamada}
            title={temAlvoCamada ? 'Mandar pra trás (um passo)' : 'Selecione um elemento pra mudar a camada'}
            className={cn(
              'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent',
              tbCompacta ? 'px-2' : 'px-3',
            )}
          >
            <ArrowDown className="w-3.5 h-3.5" />
            Mandar pra trás
          </button>

          {/* Salvar — manda o encarte pra aba Encartes */}
          <button
            onClick={salvarEncarte}
            disabled={salvando || exportando}
            title="Salvar na aba Encartes pra editar depois"
            className={cn(
              'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed',
              tbCompacta ? 'px-2' : 'px-3',
            )}
          >
            {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            {salvando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="relative">
            <button
              onClick={() => setDownloadAberto((v) => !v)}
              disabled={exportando}
              title="Baixar ou compartilhar"
              className={cn(
                'whitespace-nowrap flex items-center gap-1.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black uppercase hover:bg-emerald-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed',
                tbCompacta ? 'px-2.5' : 'px-3.5',
              )}
            >
              {exportando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              {exportando ? 'Gerando...' : 'Baixar'}
              {!exportando && <ChevronDown className="w-3 h-3 opacity-80" />}
            </button>
            {downloadAberto && (
              <div className="absolute top-full right-0 mt-1 w-56 bg-zinc-900 border border-zinc-800 rounded-xl shadow-xl overflow-hidden z-50">
                <button
                  onClick={() => baixar('png')}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                  PNG
                </button>
                <button
                  onClick={() => baixar('pdf')}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200 border-t border-zinc-800"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                  PDF
                </button>
                <p className="px-3.5 pt-2.5 pb-1 text-[9px] font-black uppercase tracking-widest text-zinc-500 border-t border-zinc-800">
                  Compartilhar
                </p>
                <button
                  onClick={() => { setDownloadAberto(false); compartilhar('whatsapp'); }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                  WhatsApp
                </button>
                <button
                  onClick={() => { setDownloadAberto(false); compartilhar('email'); }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200 border-t border-zinc-800"
                >
                  <Mail className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                  E-mail
                </button>
                <button
                  onClick={() => { setDownloadAberto(false); compartilhar('instagram'); }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-zinc-800 transition-colors text-left text-xs font-semibold text-zinc-200 border-t border-zinc-800"
                >
                  <Instagram className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                  Instagram
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Área de preview */}
      <div
        ref={previewRef}
        className="flex-grow overflow-auto p-4 relative"
        // Fase de CAPTURA (roda antes de qualquer `stopPropagation` dos
        // filhos, ao contrário do onClick abaixo) — garante que clicar fora
        // de QUALQUER foto solta feche a seleção dela, mesmo clicando em
        // outro produto/imagem/forma/texto cujo próprio handler pare a
        // propagação antes de chegar no onClick de fundo aqui embaixo.
        onPointerDownCapture={(e) => {
          const alvo = e.target as HTMLElement;
          if (fotoSelecionadaId != null && !alvo.closest?.('[data-foto-overlay]')) {
            setFotoSelecionadaId(null);
          }
          if (nomeDescSelecionadoId != null && !alvo.closest?.('[data-nome-desc-caixa]')) {
            setNomeDescSelecionadoId(null);
          }
        }}
        onClick={() => {
          if (gradeAberta) setGradeAberta(false);
          if (formasAberta) setFormasAberta(false);
          if (fontesAberta) setFontesAberta(false);
          if (downloadAberto) setDownloadAberto(false);
          if (formaSelecionadaId) setFormaSelecionadaId(null);
          if (textoSelecionadoId) setTextoSelecionadoId(null);
          if (imagemSelecionadaId) setImagemSelecionadaId(null);
          if (produtoSelecionadoId != null) setProdutoSelecionadoId(null);
          if (fotoSelecionadaId != null) setFotoSelecionadaId(null);
          if (nomeDescSelecionadoId != null) setNomeDescSelecionadoId(null);
          if (textoEditandoId) setTextoEditandoId(null);
          if (grupo.length) setGrupo([]);
        }}
      >
        {produtos.length > 0 && (
          <div className="absolute top-3 left-3 z-10 flex flex-col items-start gap-1.5">
            <button
              onClick={onAdicionarProdutos}
              className="whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:border-emerald-400 hover:text-emerald-300 transition-colors text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Produtos
            </button>
            <button
              onClick={onAdicionarPlacaPreco}
              title="Gerar uma plaquinha de impressão pra cada produto do encarte"
              className="whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:border-emerald-400 hover:text-emerald-300 transition-colors text-xs font-semibold"
            >
              <Tag className="w-3.5 h-3.5" />
              Placa de preço
            </button>
          </div>
        )}

        {/* Centraliza o canvas e, quando ampliado, cresce junto pra rolagem
            alcançar todas as bordas (min-w-full mantém centralizado no zoom baixo). */}
        <div className="min-h-full min-w-full w-max flex items-center justify-center">
          {/* Reserva o espaço já no tamanho ampliado — transform não empurra layout sozinho.
              Soma a faixa das réguas pra rolagem alcançar tudo quando ampliado. */}
          <div
            style={{
              width: (480 + reguaExtra) * zoom,
              height: (480 / formato.ratio + reguaExtra) * zoom,
              flexShrink: 0,
            }}
          >
            {/* Camada de zoom: só visual. O canvasRef abaixo fica sem transform,
                então o PNG/PDF sempre sai no tamanho real. */}
            <div data-encarte-zoom style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
              {/* Wrapper com margem pras réguas ficarem FORA do encarte */}
              <div
                className="relative"
                style={reguasVisiveis ? { paddingTop: REGUA_PX, paddingLeft: REGUA_PX } : undefined}
              >
                {reguasVisiveis && (
                  <>
                    {/* Régua do topo — arraste dela pra puxar guia vertical */}
                    <div
                      data-html2canvas-ignore="true"
                      className="absolute top-0 cursor-ew-resize select-none overflow-hidden bg-zinc-900 border border-zinc-700 rounded-tr-md"
                      style={{ left: REGUA_PX, right: 0, height: REGUA_PX }}
                      onPointerDown={(e) => iniciarNovaGuia(e, 'vertical')}
                      onPointerMove={handleGuiaPointerMove}
                      onPointerUp={handleGuiaPointerUp}
                      onPointerCancel={handleGuiaPointerUp}
                    >
                      {marcasX.map((m) => (
                        <div key={m.label} className="absolute top-0 bottom-0" style={{ left: `${m.pct}%` }}>
                          <div className="absolute bottom-0 left-0 w-px bg-zinc-500" style={{ height: 5 }} />
                          <span className="absolute top-0 text-[6px] leading-none text-zinc-400" style={{ left: 2 }}>{m.label}</span>
                        </div>
                      ))}
                    </div>

                    {/* Régua da lateral — arraste dela pra puxar guia horizontal */}
                    <div
                      data-html2canvas-ignore="true"
                      className="absolute left-0 cursor-ns-resize select-none overflow-hidden bg-zinc-900 border border-zinc-700 rounded-bl-md"
                      style={{ top: REGUA_PX, bottom: 0, width: REGUA_PX }}
                      onPointerDown={(e) => iniciarNovaGuia(e, 'horizontal')}
                      onPointerMove={handleGuiaPointerMove}
                      onPointerUp={handleGuiaPointerUp}
                      onPointerCancel={handleGuiaPointerUp}
                    >
                      {marcasY.map((m) => (
                        <div key={m.label} className="absolute left-0 right-0" style={{ top: `${m.pct}%` }}>
                          <div className="absolute right-0 top-0 h-px bg-zinc-500" style={{ width: 5 }} />
                          <span
                            className="absolute top-0 text-[6px] leading-none text-zinc-400"
                            style={{ left: 1, writingMode: 'vertical-rl' }}
                          >
                            {m.label}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Cantinho onde as duas réguas se encontram */}
                    <div
                      data-html2canvas-ignore="true"
                      className="absolute top-0 left-0 bg-zinc-800 border border-zinc-700 rounded-tl-md"
                      style={{ width: REGUA_PX, height: REGUA_PX }}
                    />
                  </>
                )}
              <div
                ref={canvasRef}
                className="relative bg-black overflow-hidden shadow-2xl"
                style={{ width: 480, aspectRatio: `${formato.ratio}` }}
              >
          {/* Fundo — preenche a caixa toda, produtos ficam por cima */}
          <div className="absolute inset-0">
            {ehFundoBuiltin(backgroundUrl) ? (
              <div className="w-full h-full" style={{ background: FUNDOS_BUILTIN[backgroundUrl] }} />
            ) : backgroundUrl ? (
              <img
                src={getProxyUrl(backgroundUrl)}
                className={propFundo ? 'absolute max-w-none' : 'w-full h-full object-cover'}
                style={propFundo ? (() => {
                  const c = caixaDoFundo(propFundo, formato.ratio, fundoPos ?? POSICAO_FUNDO_PADRAO);
                  return { left: `${c.left}%`, top: `${c.top}%`, width: `${c.width}%`, height: `${c.height}%` };
                })() : undefined}
                referrerPolicy="no-referrer"
                crossOrigin="anonymous"
                draggable={false}
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-zinc-900">
                <p className="text-[10px] text-zinc-600 font-semibold">Escolha um fundo na aba Temas</p>
              </div>
            )}
          </div>

          {/* Divisores de seção — faixa da largura toda, arrastável na vertical.
              Ficam atrás de produtos/imagens/formas/textos (que se empilham pelo `z`). */}
          {divisores.map((d) => (
            <div
              key={d.id}
              className="absolute left-0 right-0 touch-none cursor-ns-resize flex items-center gap-2 px-4"
              style={{ top: `${d.yPct}%` }}
              onPointerDown={(e) => iniciarDrag(e, 'divisor', d.id, 0, d.yPct)}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => handlePointerUp(e)}
              onPointerCancel={(e) => handlePointerUp(e)}
            >
              <span className="h-0.5 flex-1 rounded-full" style={{ background: '#e8850c', opacity: 0.5 }} />
              <span className="text-[10px] font-black uppercase tracking-[0.18em] whitespace-nowrap" style={{ color: '#e8850c' }}>
                {d.texto || 'Seção'}
              </span>
              <span className="h-0.5 flex-1 rounded-full" style={{ background: '#e8850c', opacity: 0.5 }} />
            </div>
          ))}

          {produtos.length === 0 && formas.length === 0 && imagens.length === 0 && textos.length === 0 && (
            <button
              onClick={onAdicionarProdutos}
              data-html2canvas-ignore="true"
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 hover:bg-black/20 transition-colors"
            >
              <div className="w-11 h-11 rounded-xl bg-zinc-900/80 backdrop-blur flex items-center justify-center">
                <Package className="w-5 h-5 text-emerald-500" />
              </div>
              <p className="text-xs font-semibold text-white drop-shadow">Adicionar produtos no encarte</p>
            </button>
          )}

          {/* Grade Automática: linha de onde os produtos começam, enquanto o menu da grade está aberto */}
          {gradeAberta && grade !== 'livre' && (
            <div
              data-html2canvas-ignore="true"
              className="absolute left-0 right-0 border-t-2 border-dashed border-emerald-400 pointer-events-none z-[45]"
              style={{ top: `${areaTopo ?? AREA_TOPO_PADRAO}%` }}
            >
              <span className="absolute left-1 -top-5 text-[10px] font-bold text-emerald-300 bg-zinc-900/80 px-1 rounded">produtos começam aqui</span>
            </div>
          )}

          {/* Produtos, imagens, formas e textos — uma pilha só, ordenada pelo `z` */}
          <div className="absolute inset-0">
            {camadas.map((c) => (
              <Fragment key={c.chave}>{c.el}</Fragment>
            ))}
          </div>

          {/* Nome/descrição soltos — livres por todo o encarte, por cima dos cards.
              `pointer-events-none` no wrapper (igual as guias de alinhamento
              logo abaixo) — vazio ou com espaços entre as caixas soltas, ele
              cobre o canvas INTEIRO e, sem isso, bloqueava clique em qualquer
              coisa por baixo mesmo sem nada solto ali. Cada caixa solta
              religa `pointer-events-auto` pra si mesma. */}
          <div className="absolute inset-0 pointer-events-none">
            {produtos.filter((ep) => ep.nomeDescricaoAjuste && !ep.oculto).map((ep) => renderNomeDescricaoAjustavel(ep))}
          </div>

          {/* Alças da foto solta selecionada — acima de tudo, fora do PNG */}
          <div className="absolute inset-0 pointer-events-none">
            {renderAlcasFoto()}
          </div>

          {/* Guias do alinhamento inteligente — só durante o arraste, fora do PNG */}
          {(snapVisual.v.length > 0 || snapVisual.h.length > 0 || snapVisual.marcas.length > 0) && (
            <div data-html2canvas-ignore="true" className="absolute inset-0 z-40 pointer-events-none">
              {snapVisual.v.map((x, i) => (
                <div key={`sv${i}`} className="absolute top-0 bottom-0" style={{ left: `${x}%`, width: 1, marginLeft: -0.5, background: '#f43f5e' }} />
              ))}
              {snapVisual.h.map((y, i) => (
                <div key={`sh${i}`} className="absolute left-0 right-0" style={{ top: `${y}%`, height: 1, marginTop: -0.5, background: '#f43f5e' }} />
              ))}
              {snapVisual.marcas.map((m, i) =>
                m.segs.map(([a, b], j) =>
                  m.eixo === 'x' ? (
                    <div
                      key={`smx${i}-${j}`}
                      className="absolute"
                      style={{ top: `${m.perp}%`, left: `${Math.min(a, b)}%`, width: `${Math.abs(b - a)}%`, height: 3, marginTop: -1.5, background: '#f59e0b' }}
                    />
                  ) : (
                    <div
                      key={`smy${i}-${j}`}
                      className="absolute"
                      style={{ left: `${m.perp}%`, top: `${Math.min(a, b)}%`, height: `${Math.abs(b - a)}%`, width: 3, marginLeft: -1.5, background: '#f59e0b' }}
                    />
                  ),
                ),
              )}
            </div>
          )}

          {/* Rodapé + frases obrigatórias por lei */}
          {/* Texto obrigatório por lei arrastado pra fora do rodapé */}
          {avisosLegais && ajusteAvisoLegal?.xPct != null && (
            <AvisoLegalEncarte texto={avisosLegais.texto} destaque={avisosLegais.destaque} ajuste={ajusteAvisoLegal} onAjustar={onAjustarAvisoLegal} onSelecionado={onAvisoSelecionado} soltarToken={soltarAvisoToken} />
          )}
          {(rodape.ativo || (avisosLegais && ajusteAvisoLegal?.xPct == null)) && (
            <div className="absolute bottom-0 left-0 right-0 z-30 pointer-events-none">
              {avisosLegais && ajusteAvisoLegal?.xPct == null && (
                <AvisoLegalEncarte texto={avisosLegais.texto} destaque={avisosLegais.destaque} ajuste={ajusteAvisoLegal} onAjustar={onAjustarAvisoLegal} onSelecionado={onAvisoSelecionado} soltarToken={soltarAvisoToken} />
              )}
              {rodape.ativo && (
                <div
                  className="text-center py-2 px-3 text-[10px] font-semibold tracking-wide"
                  style={{ color: '#e8850c', background: 'rgba(255,255,255,0.55)' }}
                >
                  {rodape.texto}
                </div>
              )}
            </div>
          )}

          {/* Guias de alinhamento — nunca entram no PNG/PDF. As réguas ficam fora do encarte. */}
          {reguasVisiveis && (
            <div data-html2canvas-ignore="true" className="absolute inset-0 z-40 pointer-events-none">
              {/* Guias já colocadas — arrastar pra mover, soltar na borda pra apagar */}
              {guias.map((g) =>
                g.orientacao === 'vertical' ? (
                  <div
                    key={g.id}
                    className="absolute pointer-events-auto cursor-ew-resize"
                    style={{ top: 0, bottom: 0, left: `${g.pos}%`, width: 9, transform: 'translateX(-50%)' }}
                    onPointerDown={(e) => iniciarGuiaDrag(e, g)}
                    onPointerMove={handleGuiaPointerMove}
                    onPointerUp={handleGuiaPointerUp}
                    onPointerCancel={handleGuiaPointerUp}
                  >
                    <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={{ width: 1, background: '#06b6d4' }} />
                  </div>
                ) : (
                  <div
                    key={g.id}
                    className="absolute pointer-events-auto cursor-ns-resize"
                    style={{ left: 0, right: 0, top: `${g.pos}%`, height: 9, transform: 'translateY(-50%)' }}
                    onPointerDown={(e) => iniciarGuiaDrag(e, g)}
                    onPointerMove={handleGuiaPointerMove}
                    onPointerUp={handleGuiaPointerUp}
                    onPointerCancel={handleGuiaPointerUp}
                  >
                    <div className="absolute inset-x-0 top-1/2 -translate-y-1/2" style={{ height: 1, background: '#06b6d4' }} />
                  </div>
                ),
              )}

              {guias.length > 0 && (
                <button
                  onClick={onLimparGuias}
                  title="Apagar todas as guias"
                  className="absolute pointer-events-auto flex items-center gap-0.5 bg-zinc-900/90 border border-zinc-700 rounded-md px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-zinc-300 hover:text-red-300 hover:border-red-500/50"
                  style={{ top: 4, right: 4 }}
                >
                  <X className="w-2.5 h-2.5" />
                  guias
                </button>
              )}
            </div>
          )}
              </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Menu do botão de outra página (com 3 páginas) */}
      {menuOutroLado && (
        <div data-html2canvas-ignore="true" className="fixed inset-0 z-[80]" onClick={() => setMenuOutroLado(null)}>
          <div
            className="absolute bg-zinc-900 border border-zinc-700 rounded-lg py-1 w-52 text-xs"
            style={{ left: Math.min(menuOutroLado.x, window.innerWidth - 216), top: Math.min(menuOutroLado.y, window.innerHeight - 220) }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="px-3 pt-1 pb-1 text-[10px] font-black uppercase tracking-widest text-zinc-500">Copiar pra</p>
            {outrasPaginas.map((l) => (
              <button key={`c-${l}`} onClick={() => escolherOutroLado('copiar', l)} className="w-full text-left px-3 py-1.5 text-zinc-200 hover:bg-zinc-800">
                {NOME_LADO[l]}
              </button>
            ))}
            <button onClick={() => escolherOutroLado('copiar', 'todos')} className="w-full text-left px-3 py-1.5 text-zinc-200 hover:bg-zinc-800">
              Todas as outras páginas
            </button>
            <div className="my-1 border-t border-zinc-800" />
            <p className="px-3 pt-1 pb-1 text-[10px] font-black uppercase tracking-widest text-zinc-500">Mover pra</p>
            {outrasPaginas.map((l) => (
              <button key={`m-${l}`} onClick={() => escolherOutroLado('mover', l)} className="w-full text-left px-3 py-1.5 text-zinc-200 hover:bg-zinc-800">
                {NOME_LADO[l]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Páginas / lados */}
      <div className="absolute top-[4.5rem] right-4 bg-zinc-900 border border-zinc-800 rounded-xl p-2 w-16">
        <p className="text-[9px] font-black uppercase tracking-widest text-zinc-500 text-center mb-1.5">Páginas</p>
        <div className="space-y-1.5">
          {paginas.map((l, i) => (
            <button
              key={l}
              onClick={() => onLadoChange(l)}
              className={cn(
                'w-full rounded-lg border-2 bg-zinc-800 flex items-end justify-center pb-1 transition-colors',
                ladoAtivo === l ? 'border-emerald-500' : 'border-zinc-700 hover:border-zinc-500',
              )}
              style={{ aspectRatio: `${formato.ratio}` }}
              title={NOME_LADO[l]}
            >
              <span className="text-[10px] font-bold text-zinc-400">{i + 1}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Zoom */}
      <div className="absolute bottom-4 right-4 bg-zinc-900 border border-zinc-800 rounded-xl flex items-center gap-1 px-2 py-1.5">
        <button
          onClick={() => ajustarZoom(-ZOOM_STEP)}
          disabled={zoom <= ZOOM_MIN}
          title="Diminuir zoom"
          className="p-1 rounded text-zinc-400 hover:text-zinc-200 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => { setZoomManual(false); setZoom(zoomQueCabe()); }}
          title="Caber na tela"
          className="text-[10px] font-bold text-zinc-400 hover:text-zinc-200 transition-colors w-9 text-center"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          onClick={() => ajustarZoom(ZOOM_STEP)}
          disabled={zoom >= ZOOM_MAX}
          title="Aumentar zoom"
          className="p-1 rounded text-zinc-400 hover:text-zinc-200 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
