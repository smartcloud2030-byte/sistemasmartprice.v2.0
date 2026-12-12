import React, { useState, useEffect, useMemo } from 'react';
import { useStore, Product, isThreeProduct } from '../store';
import { Search, Package, Check, X, RefreshCw, Plus, Trash2, Pencil } from 'lucide-react';
import { getProxyUrl } from '../lib/utils';

const ProductSelector: React.FC<{
  onSelect?: (product: Product) => void;
  mostrarTodosSemBusca?: boolean;
  /** só admin: cadastrar o que foi buscado e não existe */
  onCadastrar?: (termo: string) => void;
  /** só admin: excluir o produto do cadastro */
  onExcluir?: (product: Product) => void;
  /** só admin: editar o produto do cadastro (nome, preço, código de barras…) */
  onEditar?: (product: Product) => void;
}> = ({
  onSelect,
  mostrarTodosSemBusca = false,
  onCadastrar,
  onExcluir,
  onEditar,
}) => {
  const {
    products, fetchProducts, selectProduct,
    textElements1, textElements2, textElements3,
    productImage3, setElement,
    layouts, activeLayoutIndex,
    optionalText1, optionalText2, optionalText3, setOptionalText,
    isSingleProduct, showOptionalTextControl, showSingleProductControl,
    setFaixaCor
  } = useStore();

  const currentLayoutName = layouts[activeLayoutIndex]?.name || '';
  const isIdosoLayout = currentLayoutName === 'DIA DO IDOSO PL (PI)';

  const showThirdProduct = productImage3.visible;
  const [searchTerm1, setSearchTerm1] = useState('');
  const [searchTerm2, setSearchTerm2] = useState('');
  const [searchTerm3, setSearchTerm3] = useState('');
  const [generalSearchTerm, setGeneralSearchTerm] = useState('');

  useEffect(() => {
    fetchProducts();
  }, []);

  const [isSyncing, setIsSyncing] = useState(false);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetchProducts();
    } finally {
      setIsSyncing(false);
    }
  };

  // Admin recebe o catálogo inteiro (farmácia + varejo); a loja já vem filtrada
  // pelo servidor. Quando os dois ramos estão na lista, divide em duas abas pra
  // os produtos de mercado (quase todos sem foto) não se misturarem com os de farmácia.
  const [ramoVer, setRamoVerState] = useState<'farmacia' | 'varejo'>(() =>
    (typeof localStorage !== 'undefined' && localStorage.getItem('sp_ramo_busca') === 'varejo') ? 'varejo' : 'farmacia');
  const setRamoVer = (r: 'farmacia' | 'varejo') => {
    setRamoVerState(r);
    try { localStorage.setItem('sp_ramo_busca', r); } catch { /* sem storage */ }
  };
  const dividirRamo = useMemo(
    () => products.some(p => p.ramo === 'varejo') && products.some(p => (p.ramo || 'farmacia') === 'farmacia'),
    [products]
  );
  const produtosVisiveis = useMemo(() => {
    if (!dividirRamo) return products;
    return products.filter(p => p.ramo === 'ambos' || (ramoVer === 'varejo' ? p.ramo === 'varejo' : (p.ramo || 'farmacia') === 'farmacia'));
  }, [products, dividirRamo, ramoVer]);

  const seletorRamo = dividirRamo ? (
    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
      {(['farmacia', 'varejo'] as const).map(r => (
        <button
          key={r}
          type="button"
          onClick={() => setRamoVer(r)}
          className={`py-2 rounded-md text-xs font-bold uppercase tracking-wide transition-colors ${
            ramoVer === r ? 'bg-blue-600 text-white' : 'text-zinc-500 hover:text-black dark:hover:text-white'
          }`}
        >
          {r === 'farmacia' ? 'Farmácia (com foto)' : 'Varejo (sem foto)'}
        </button>
      ))}
    </div>
  ) : null;

  const faixas = layouts[activeLayoutIndex]?.faixasCor || [];
  const CORES_FAIXA = ['#e8343d', '#d7141a', '#f28c00', '#ffd200', '#0a7d3b', '#0047bb', '#5b2a86', '#141414'];
  const seletorCores = faixas.length > 0 ? (
    <div className="space-y-3 p-4 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
      <h3 className="text-sm font-semibold text-blue-600 dark:text-blue-400">Cores das faixas</h3>
      {faixas.map((f) => (
        <div key={f.id} className="space-y-1.5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{f.nome}</div>
          <div className="flex flex-wrap items-center gap-2">
            {CORES_FAIXA.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setFaixaCor(f.id, c)}
                aria-label={`Cor ${c}`}
                className={`w-8 h-8 rounded-md border-2 ${f.cor.toLowerCase() === c ? 'border-blue-500 ring-2 ring-blue-500/40' : 'border-zinc-300 dark:border-zinc-700'}`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={f.cor}
              onChange={(e) => setFaixaCor(f.id, e.target.value)}
              aria-label={`Outra cor para ${f.nome}`}
              className="w-8 h-8 p-0 border border-zinc-300 dark:border-zinc-700 rounded-md bg-transparent cursor-pointer"
            />
          </div>
        </div>
      ))}
    </div>
  ) : null;

  const filterProducts = (term: string) => {
    if (!term.trim()) return [];
    const lowerTerm = term.toLowerCase().trim();
    const tokens = lowerTerm.split(/\s+/).filter(t => t.length > 0);

    return produtosVisiveis.filter(p => {
      const searchContent = `${p.name || ''} ${p.category || ''} ${p.description || ''} ${p.barcode || ''} ${p.barcode2 || ''}`.toLowerCase();
      return tokens.every(token => searchContent.includes(token));
    });
  };

  const filteredProducts1 = useMemo(() => filterProducts(searchTerm1), [searchTerm1, produtosVisiveis]);
  const filteredProducts2 = useMemo(() => filterProducts(searchTerm2), [searchTerm2, produtosVisiveis]);
  const filteredProducts3 = useMemo(() => filterProducts(searchTerm3), [searchTerm3, produtosVisiveis]);
  const generalFilteredProducts = useMemo(() => filterProducts(generalSearchTerm), [generalSearchTerm, produtosVisiveis]);
  // por padrão só lista ao buscar; mostrarTodosSemBusca inverte isso pra quem precisa do catálogo inteiro visível
  const generalList = mostrarTodosSemBusca && !generalSearchTerm.trim() ? produtosVisiveis : generalFilteredProducts;

  if (onSelect) {
    return (
      <div className="space-y-4">
        {seletorRamo}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Buscar por nome ou código de barras..."
            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm text-black dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
            value={generalSearchTerm}
            onChange={(e) => setGeneralSearchTerm(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 max-h-[50vh] overflow-y-auto pr-2 custom-scrollbar">
          {generalList.map((product) => (
            <div key={product.id} className="relative group/linha">
            <button
              onClick={() => onSelect(product)}
              className={`w-full text-left p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-blue-400 dark:hover:border-blue-500 bg-white dark:bg-zinc-900 transition-colors flex items-center gap-3 group ${onExcluir && onEditar ? 'pr-20' : onExcluir || onEditar ? 'pr-11' : ''}`}
            >
              <div className="w-11 h-11 rounded-lg bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex-shrink-0">
                {product.image ? (
                  <img
                    src={getProxyUrl(product.thumb_image || product.image, { thumbnail: true })}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                    crossOrigin="anonymous"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <Package className="w-full h-full p-2 text-zinc-400" />
                )}
              </div>
              <div className="flex-grow min-w-0">
                <h4 className="font-medium text-sm truncate text-black dark:text-white">{product.name}</h4>
                <div className="flex items-center gap-2">
                  <p className="text-xs text-blue-600 dark:text-blue-400 font-semibold">{product.price}</p>
                  {product.description && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {product.description}
                    </p>
                  )}
                </div>
              </div>
            </button>
            {(onEditar || onExcluir) && (
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                {onEditar && (
                  <button
                    onClick={() => onEditar(product)}
                    title="Editar produto (nome, preço, código de barras…)"
                    className="p-2 rounded-lg text-zinc-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                )}
                {onExcluir && (
                  <button
                    onClick={() => onExcluir(product)}
                    title="Excluir produto do cadastro"
                    className="p-2 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
            </div>
          ))}
          {generalList.length === 0 && (
            <div className="text-center py-12 text-zinc-400 text-sm">
              {generalSearchTerm.trim() ? 'Nenhum produto encontrado.' : 'Digite para buscar produtos.'}
            </div>
          )}
          {onCadastrar && generalSearchTerm.trim() && (
            <button
              onClick={() => onCadastrar(generalSearchTerm.trim())}
              className={`w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed text-xs font-bold transition-colors ${
                generalList.length === 0
                  ? 'border-emerald-500 text-emerald-500 hover:bg-emerald-500/10'
                  : 'border-zinc-300 dark:border-zinc-700 text-zinc-500 hover:text-emerald-500 hover:border-emerald-500'
              }`}
            >
              <Plus className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">Cadastrar "{generalSearchTerm.trim()}"</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-5">
      {seletorRamo}
      {seletorCores}
      <ProductSlot
        slot={1}
        searchTerm={searchTerm1}
        setSearchTerm={setSearchTerm1}
        filteredProducts={filteredProducts1}
        currentPrice={textElements1.price.text}
        currentName={textElements1.name.text}
        currentDescription={textElements1.description.text}
        setElement={setElement}
        selectProduct={selectProduct}
        isSyncing={isSyncing}
        handleSync={handleSync}
        optionalText={optionalText1}
        setOptionalText={(updates) => setOptionalText(1, updates)}
        isIdosoLayout={isIdosoLayout}
        layouts={layouts}
        activeLayoutIndex={activeLayoutIndex}
        showOptionalTextControl={showOptionalTextControl}
        showSingleProductControl={showSingleProductControl}
      />

      {!isSingleProduct && !layouts[activeLayoutIndex]?.umProduto && (
        <>
          <div className="h-px bg-zinc-200 dark:bg-zinc-800" />

          <ProductSlot
            slot={2}
            searchTerm={searchTerm2}
            setSearchTerm={setSearchTerm2}
            filteredProducts={filteredProducts2}
            currentPrice={textElements2.price.text}
            currentName={textElements2.name.text}
            currentDescription={textElements2.description.text}
            setElement={setElement}
            selectProduct={selectProduct}
            isSyncing={isSyncing}
            handleSync={handleSync}
            optionalText={optionalText2}
            setOptionalText={(updates) => setOptionalText(2, updates)}
            isIdosoLayout={isIdosoLayout}
            layouts={layouts}
            activeLayoutIndex={activeLayoutIndex}
            showOptionalTextControl={showOptionalTextControl}
            showSingleProductControl={showSingleProductControl}
          />

          {showThirdProduct && (
            <>
              <div className="h-px bg-zinc-200 dark:bg-zinc-800" />

              <ProductSlot
                slot={3}
                searchTerm={searchTerm3}
                setSearchTerm={setSearchTerm3}
                filteredProducts={filteredProducts3}
                currentPrice={textElements3.price.text}
                currentName={textElements3.name.text}
                currentDescription={textElements3.description.text}
                setElement={setElement}
                selectProduct={selectProduct}
                isSyncing={isSyncing}
                handleSync={handleSync}
                optionalText={optionalText3}
                setOptionalText={(updates) => setOptionalText(3, updates)}
                isIdosoLayout={isIdosoLayout}
                layouts={layouts}
                activeLayoutIndex={activeLayoutIndex}
                showOptionalTextControl={showOptionalTextControl}
                showSingleProductControl={showSingleProductControl}
              />
            </>
          )}
        </>
      )}
    </div>
  );
};

const ProductSlot = ({
  slot,
  searchTerm,
  setSearchTerm,
  filteredProducts,
  currentPrice,
  currentName,
  currentDescription,
  setElement,
  selectProduct,
  isSyncing,
  handleSync,
  optionalText,
  setOptionalText,
  isIdosoLayout,
  layouts,
  activeLayoutIndex,
  showOptionalTextControl,
  showSingleProductControl
}: {
  slot: 1 | 2 | 3,
  searchTerm: string,
  setSearchTerm: (v: string) => void,
  filteredProducts: any[],
  currentPrice: string,
  currentName: string,
  currentDescription: string,
  setElement: any,
  selectProduct: any,
  isSyncing: boolean,
  handleSync: () => void,
  optionalText?: any,
  setOptionalText?: (updates: any) => void,
  isIdosoLayout?: boolean,
  layouts?: any[],
  activeLayoutIndex?: number,
  showOptionalTextControl?: boolean,
  showSingleProductControl?: boolean
}) => {
  const { isSingleProduct, setSingleProduct } = useStore();

  const umProduto = !!layouts?.[activeLayoutIndex ?? 0]?.umProduto;
  const slotLabel = umProduto ? '' : slot === 1 ? 'Superior' : slot === 2 ? 'Central' : 'Inferior';

  return (
    <div className="space-y-4 p-4 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-blue-600 dark:text-blue-400">
          Produto {slotLabel}
        </h3>
        <button
          onClick={handleSync}
          disabled={isSyncing}
          className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-zinc-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors disabled:opacity-50 text-xs font-medium"
          title="Sincronizar produtos"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          {isSyncing ? 'Sincronizando...' : 'Atualizar'}
        </button>
      </div>

      {/* Toggles */}
      <div className="grid grid-cols-2 gap-2">
        {showSingleProductControl && (
          <div className="flex items-center justify-between px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800">
            <span className="text-xs font-medium text-blue-600 dark:text-blue-400">Só um produto</span>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={isSingleProduct}
                onChange={(e) => setSingleProduct(e.target.checked)}
              />
              <div className="w-9 h-5 bg-zinc-300 dark:bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>
        )}

        {showOptionalTextControl && (
          <div className="flex items-center justify-between px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-orange-600 dark:text-orange-400">Texto opcional</span>
              <div className="relative w-3.5 h-3.5 rounded-full border border-zinc-300 dark:border-zinc-600 overflow-hidden flex-shrink-0" style={{ backgroundColor: optionalText?.color || '#000000' }}>
                <input
                  type="color"
                  value={optionalText?.color || '#000000'}
                  onChange={(e) => setOptionalText?.({ color: e.target.value })}
                  className="absolute inset-0 opacity-0 cursor-pointer w-full h-full scale-150"
                />
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={optionalText?.active || false}
                onChange={(e) => setOptionalText?.({ active: e.target.checked })}
              />
              <div className="w-9 h-5 bg-zinc-300 dark:bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-orange-500"></div>
            </label>
          </div>
        )}
      </div>

      {optionalText?.active && showOptionalTextControl && (
        <input
          type="text"
          placeholder="Digite o texto opcional..."
          className="w-full px-3 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm focus:ring-2 focus:ring-orange-400 outline-none text-black dark:text-white"
          value={optionalText.text || ''}
          onChange={(e) => setOptionalText?.({ text: e.target.value })}
        />
      )}

      {/* Campos manuais */}
      <div className="space-y-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Nome do produto</label>
          <input
            type="text"
            className="w-full px-3 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none text-black dark:text-white"
            value={currentName}
            onChange={(e) => setElement(slot, 'name', { text: e.target.value })}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Descrição</label>
          <textarea
            rows={2}
            className="w-full px-3 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none resize-none text-black dark:text-white"
            value={currentDescription}
            onChange={(e) => setElement(slot, 'description', { text: e.target.value })}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {currentPrice.includes('%') ? 'Valor do desconto' : 'Preço do produto'}
            </label>

            {isIdosoLayout && (
              <div className="flex items-center gap-2 bg-blue-50 dark:bg-blue-900/20 px-2 py-1 rounded-lg">
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400">Ativar desconto</span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={currentPrice.includes('%')}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setElement(slot, 'price', { text: '0%', visible: true });
                      } else {
                        setElement(slot, 'price', { text: 'R$ 0,00', visible: true });
                      }
                    }}
                  />
                  <div className="w-8 h-4 bg-zinc-300 dark:bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-blue-600"></div>
                </label>
              </div>
            )}
          </div>
          <div className="relative">
            <input
              type="text"
              placeholder={currentPrice.includes('%') ? "Ex: 15" : "Ex: R$ 9,99"}
              className="w-full px-3 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm font-semibold text-blue-600 dark:text-blue-400 focus:ring-2 focus:ring-blue-500 outline-none"
              value={currentPrice.includes('%') ? currentPrice.replace('%', '') : currentPrice}
              onChange={(e) => {
                const val = e.target.value;
                if (currentPrice.includes('%')) {
                  const cleanVal = val.replace('%', '');
                  setElement(slot, 'price', { text: cleanVal + '%' });
                } else {
                  setElement(slot, 'price', { text: val });
                }
              }}
            />
            {currentPrice.includes('%') && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-blue-600 dark:text-blue-400 font-semibold text-sm">%</span>
            )}
          </div>
        </div>
      </div>

      {/* Busca */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Buscar produto</label>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Nome ou código de barras..."
            className="w-full pl-9 pr-9 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm text-black dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Lista de produtos */}
      <div className="space-y-1.5 max-h-[200px] overflow-y-auto pr-1 custom-scrollbar">
        {filteredProducts.length > 0 ? (
          filteredProducts.map((product) => {
            const isSelected = currentName === product.name;
            return (
              <button
                key={product.id}
                onClick={() => {
                  selectProduct(slot, product);
                  setSearchTerm('');
                }}
                className={`w-full text-left p-2 rounded-lg border transition-colors flex items-center gap-2.5 ${
                  isSelected
                    ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20'
                    : 'border-zinc-200 dark:border-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600 bg-white dark:bg-zinc-900'
                }`}
              >
                <div className="w-9 h-9 rounded-lg bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex-shrink-0">
                  {product.image ? (
                    <img
                      src={getProxyUrl(product.thumb_image || product.image, { thumbnail: true })}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                      crossOrigin="anonymous"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <Package className="w-full h-full p-1.5 text-zinc-400" />
                  )}
                </div>
                <div className="flex-grow min-w-0">
                  <h4 className="font-medium text-xs truncate text-black dark:text-white">{product.name}</h4>
                  <div className="flex items-center gap-2">
                    <p className="text-xs text-blue-600 dark:text-blue-400 font-semibold">{product.price}</p>
                    {product.description && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                        {product.description}
                      </p>
                    )}
                  </div>
                </div>
                {isSelected && <Check className="w-4 h-4 text-blue-500 flex-shrink-0" />}
              </button>
            );
          })
        ) : (
          <div className="text-center py-4 text-zinc-400 text-xs">
            {searchTerm.trim() ? 'Nenhum produto encontrado.' : 'Digite para buscar produtos.'}
          </div>
        )}
      </div>
    </div>
  );
};

export default ProductSelector;