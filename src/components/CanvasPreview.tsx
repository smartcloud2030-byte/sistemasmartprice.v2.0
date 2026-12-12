import React, { useEffect, useRef, useState } from 'react';
import { Stage, Layer, Image as KonvaImage, Text, Transformer, Rect, Group } from 'react-konva';
import { motion, AnimatePresence } from 'motion/react';
import { useStore, isThreeProduct } from '../store';
import useImage from 'use-image';
import { getProxyUrl } from '../lib/utils';
import Konva from 'konva';
import JsBarcode from 'jsbarcode';
import { ajustarCaixasTravadas, CaixaTexto } from '../lib/travaTexto';

const A4_WIDTH = 794; // 210mm at 96dpi
const A4_HEIGHT = 1123; // 297mm at 96dpi

// Largura real de um texto na fonte do preço, pra encaixar os centavos logo depois do inteiro.
let measureCtx: CanvasRenderingContext2D | null = null;
const measureTextWidth = (text: string, fontSize: number, fontFamily: string, fontStyle: string) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * fontSize * 0.55;
  measureCtx.font = `${fontStyle === 'normal' ? '' : fontStyle} ${fontSize}px "${fontFamily}"`.trim();
  return measureCtx.measureText(text).width;
};

const CanvasPreview = ({ id = "placa", registerExport = true }: { id?: string; registerExport?: boolean }) => {
  const { 
    textElements1, textElements2, textElements3,
    productImage1, productImage2, productImage3,
    background, setElement, setProductImage,
    zoom, setZoom,
    selectedId, setSelectedId,
    isPrinting,
    layouts, activeLayoutIndex,
    orientation,
    optionalText1, optionalText2, optionalText3, setOptionalText,
    customTexts,
    isSingleProduct,
    codigoBarras1,
    mostrarCodigoBarras
  } = useStore();
  const activeLayout = layouts[activeLayoutIndex];

  // Código de barras do produto escolhido, desenhado num <canvas> pelo JsBarcode
  // e colocado no canto da plaquinha (só nos modelos com showBarcode — varejo).
  const barcodeCanvas = React.useMemo(() => {
    const codigo = (codigoBarras1 || '').replace(/\D/g, '');
    if (!activeLayout?.showBarcode || !mostrarCodigoBarras || codigo.length < 6) return null;
    const formato = codigo.length === 13 ? 'EAN13' : codigo.length === 8 ? 'EAN8' : codigo.length === 12 ? 'UPC' : 'CODE128';
    const tentar = (fmt: string) => {
      const c = document.createElement('canvas');
      JsBarcode(c, codigo, { format: fmt, width: 3, height: 90, fontSize: 24, margin: 4, background: 'transparent', lineColor: '#2b2b2b', displayValue: true });
      return c;
    };
    try { return tentar(formato); } catch { try { return tentar('CODE128'); } catch { return null; } }
  }, [codigoBarras1, activeLayout?.showBarcode, mostrarCodigoBarras]);
  const stageRef = useRef<any>(null);
  const productImg1Ref = useRef<any>(null);
  const productImg2Ref = useRef<any>(null);
  const productImg3Ref = useRef<any>(null);
  const trRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  const [bgImg, bgStatus] = useImage(getProxyUrl(background.url) || '', 'anonymous');
  // Miniatura do fundo (a mesma dos cards de "Modelos Disponíveis", então já
  // costuma estar no cache): aparece na hora enquanto a imagem em tamanho
  // real ainda baixa, em vez de a tela ficar só com um véu branco.
  const bgThumbUrl = getProxyUrl(background.url, { thumbnail: true });
  const [bgThumb] = useImage(bgThumbUrl && bgThumbUrl !== getProxyUrl(background.url) ? bgThumbUrl : '', 'anonymous');
  const [displayedBg, setDisplayedBg] = useState<{url: string, img: HTMLImageElement} | null>(null);
  const [nextBg, setNextBg] = useState<{url: string, img: HTMLImageElement} | null>(null);
  
  const [prodImg1] = useImage(getProxyUrl(productImage1.url) || '', 'anonymous');
  const [prodImg2] = useImage(getProxyUrl(productImage2.url) || '', 'anonymous');
  const [prodImg3] = useImage(getProxyUrl(productImage3.url) || '', 'anonymous');
  const [autoScale, setAutoScale] = useState(1);
  if (!activeLayout) return null;

  // Faster background switching with double buffering
  useEffect(() => {
    // Reset displayedBg if activeLayoutIndex changes to prevent showing old background on new layout
    if (displayedBg && displayedBg.url !== background.url) {
      setDisplayedBg(null);
      setNextBg(null);
    }
  }, [activeLayoutIndex]);

  useEffect(() => {
    if (bgImg && background.url) {
      if (!displayedBg) {
        setDisplayedBg({ url: background.url, img: bgImg });
      } else if (displayedBg.url !== background.url) {
        setNextBg({ url: background.url, img: bgImg });
        // After a very short delay, swap them to ensure smoothness
        const timer = setTimeout(() => {
          setDisplayedBg({ url: background.url, img: bgImg });
          setNextBg(null);
        }, 30); // Even shorter delay for faster response
        return () => clearTimeout(timer);
      }
    } else if (!background.url) {
      setDisplayedBg(null);
      setNextBg(null);
    }
  }, [bgImg, background.url, activeLayoutIndex]);

  // Recorte "cover" (preenche a folha, corta as sobras centralizado).
  const cropCover = (img: HTMLImageElement) => {
    const scale = Math.max(currentWidth / img.width, currentHeight / img.height);
    const cropWidth = currentWidth / scale;
    const cropHeight = currentHeight / scale;
    return { x: (img.width - cropWidth) / 2, y: (img.height - cropHeight) / 2, width: cropWidth, height: cropHeight };
  };

  // If the URL changed but we are still showing the old one, we might want to show a loader
  const isBgLoading = background.url && (!displayedBg || (displayedBg.url !== background.url && !nextBg));

  // Force portrait for "Quart Suplem Maxi" as requested by user
  const isQuartSuplemMaxi = activeLayout.name === 'Quart Suplem Maxi';
  const isLandscape = !isQuartSuplemMaxi && orientation === 'landscape';
  const currentWidth = isLandscape ? A4_HEIGHT : A4_WIDTH;
  const currentHeight = isLandscape ? A4_WIDTH : A4_HEIGHT;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateScale = () => {
      if (!container) return;
      const margin = 20; // Reduced margin
      const containerWidth = container.clientWidth - margin;
      const containerHeight = container.clientHeight - margin;
      
      if (containerWidth <= 0 || containerHeight <= 0) return;

      const scaleW = containerWidth / currentWidth;
      const scaleH = containerHeight / currentHeight;
      
      const newScale = Math.min(scaleW, scaleH);
      setAutoScale(newScale);
    };

    const resizeObserver = new ResizeObserver(() => {
      updateScale();
    });

    resizeObserver.observe(container);
    // Initial update with a small delay to ensure container is ready
    const timer = setTimeout(updateScale, 100);

    return () => {
      resizeObserver.disconnect();
      clearTimeout(timer);
    };
  }, [currentWidth, currentHeight]);

  useEffect(() => {
    if (selectedId && trRef.current) {
      const stage = stageRef.current;
      const selectedNode = stage.findOne('#' + selectedId);
      if (selectedNode) {
        trRef.current.nodes([selectedNode]);
        trRef.current.getLayer().batchDraw();
      } else {
        trRef.current.nodes([]);
      }
    } else if (trRef.current) {
      trRef.current.nodes([]);
    }
  }, [selectedId]);

  const handleExport = () => {
    if (!stageRef.current) return '';
    // Use JPEG with 0.8 quality to significantly reduce memory usage
    // while maintaining high resolution (pixelRatio: 2)
    return stageRef.current.toDataURL({ 
      mimeType: 'image/jpeg', 
      quality: 0.8, 
      pixelRatio: 2 
    });
  };

  const handleExportPNG = () => {
    if (!stageRef.current) return '';
    // High quality PNG export
    return stageRef.current.toDataURL({ 
      mimeType: 'image/png',
      pixelRatio: 3 
    });
  };

  useEffect(() => {
    if (id === "placa" && registerExport) {
      (window as any).getCanvasData = handleExport;
      (window as any).getCanvasPNGData = handleExportPNG;
    }
  }, [id, registerExport]);

  // Trava: caixas de nome/subtítulo/descrição/preço fixas e fonte reduzida pra não cortar nem sobrepor.
  const textLock = !!activeLayout?.textLock;
  const fontStyleOf = (el: any) => `${el.isBold ? 'bold' : ''} ${el.isItalic ? 'italic' : ''}`.trim() || 'normal';
  const slotRendered = (slot: 1 | 2 | 3) => {
    const productImage = slot === 1 ? productImage1 : slot === 2 ? productImage2 : productImage3;
    if (!productImage.visible || (slot > 1 && isSingleProduct)) return false;
    if (slot === 3 && !(activeLayout?.hasThirdProduct || isThreeProduct(activeLayout?.name || '', activeLayoutIndex))) return false;
    return true;
  };
  const lockedFontSizes: Record<string, number> = {};
  if (textLock) {
    const caixas: (CaixaTexto & { el: any })[] = [];
    ([1, 2, 3] as const).forEach((slot) => {
      if (!slotRendered(slot)) return;
      const els = slot === 1 ? textElements1 : slot === 2 ? textElements2 : textElements3;
      (['name', 'subtitle', 'description', 'price'] as const).forEach((key) => {
        const el = els[key];
        if (!el?.visible) return;
        const text = String(el.text || '');
        const isPrice = key === 'price' && !text.includes('%');
        const width = isPrice
          ? el.fontSize * 0.45 + measureTextWidth(text.replace(/[^\d,.]/g, '') || '0,00', el.fontSize, el.fontFamily || 'Inter', fontStyleOf(el))
          : (el.width || (key === 'price' ? 200 : 700));
        caixas.push({ id: `${slot}-${key}`, tipo: isPrice ? 'preco' : 'texto', x: el.x, y: el.y, width, fontSize: el.fontSize, text, el });
      });
    });
    Object.assign(lockedFontSizes, ajustarCaixasTravadas(caixas, currentHeight, {
      altura: (c, fs) => new Konva.Text({
        text: c.text, fontSize: fs, width: c.width, wrap: 'word', lineHeight: 1.2,
        fontFamily: (c as any).el.fontFamily || 'Inter', fontStyle: fontStyleOf((c as any).el),
      }).height(),
      larguraPalavra: (c, palavra, fs) => measureTextWidth(palavra, fs, (c as any).el.fontFamily || 'Inter', fontStyleOf((c as any).el)),
    }));
  }
  const withLockedSize = (slot: 1 | 2 | 3, key: string, el: any) => {
    const fs = lockedFontSizes[`${slot}-${key}`];
    return fs !== undefined && fs !== el.fontSize ? { ...el, fontSize: fs } : el;
  };
  const selectUnlessLocked = (id: string) => { if (!textLock) setSelectedId(id); };

  // Price formatting logic
  const renderPrice = (slot: 1 | 2 | 3, el: any, key: string) => {
    if (!el.visible) return null;
    if (slot === 3 && !productImage3.visible) return null;
    const priceStr = (el.text || '0,00').trim();
    
    // Check if it's a discount percentage
    if (priceStr.includes('%')) {
      return (
        <Group 
          key={key}
          id={`text-${slot}-price`}
          x={el.x} 
          y={el.y} 
          draggable={!textLock}
          onClick={() => selectUnlessLocked(`text-${slot}-price`)}
          onTap={() => selectUnlessLocked(`text-${slot}-price`)}
          onDragEnd={(e) => setElement(slot, 'price', { x: e.target.x(), y: e.target.y() })}
          onTransformEnd={(e) => {
            const node = e.target;
            const scaleX = node.scaleX();
            node.scaleX(1);
            node.scaleY(1);
            setElement(slot, 'price', {
              x: node.x(),
              y: node.y(),
              fontSize: Math.max(10, el.fontSize * scaleX),
            });
          }}
        >
          <Text
            text={priceStr}
            fontSize={el.fontSize}
            fill={el.color}
            fontStyle={`${el.isBold ? 'bold' : ''} ${el.isItalic ? 'italic' : ''}`.trim() || 'normal'}
            fontFamily={el.fontFamily || 'Inter'}
            align="center"
            width={el.width || 200}
          />
        </Group>
      );
    }

    // Improved regex to handle thousands separators and different formats
    // Matches: "R$ 1.250,00", "1250.00", "1,250.00", "10", etc.
    const cleanPrice = priceStr.replace(/[^\d,.]/g, '');
    const parts = cleanPrice.split(/[,.]/);
    
    let mainValue = '0';
    let cents = '00';
    
    if (parts.length > 1) {
      cents = parts.pop() || '00';
      mainValue = parts.join('');
    } else {
      mainValue = parts[0] || '0';
    }
    
    // Fallback if parsing fails
    if (!mainValue) mainValue = '0';
    if (cents.length === 1) cents += '0';
    if (cents.length > 2) cents = cents.substring(0, 2);
    
    const isSelected = selectedId === `text-${slot}-price`;
    const fontStyle = `${el.isBold ? 'bold' : ''} ${el.isItalic ? 'italic' : ''}`.trim() || 'normal';
    const fontFamily = el.fontFamily || 'Inter';

    const handlePriceTransformEnd = (e: any) => {
      const node = e.target;
      const scaleX = node.scaleX();
      node.scaleX(1);
      node.scaleY(1);
      setElement(slot, 'price', {
        x: node.x(),
        y: node.y(),
        fontSize: Math.max(10, el.fontSize * scaleX),
      });
    };

    // Modo encarte: "R$" pequeno embaixo à esquerda, inteiro grande e ",49" pequeno no alto.
    if (activeLayout?.priceStyle === 'encarte') {
      const currencySize = el.fontSize * 0.25;
      const centsSize = el.fontSize * 0.45;
      const mainX = el.fontSize * 0.32;
      const mainWidth = measureTextWidth(mainValue, el.fontSize, fontFamily, fontStyle) - 2 * mainValue.length; // letterSpacing -2
      return (
        <Group
          key={key}
          id={`text-${slot}-price`}
          x={el.x}
          y={el.y}
          draggable={!textLock}
          onClick={() => selectUnlessLocked(`text-${slot}-price`)}
          onTap={() => selectUnlessLocked(`text-${slot}-price`)}
          onDragEnd={(e) => setElement(slot, 'price', { x: e.target.x(), y: e.target.y() })}
          onTransformEnd={handlePriceTransformEnd}
        >
          <Text
            text="R$"
            fontSize={currencySize}
            fill={el.color}
            fontStyle={fontStyle}
            fontFamily={fontFamily}
            y={el.fontSize * 0.42}
          />
          <Text
            text={mainValue}
            x={mainX}
            fontSize={el.fontSize}
            fill={el.color}
            fontStyle={fontStyle}
            fontFamily={fontFamily}
            letterSpacing={-2}
          />
          <Text
            text={`,${cents}`}
            x={mainX + mainWidth + el.fontSize * 0.02}
            y={el.fontSize * 0.06}
            fontSize={centsSize}
            fill={el.color}
            fontStyle={fontStyle}
            fontFamily={fontFamily}
          />
          {activeLayout?.priceUnit && (
            <Text
              text={activeLayout.priceUnit}
              x={(() => {
                // centraliza o "un" embaixo dos centavos (sem encostar na vírgula)
                const ini = mainX + mainWidth + el.fontSize * 0.02 + measureTextWidth(',', centsSize, fontFamily, fontStyle);
                const larg = measureTextWidth(String(cents), centsSize, fontFamily, fontStyle);
                return ini + (larg - measureTextWidth(activeLayout.priceUnit || '', el.fontSize * 0.13, fontFamily, fontStyle)) / 2;
              })()}
              y={el.fontSize * 0.06 + centsSize + el.fontSize * 0.02}
              fontSize={el.fontSize * 0.13}
              fill={el.color}
              fontStyle={fontStyle}
              fontFamily={fontFamily}
            />
          )}
        </Group>
      );
    }

    return (
      <Group 
        key={key}
        id={`text-${slot}-price`}
        x={el.x} 
        y={el.y} 
        draggable={!textLock}
        onClick={() => selectUnlessLocked(`text-${slot}-price`)}
        onTap={() => selectUnlessLocked(`text-${slot}-price`)}
        onDragEnd={(e) => setElement(slot, 'price', { x: e.target.x(), y: e.target.y() })}
        onTransformEnd={(e) => {
          const node = e.target;
          const scaleX = node.scaleX();
          node.scaleX(1);
          node.scaleY(1);
          setElement(slot, 'price', {
            x: node.x(),
            y: node.y(),
            fontSize: Math.max(10, el.fontSize * scaleX),
          });
        }}
      >
        {/* R$: Label - Small and aligned with the main price */}
        <Text
          text="R$:"
          fontSize={el.fontSize * 0.25}
          fill={el.color}
          fontStyle={`${el.isBold ? 'bold' : ''} ${el.isItalic ? 'italic' : ''}`.trim() || 'normal'}
          fontFamily={el.fontFamily || 'Inter'}
          y={el.fontSize * 0.5}
        />
        
        {/* Main Value and Cents - Large and bold */}
        <Text
          text={`${mainValue},${cents}`}
          x={el.fontSize * 0.45}
          fontSize={el.fontSize}
          fill={el.color}
          fontStyle={`${el.isBold ? 'bold' : ''} ${el.isItalic ? 'italic' : ''}`.trim() || 'normal'}
          fontFamily={el.fontFamily || 'Inter'}
          letterSpacing={-2}
        />

        {/* cada text - aligned with the last digit at the bottom */}
        <Text
          text="cada"
          x={el.fontSize * 0.45 + (mainValue.length + cents.length + 1) * el.fontSize * 0.52 - el.fontSize * 0.6}
          y={el.fontSize * 0.92}
          width={el.fontSize * 0.6}
          align="right"
          fontSize={el.fontSize * 0.18}
          fill={el.color}
          fontStyle={`${el.isBold ? 'bold' : ''} ${el.isItalic ? 'italic' : ''}`.trim() || 'normal'}
          fontFamily={el.fontFamily || 'Inter'}
        />
      </Group>
    );
  };

  const renderProduct = (slot: 1 | 2 | 3) => {
    const textElements = slot === 1 ? textElements1 : slot === 2 ? textElements2 : textElements3;
    const productImage = slot === 1 ? productImage1 : slot === 2 ? productImage2 : productImage3;
    const prodImg = slot === 1 ? prodImg1 : slot === 2 ? prodImg2 : prodImg3;
    const imgRef = slot === 1 ? productImg1Ref : slot === 2 ? productImg2Ref : productImg3Ref;

    const currentLayout = layouts[activeLayoutIndex];
    const isThree = isThreeProduct(currentLayout?.name || '', activeLayoutIndex);
    const isUltra = currentLayout?.name?.toUpperCase() === 'PADRÃO ULTRA';

    if (!productImage.visible || (slot > 1 && isSingleProduct)) return null;

    const hasThird = currentLayout?.hasThirdProduct || isThree;
    
    if (slot === 3 && !hasThird) return null;

    // Calculate aspect ratio maintained dimensions to prevent stretching
    let displayWidth = productImage.width;
    let displayHeight = productImage.height;
    let displayX = productImage.x;
    let displayY = productImage.y;

    if (prodImg && prodImg.width > 0 && prodImg.height > 0) {
      const imageAspect = prodImg.width / prodImg.height;
      const targetAspect = productImage.width / productImage.height;

      if (imageAspect > targetAspect) {
        // Image is wider than target box - fit to width
        displayHeight = productImage.width / imageAspect;
        displayY += (productImage.height - displayHeight) / 2;
      } else {
        // Image is taller than target box - fit to height
        displayWidth = productImage.height * imageAspect;
        displayX += (productImage.width - displayWidth) / 2;
      }
    }

    return (
      <Group key={`product-slot-${slot}`}>
        {/* Product Image */}
        {prodImg && productImage.visible && (
          <KonvaImage
            key={`prod-img-${slot}`}
            id={`product${slot}`}
            ref={imgRef}
            image={prodImg}
            x={displayX}
            y={displayY}
            width={displayWidth}
            height={displayHeight}
            rotation={productImage.rotation}
            opacity={productImage.opacity}
            shadowColor="black"
            shadowBlur={16}
            shadowOffsetY={10}
            shadowOpacity={0.35}
            draggable={!productImage.locked}
            onClick={() => setSelectedId(`product${slot}`)}
            onTap={() => setSelectedId(`product${slot}`)}
            onDragEnd={(e) => {
              const node = e.target;
              // Compensate for centering offset when saving position
              const xOffset = (productImage.width - displayWidth) / 2;
              const yOffset = (productImage.height - displayHeight) / 2;
              setProductImage(slot, { 
                x: node.x() - xOffset, 
                y: node.y() - yOffset 
              });
            }}
            onTransformEnd={(e) => {
              const node = imgRef.current;
              const scaleX = node.scaleX();
              const scaleY = node.scaleY();
              node.scaleX(1);
              node.scaleY(1);
              
              // Save the new dimensions (which will now have the correct aspect ratio)
              setProductImage(slot, {
                x: node.x(),
                y: node.y(),
                width: Math.max(5, node.width() * scaleX),
                height: Math.max(5, node.height() * scaleY),
                rotation: node.rotation(),
              });
            }}
          />
        )}

        {/* Text Elements */}
        {(Object.keys(textElements) as Array<keyof typeof textElements1>).map((key) => {
          const el = withLockedSize(slot, String(key), textElements[key as keyof typeof textElements]);
          if (!el.visible) return null;
          
          if (key === 'price') return renderPrice(slot, el, `${slot}-${key}`);

          const isSelected = selectedId === `text-${slot}-${String(key)}`;

          return (
            <Group key={`${slot}-${String(key)}`}>
              {/* Visual box like Excel when selected - Hidden when printing */}
              {isSelected && !isPrinting && (
                <Rect
                  x={el.x - 5}
                  y={el.y - 5}
                  width={el.width + 10}
                  height={el.fontSize * 1.5} // Approximate height
                  stroke="#3b82f6"
                  strokeWidth={1}
                  dash={[5, 5]}
                />
              )}
              <Text
                id={`text-${slot}-${String(key)}`}
                text={el.text}
                x={el.x}
                y={el.y}
                fontSize={el.fontSize}
                fill={el.color}
                fontStyle={`${el.isBold ? 'bold' : ''} ${el.isItalic ? 'italic' : ''}`.trim() || 'normal'}
                fontFamily={el.fontFamily || 'Inter'}
                align={el.align}
                width={el.width || 700}
                lineHeight={1.2}
                draggable={!textLock}
                wrap="word"
                onClick={() => selectUnlessLocked(`text-${slot}-${String(key)}`)}
                onTap={() => selectUnlessLocked(`text-${slot}-${String(key)}`)}
                onDragEnd={(e) => {
                  setElement(slot, key as any, { x: e.target.x(), y: e.target.y() });
                }}
                onTransformEnd={(e) => {
                  const node = e.target;
                  const scaleX = node.scaleX();
                  node.scaleX(1);
                  node.scaleY(1);
                  setElement(slot, key as any, {
                    x: node.x(),
                    y: node.y(),
                    width: Math.max(5, node.width() * scaleX),
                  });
                }}
              />
            </Group>
          );
        })}
      </Group>
    );
  };

  return (
    <div ref={containerRef} className="relative flex flex-col justify-center items-center bg-zinc-100 dark:bg-zinc-900 overflow-hidden h-full max-h-full">
      {/* Zoom Controls — discreto: baixa opacidade em repouso, revela no hover */}
      {!isPrinting && (
        <div className="absolute bottom-4 right-4 z-50 flex items-center gap-1.5 bg-white/70 dark:bg-zinc-800/70 backdrop-blur-sm px-1.5 py-1 rounded-full shadow-sm border border-zinc-200/60 dark:border-zinc-700/60 no-print opacity-35 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
          <button
            onClick={() => setZoom(Math.max(0.1, zoom - 0.1))}
            className="w-5 h-5 flex items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-500 dark:text-zinc-400 text-xs leading-none"
          >
            -
          </button>
          <input
            type="range"
            min="0.1"
            max="3"
            step="0.1"
            value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            className="w-14 h-1 accent-blue-500"
          />
          <button
            onClick={() => setZoom(Math.min(3, zoom + 0.1))}
            className="w-5 h-5 flex items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-500 dark:text-zinc-400 text-xs leading-none"
          >
            +
          </button>
          <span className="text-[9px] font-medium text-zinc-400 w-8 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom(1)}
            className="px-1.5 py-0.5 text-[8px] uppercase tracking-wider font-bold text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded hover:bg-zinc-100 dark:hover:bg-zinc-700"
          >
            Reset
          </button>
        </div>
      )}

      <div className={`flex-1 w-full overflow-auto flex items-center justify-center custom-scrollbar ${isPrinting ? 'p-0 m-0 bg-white' : 'p-8'}`}>
        <AnimatePresence mode="wait">
          <motion.div 
            key={activeLayoutIndex}
            id={id}
            initial={isPrinting ? { opacity: 1 } : { opacity: 0.8, scale: 0.98 }}
            animate={isPrinting ? { opacity: 1 } : { opacity: 1, scale: 1 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className={`bg-white ${isPrinting ? 'shadow-none' : 'shadow-2xl transition-shadow duration-300 ease-out'}`}
            style={{ 
              width: isPrinting ? currentWidth : currentWidth * autoScale * zoom, 
              height: isPrinting ? currentHeight : currentHeight * autoScale * zoom,
              transformOrigin: 'top left'
            }}
          >
        <Stage
          width={isPrinting ? currentWidth : currentWidth * autoScale * zoom}
          height={isPrinting ? currentHeight : currentHeight * autoScale * zoom}
          scaleX={isPrinting ? 1 : autoScale * zoom}
          scaleY={isPrinting ? 1 : autoScale * zoom}
          ref={stageRef}
          // Impressão física força o canvas a ocupar o tamanho real da folha A4
          // (210x297mm, ~300dpi) via CSS — pixelRatio 2 (equivale a ~192dpi) fica
          // borrado quando esticado até lá. Sobe pra 3 (~288dpi, mesmo nível já
          // usado no "Baixar PNG") só na hora de imprimir; na edição continua 2
          // pra não pesar a performance à toa.
          pixelRatio={isPrinting ? 3 : 2}
          onMouseDown={(e) => {
            if (e.target === e.target.getStage()) {
              setSelectedId(null);
              return;
            }
          }}
        >
          <Layer>
            {/* Background */}
            {displayedBg?.img && (
              <KonvaImage
                image={displayedBg.img}
                width={currentWidth}
                height={currentHeight}
                crop={cropCover(displayedBg.img)}
                onMouseDown={() => setSelectedId(null)}
              />
            )}

            {isBgLoading && bgThumb && (
              <KonvaImage
                image={bgThumb}
                width={currentWidth}
                height={currentHeight}
                crop={cropCover(bgThumb)}
                listening={false}
              />
            )}

            {isBgLoading && !bgThumb && (
              <Rect 
                width={currentWidth}
                height={currentHeight}
                fill="rgba(255,255,255,0.5)"
              />
            )}

            {/* Single Product Overlay - Blank lower half (Move it here so it's behind products) */}
            {isSingleProduct && (
              <Rect
                x={0}
                y={currentHeight / 2}
                width={currentWidth}
                height={currentHeight / 2}
                fill="white"
                listening={false}
              />
            )}

            {renderProduct(1)}
            {renderProduct(2)}
            {renderProduct(3)}

            {barcodeCanvas && (() => {
              const pos = activeLayout?.barcodePos || { x: currentWidth - 200, y: currentHeight - 90, width: 180, height: 70 };
              return (
                <KonvaImage
                  image={barcodeCanvas}
                  x={pos.x}
                  y={pos.y}
                  width={pos.width}
                  height={pos.height}
                  listening={false}
                />
              );
            })()}

            {(activeLayout?.textosExtras || []).map((t) => {
              const familia = t.fontFamily || 'Anton';
              const m = t.preco ? String(t.texto || '').replace(/^\s*R\$\s*/i, '').trim().match(/^(\d+)[,.](\d{1,2})$/) : null;
              if (!m) {
                return (
                  <Text key={`extra-${t.id}`} text={t.texto} x={t.x} y={t.y} width={t.width} align={t.align || 'center'}
                    fontSize={t.fontSize} fill={t.color} fontFamily={familia} listening={false} />
                );
              }
              const fs = t.fontSize, rs = fs * 0.25, cs = fs * 0.45;
              const medir = (txt: string, tam: number) => new Konva.Text({ text: txt, fontSize: tam, fontFamily: familia }).width();
              const wR = medir('R$', rs), wI = medir(m[1], fs), wC = medir(',' + m[2], cs), gap = fs * 0.06;
              const total = wR + gap + wI + wC;
              const x0 = t.x + ((t.align || 'center') === 'left' ? 0 : (t.align === 'right' ? t.width - total : (t.width - total) / 2));
              return (
                <Group key={`extra-${t.id}`} x={x0} y={t.y} listening={false}>
                  <Text text="R$" x={0} y={fs * 0.5} fontSize={rs} fill={t.color} fontFamily={familia} />
                  <Text text={m[1]} x={wR + gap} y={0} fontSize={fs} fill={t.color} fontFamily={familia} />
                  <Text text={',' + m[2]} x={wR + gap + wI} y={fs * 0.06} fontSize={cs} fill={t.color} fontFamily={familia} />
                  {t.unidade && (
                    <Text text={t.unidade} x={wR + gap + wI + medir(',', cs) + (medir(m[2], cs) - medir(t.unidade, fs * 0.13)) / 2} y={fs * 0.06 + cs + fs * 0.02} fontSize={fs * 0.13} fill={t.color} fontFamily={familia} />
                  )}
                </Group>
              );
            })}

            {/* Optional Text */}
            <>
              {optionalText1.active && (
                  <Group
                    id="optional-text-1"
                    x={optionalText1.x}
                    y={optionalText1.y}
                    draggable
                    onClick={() => setSelectedId('optional-text-1')}
                    onTap={() => setSelectedId('optional-text-1')}
                    onDragEnd={(e) => setOptionalText(1, { x: e.target.x(), y: e.target.y() })}
                    onTransformEnd={(e) => {
                      const node = e.target;
                      const scaleX = node.scaleX();
                      node.scaleX(1);
                      node.scaleY(1);
                      setOptionalText(1, {
                        x: node.x(),
                        y: node.y(),
                        fontSize: Math.max(10, optionalText1.fontSize * scaleX),
                      });
                    }}
                  >
                    <Text
                      text={optionalText1.text || 'Texto Opcional 1'}
                      fontSize={optionalText1.fontSize}
                      fill={optionalText1.color}
                      fontStyle={`${optionalText1.isBold ? 'bold' : ''} ${optionalText1.isItalic ? 'italic' : ''}`.trim() || 'normal'}
                      fontFamily={optionalText1.fontFamily || 'Inter'}
                      align="center"
                      width={300}
                    />
                  </Group>
                )}
                {!isSingleProduct && optionalText2.active && (
                  <Group
                    id="optional-text-2"
                    x={optionalText2.x}
                    y={optionalText2.y}
                    draggable
                    onClick={() => setSelectedId('optional-text-2')}
                    onTap={() => setSelectedId('optional-text-2')}
                    onDragEnd={(e) => setOptionalText(2, { x: e.target.x(), y: e.target.y() })}
                    onTransformEnd={(e) => {
                      const node = e.target;
                      const scaleX = node.scaleX();
                      node.scaleX(1);
                      node.scaleY(1);
                      setOptionalText(2, {
                        x: node.x(),
                        y: node.y(),
                        fontSize: Math.max(10, optionalText2.fontSize * scaleX),
                      });
                    }}
                  >
                    <Text
                      text={optionalText2.text || 'Texto Opcional 2'}
                      fontSize={optionalText2.fontSize}
                      fill={optionalText2.color}
                      fontStyle={`${optionalText2.isBold ? 'bold' : ''} ${optionalText2.isItalic ? 'italic' : ''}`.trim() || 'normal'}
                      fontFamily={optionalText2.fontFamily || 'Inter'}
                      align="center"
                      width={300}
                    />
                  </Group>
                )}
                {!isSingleProduct && optionalText3.active && (
                  <Group
                    id="optional-text-3"
                    x={optionalText3.x}
                    y={optionalText3.y}
                    draggable
                    onClick={() => setSelectedId('optional-text-3')}
                    onTap={() => setSelectedId('optional-text-3')}
                    onDragEnd={(e) => setOptionalText(3, { x: e.target.x(), y: e.target.y() })}
                    onTransformEnd={(e) => {
                      const node = e.target;
                      const scaleX = node.scaleX();
                      node.scaleX(1);
                      node.scaleY(1);
                      setOptionalText(3, {
                        x: node.x(),
                        y: node.y(),
                        fontSize: Math.max(10, optionalText3.fontSize * scaleX),
                      });
                    }}
                  >
                    <Text
                      text={optionalText3.text || 'Texto Opcional 3'}
                      fontSize={optionalText3.fontSize}
                      fill={optionalText3.color}
                      fontStyle={`${optionalText3.isBold ? 'bold' : ''} ${optionalText3.isItalic ? 'italic' : ''}`.trim() || 'normal'}
                      fontFamily={optionalText3.fontFamily || 'Inter'}
                      align="center"
                      width={300}
                    />
                  </Group>
                )}
                {/* Textos extras definidos em "Criar Estilo" — conteúdo e posição
                    fixos (não editáveis aqui), por isso sem draggable/handlers. */}
                {customTexts?.filter((ct) => ct.visible !== false).map((ct) => (
                  <Text
                    key={ct.id}
                    text={ct.text}
                    x={ct.x}
                    y={ct.y}
                    fontSize={ct.fontSize}
                    fill={ct.color}
                    fontStyle={`${ct.isBold ? 'bold' : ''} ${ct.isItalic ? 'italic' : ''}`.trim() || 'normal'}
                    fontFamily={ct.fontFamily || 'Inter'}
                    align={ct.align}
                    width={ct.width || 300}
                  />
                ))}
              </>
            

            {selectedId && !isPrinting && (
              <Transformer
                ref={trRef}
                enabledAnchors={
                  selectedId.includes('price') || selectedId.startsWith('product') || selectedId.startsWith('optional-text')
                    ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
                    : ['middle-left', 'middle-right']
                }
                rotateEnabled={!selectedId.includes('price')}
                boundBoxFunc={(oldBox, newBox) => {
                  if (Math.abs(newBox.width) < 5 || Math.abs(newBox.height) < 5) {
                    return oldBox;
                  }
                  return newBox;
                }}
              />
            )}
          </Layer>
        </Stage>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};

export default CanvasPreview;
