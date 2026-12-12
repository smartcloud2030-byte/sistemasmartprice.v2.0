import React, { useEffect, useRef, useState } from 'react';

// Bonequinho de etiqueta que aparece quando a pessoa continua rolando
// depois do fim (ou acima do topo) de uma lista/página, "achando que tem mais".
// Só escuta eventos (passivos), não mexe na rolagem.

const FRASES_FIM = [
  'Opa! Acabou por aqui.',
  'Pode parar de rolar, não tem mais nada não!',
  'Fim da linha, chefe!',
  'Aqui embaixo só tem eu.',
  'Procurou, procurou... e achou eu!',
  'Mais pra baixo só o chão da loja.',
];
const FRASES_TOPO = [
  'Já tá no topo!',
  'Mais pra cima só o céu.',
  'Daqui não passa, chefe!',
  'Subiu tudo que tinha pra subir.',
  'Topo alcançado! Pode descer.',
];

type Lado = 'fim' | 'topo';

const sorteia = (lista: string[], anterior?: string) => {
  const opcoes = lista.filter((f) => f !== anterior);
  return opcoes[Math.floor(Math.random() * opcoes.length)];
};

// acha o elemento que rola de verdade a partir do alvo do evento
const achaRolavel = (alvo: EventTarget | null): HTMLElement | null => {
  let el = alvo instanceof HTMLElement ? alvo : null;
  while (el && el !== document.body) {
    if (el.tagName === 'CANVAS' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return null;
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 4) return el;
    el = el.parentElement;
  }
  const raiz = document.scrollingElement as HTMLElement | null;
  return raiz && raiz.scrollHeight > raiz.clientHeight + 4 ? raiz : null;
};

const naBorda = (el: HTMLElement, lado: Lado) =>
  lado === 'topo' ? el.scrollTop <= 1 : el.scrollTop + el.clientHeight >= el.scrollHeight - 2;

const Etiqueta = ({ lado }: { lado: Lado }) => (
  <svg width="64" height="78" viewBox="0 0 64 78" aria-hidden="true" className="fdr-boneco">
    {/* barbante */}
    <path d="M32 2 C30 8 34 10 32 16" stroke="#555" strokeWidth="2" fill="none" />
    {/* corpo da etiqueta */}
    <path d="M14 18 H50 a6 6 0 0 1 6 6 V66 a6 6 0 0 1 -6 6 H14 a6 6 0 0 1 -6 -6 V24 a6 6 0 0 1 6 -6 Z" fill="#ffd200" stroke="#141414" strokeWidth="3" />
    <circle cx="32" cy="26" r="3.5" fill="#fff" stroke="#141414" strokeWidth="2" />
    {/* olhos */}
    <g className="fdr-olhos">
      <ellipse cx="23" cy="41" rx="4.5" ry="5.5" fill="#fff" stroke="#141414" strokeWidth="2" />
      <ellipse cx="41" cy="41" rx="4.5" ry="5.5" fill="#fff" stroke="#141414" strokeWidth="2" />
      <circle cx={lado === 'topo' ? 23 : 24} cy={lado === 'topo' ? 39 : 43} r="2.2" fill="#141414" />
      <circle cx={lado === 'topo' ? 41 : 42} cy={lado === 'topo' ? 39 : 43} r="2.2" fill="#141414" />
    </g>
    {/* boca */}
    {lado === 'fim'
      ? <path d="M24 55 Q32 62 40 55" stroke="#141414" strokeWidth="3" fill="none" strokeLinecap="round" />
      : <ellipse cx="32" cy="57" rx="4" ry="5" fill="#141414" />}
    {/* bochechas */}
    <circle cx="16" cy="52" r="3" fill="#ff7a59" opacity=".7" />
    <circle cx="48" cy="52" r="3" fill="#ff7a59" opacity=".7" />
    {/* bracinhos */}
    <path className="fdr-braco-e" d="M8 46 Q0 40 2 32" stroke="#141414" strokeWidth="3" fill="none" strokeLinecap="round" />
    <path className="fdr-braco-d" d="M56 46 Q64 40 62 32" stroke="#141414" strokeWidth="3" fill="none" strokeLinecap="round" />
  </svg>
);

const FimDaRolagem = () => {
  const [aviso, setAviso] = useState<{ lado: Lado; frase: string; id: number } | null>(null);
  const acum = useRef({ lado: 'fim' as Lado, total: 0, ultimo: 0 });
  const ultimaVez = useRef(0);
  const ultimaFrase = useRef<string | undefined>(undefined);
  const toque = useRef<{ y: number; el: HTMLElement | null } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const mostra = (lado: Lado) => {
      const agora = Date.now();
      if (agora - ultimaVez.current < 4000) return;
      ultimaVez.current = agora;
      const frase = sorteia(lado === 'fim' ? FRASES_FIM : FRASES_TOPO, ultimaFrase.current);
      ultimaFrase.current = frase;
      setAviso({ lado, frase, id: agora });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setAviso(null), 2600);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      const el = achaRolavel(e.target);
      if (!el) return;
      const lado: Lado = e.deltaY > 0 ? 'fim' : 'topo';
      if (!naBorda(el, lado)) { acum.current.total = 0; return; }
      const agora = Date.now();
      const a = acum.current;
      if (a.lado !== lado || agora - a.ultimo > 700) a.total = 0;
      a.lado = lado; a.ultimo = agora;
      a.total += Math.min(Math.abs(e.deltaY), 120);
      if (a.total > 420) { a.total = 0; mostra(lado); }
    };

    const onTouchStart = (e: TouchEvent) => {
      toque.current = { y: e.touches[0].clientY, el: achaRolavel(e.target) };
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = toque.current;
      if (!t || !t.el) return;
      const dy = e.touches[0].clientY - t.y; // >0 puxando pra baixo (quer ver o topo)
      const lado: Lado = dy > 0 ? 'topo' : 'fim';
      if (!naBorda(t.el, lado)) { t.y = e.touches[0].clientY; return; }
      if (Math.abs(dy) > 110) { toque.current = null; mostra(lado); }
    };

    window.addEventListener('wheel', onWheel, { passive: true, capture: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true } as any);
      window.removeEventListener('touchstart', onTouchStart, { capture: true } as any);
      window.removeEventListener('touchmove', onTouchMove, { capture: true } as any);
      window.clearTimeout(timer.current);
    };
  }, []);

  if (!aviso) return null;
  const topo = aviso.lado === 'topo';
  return (
    <div
      key={aviso.id}
      role="status"
      aria-live="polite"
      className={`fdr ${topo ? 'fdr-topo' : 'fdr-fim'}`}
      onClick={() => setAviso(null)}
    >
      <style>{`
        .fdr{position:fixed;left:50%;z-index:9999;display:flex;align-items:center;gap:10px;pointer-events:auto;cursor:pointer;transform:translateX(-50%)}
        .fdr-fim{bottom:10px;animation:fdr-sobe 2.6s cubic-bezier(.3,1.6,.5,1) forwards}
        .fdr-topo{top:0;flex-direction:row;animation:fdr-desce 2.6s cubic-bezier(.3,1.6,.5,1) forwards}
        .fdr-balao{background:#fff;color:#141414;border:2px solid #141414;border-radius:12px;padding:8px 12px;font:700 14px/1.2 Inter,system-ui,sans-serif;white-space:nowrap;box-shadow:3px 3px 0 #141414}
        .fdr-boneco{animation:fdr-balanca .5s ease-in-out .35s 3 alternate}
        .fdr-braco-e{transform-origin:8px 46px;animation:fdr-aceno .25s ease-in-out .4s 6 alternate}
        .fdr-braco-d{transform-origin:56px 46px;animation:fdr-aceno-d .25s ease-in-out .4s 6 alternate}
        .fdr-olhos{animation:fdr-pisca 2.6s steps(1) forwards}
        @keyframes fdr-sobe{0%{transform:translate(-50%,140%)}14%{transform:translate(-50%,0)}86%{transform:translate(-50%,0);opacity:1}100%{transform:translate(-50%,140%);opacity:.2}}
        @keyframes fdr-desce{0%{transform:translate(-50%,-140%)}14%{transform:translate(-50%,0)}86%{transform:translate(-50%,0);opacity:1}100%{transform:translate(-50%,-140%);opacity:.2}}
        @keyframes fdr-balanca{from{rotate:-8deg}to{rotate:8deg}}
        .fdr-topo .fdr-boneco{transform-origin:32px 0}
        @keyframes fdr-aceno{from{transform:rotate(0)}to{transform:rotate(-35deg)}}
        @keyframes fdr-aceno-d{from{transform:rotate(0)}to{transform:rotate(35deg)}}
        @keyframes fdr-pisca{0%,44%,50%,100%{transform:scaleY(1)}46%{transform:scaleY(.1)}}
        .fdr-olhos{transform-origin:32px 41px}
        @media (prefers-reduced-motion: reduce){.fdr,.fdr-boneco,.fdr-braco-e,.fdr-braco-d,.fdr-olhos{animation:none!important}}
      `}</style>
      <Etiqueta lado={aviso.lado} />
      <div className="fdr-balao">{aviso.frase}</div>
    </div>
  );
};

export default FimDaRolagem;
