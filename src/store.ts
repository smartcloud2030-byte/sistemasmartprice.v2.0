import { create } from 'zustand';
import { indiceModeloDaTela } from './lib/modeloDaTela';
import { persist } from 'zustand/middleware';
import { armazenamentoPersist } from './lib/armazenamentoLocal';
import { toast } from 'sonner';
import { isStoreOnline } from './lib/utils';
import { patchTogglePago, type Despesa } from './lib/despesas';
import type { LancamentoSaldo } from './lib/lancamentosSaldo';
import { sairDaSessao } from './lib/sessaoCliente';
import type { RamoProduto } from './lib/ramo';

export type { Despesa };

// ─── API helper ────────────────────────────────────────────────────────────────
const API_BASE = '/api';

async function apiGet(path: string) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

async function apiPost(path: string, body: unknown) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`POST ${path} failed: ${res.status}`);
  return res.json();
}
// ───────────────────────────────────────────────────────────────────────────────

export interface TextSettings {
  text: string;
  fontSize: number;
  color: string;
  isBold: boolean;
  isItalic?: boolean;
  fontFamily?: string;
  x: number;
  y: number;
  width: number;
  align: 'left' | 'center' | 'right';
  visible: boolean;
}

export interface CustomTextSettings extends TextSettings {
  id: string;
}

export interface ImageSettings {
  url: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
}

export interface Product {
  id?: string | number;
  name: string;
  description: string;
  subtitle?: string;
  price: string;
  image: string | null;
  thumb_image?: string | null;
  category: string;
  barcode?: string | null;
  barcode2?: string | null;
  // 'farmacia' | 'varejo' | 'ambos' — a loja só vê o ramo dela + ambos
  ramo?: RamoProduto;
}

export interface Layout {
  id?: string;
  name: string;
  hidden?: boolean;
  bandeira?: string;
  localidade?: string;
  sortOrder?: number;
  // Estilo de teste (testLayouts) do qual este modelo "espelhou" a formatação —
  // permite reaplicar automaticamente quando aquele estilo é editado.
  styleSourceTestId?: string;
  // Imagem-guia semi-transparente usada só dentro de "Criar Estilo" para
  // alinhar as caixas; nunca é renderizada na tela A4 real nem impressa.
  moldUrl?: string | null;
  customTexts?: CustomTextSettings[];
  background: {
    url: string | null;
    mode: 'cover' | 'contain';
    locked: boolean;
  };
  productImage1: ImageSettings;
  productImage2: ImageSettings;
  productImage3: ImageSettings;
  textElements1: {
    name: TextSettings;
    description: TextSettings;
    subtitle: TextSettings;
    price: TextSettings;
  };
  textElements2: {
    name: TextSettings;
    description: TextSettings;
    subtitle: TextSettings;
    price: TextSettings;
  };
  textElements3: {
    name: TextSettings;
    description: TextSettings;
    subtitle: TextSettings;
    price: TextSettings;
  };
  hasThirdProduct?: boolean;
  orientation?: 'portrait' | 'landscape';
  isSingleProduct?: boolean;
  showSingleProductControl?: boolean;
  showOptionalTextControl?: boolean;
  // Estilo do preço na plaquinha: 'padrao' (R$: 4,49 cada) ou 'encarte' (inteiro grande, centavos pequenos no alto).
  priceStyle?: 'padrao' | 'encarte';
  /** unidade pequena embaixo dos centavos no preço estilo encarte (ex.: 'un') */
  priceUnit?: string;
  // Trava: ninguém arrasta nome/subtítulo/descrição/preço e a fonte se ajusta pra não cortar nem sobrepor.
  textLock?: boolean;
  // Modelo de 1 produto só (varejo): a busca não mostra "Superior/Central/Inferior".
  umProduto?: boolean;
  // Desenha o código de barras do produto escolhido no canto da plaquinha.
  showBarcode?: boolean;
  barcodePos?: { x: number; y: number; width: number; height: number };
  // Textos que a loja edita na aba Selecionar (varejo), ex.: quantidade e 2º preço.
  // Ficam só na plaquinha da sessão (não alteram o modelo pra outras lojas).
  textosExtras?: TextoExtra[];
  optionalText1?: OptionalTextSettings;
  optionalText2?: OptionalTextSettings;
  optionalText3?: OptionalTextSettings;
}

export interface TextoExtra {
  id: string;
  rotulo: string;
  texto: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  color: string;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right';
  /** desenha como preço de encarte (R$ pequeno, centavos no alto) */
  preco?: boolean;
  /** unidade pequena embaixo dos centavos (ex.: 'un') */
  unidade?: string;
}

export interface OptionalTextSettings {
  text: string;
  active: boolean;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  fontFamily?: string;
  isItalic?: boolean;
  isBold?: boolean;
}

export interface UserGroup {
  id: string;
  name: string;
}

// Localização cadastrada em Gerenciar Usuários → Localização, vinculada a um grupo e/ou bandeira.
// Alimenta a lista de "Localidade" dos modelos.
export interface Localizacao {
  id: string;
  name: string;
  groupId?: string;
  bandeira?: string;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  targetType: 'all' | 'group' | 'cnpj';
  targetValue?: string;
  createdAt: string;
}

export type View = 'editor' | 'queue' | 'folders' | 'encarte' | 'encarte-digital' | 'dashboard' | 'smarthelp' | 'monitoring' | 'lista-pv';

// Snapshot do estado "vivo" do editor (modelo ativo + conteudo/estilo atuais
// dos slots) guardado em cada item da fila de impressao, pra permitir reabrir
// aquela plaquinha especifica no editor depois (botao "Editar" na fila).
export interface QueuedPlaquinhaState {
  activeLayoutIndex: number;
  /** id do modelo — a posição (`activeLayoutIndex`) muda quando a lista de
   * modelos é reordenada/ganha modelo novo; o id não. */
  activeLayoutId?: string | null;
  orientation: 'portrait' | 'landscape';
  background: { url: string | null; mode: 'cover' | 'contain'; locked: boolean };
  productImage1: ImageSettings;
  productImage2: ImageSettings;
  productImage3: ImageSettings;
  textElements1: { name: TextSettings; description: TextSettings; subtitle: TextSettings; price: TextSettings };
  textElements2: { name: TextSettings; description: TextSettings; subtitle: TextSettings; price: TextSettings };
  textElements3: { name: TextSettings; description: TextSettings; subtitle: TextSettings; price: TextSettings };
  optionalText1: OptionalTextSettings;
  optionalText2: OptionalTextSettings;
  optionalText3: OptionalTextSettings;
  customTexts: CustomTextSettings[];
  isSingleProduct: boolean;
  showSingleProductControl: boolean;
  showOptionalTextControl: boolean;
}

// Plaquinha salva numa pasta (biblioteca de promocoes reutilizaveis,
// sincronizada por loja no servidor — ver secao "Pastas de Plaquinhas").
// `folder` e so um campo de texto: nao existe entidade/tabela de pasta
// separada, "criar pasta" e so digitar um nome novo ao salvar.
export interface SavedPlaquinha {
  id: string;
  folder: string;
  name: string;
  imageData: string;
  isLandscape: boolean;
  editorState: QueuedPlaquinhaState;
  createdAt: string;
  updatedAt: string;
}

interface AppState {
  theme: 'light' | 'dark';
  /** mostra o código de barras nos modelos que têm (varejo). Desligado por padrão; fica salvo no navegador. */
  mostrarCodigoBarras: boolean;
  setMostrarCodigoBarras: (v: boolean) => void;
  toggleTheme: () => void;

  background: {
    url: string | null;
    mode: 'cover' | 'contain';
    locked: boolean;
  };

  productImage1: ImageSettings;
  productImage2: ImageSettings;
  productImage3: ImageSettings;

  textElements1: {
    name: TextSettings;
    description: TextSettings;
    subtitle: TextSettings;
    price: TextSettings;
  };
  textElements2: {
    name: TextSettings;
    description: TextSettings;
    subtitle: TextSettings;
    price: TextSettings;
  };
  textElements3: {
    name: TextSettings;
    description: TextSettings;
    subtitle: TextSettings;
    price: TextSettings;
  };

  optionalText1: OptionalTextSettings;
  optionalText2: OptionalTextSettings;
  optionalText3: OptionalTextSettings;
  // Textos extras de conteúdo fixo definidos em "Criar Estilo" — só leitura
  // na tela A4 (sem drag/edição em tempo de impressão).
  customTexts: CustomTextSettings[];

  activeLayoutIndex: number;
  /** id do modelo que a tela A4 está mostrando agora (ver `setActiveLayout`). */
  activeLayoutId: string | null;
  layouts: Layout[];
  orientation: 'portrait' | 'landscape';
  favoriteLayouts: number[];
  toggleFavoriteLayout: (index: number) => void;
  setActiveLayout: (index: number) => void;
  setLayoutOrientation: (index: number, orientation: 'portrait' | 'landscape') => void;
  setLayoutName: (index: number, name: string) => void;
  setLayoutBandeira: (index: number, bandeira: string) => void;
  setLayoutLocalidade: (index: number, localidade: string) => void;
  reorderLayouts: (fromIndex: number, toIndex: number) => void;
  setLayoutHasThirdProduct: (index: number, hasThirdProduct: boolean) => void;
  addLayout: (name: string, bandeira?: string, localidade?: string) => number;
  setLayoutHidden: (index: number, hidden: boolean) => void;
  deleteLayout: (index: number) => void;
  setLayoutBackground: (index: number, url: string | null) => void;
  applyLayoutFormatting: (targetIndex: number, sourceIndex: number) => void;
  // Espelha a formatação de um Estilo de Teste (testLayouts) para um modelo
  // oficial, gravando a referência (styleSourceTestId) para sincronização futura.
  applyTestStyleToLayout: (targetIndex: number, testLayoutId: string) => void;

  // Estilos criados na tela experimental "Criar Estilo (Teste)" — ficam
  // isolados dos modelos oficiais em `layouts` até o admin promover ou excluir.
  testLayouts: Layout[];
  addTestLayout: (layout: Layout) => void;
  // Atualiza um Estilo de Teste existente (por id) e reaplica a formatação em
  // qualquer modelo oficial que tenha espelhado esse estilo (styleSourceTestId).
  updateTestLayout: (id: string, layout: Layout) => void;
  // Estilos de teste salvos antes do campo `id` existir podem não ter um —
  // garante um id estável (gerando e persistindo se faltar) e o retorna.
  ensureTestLayoutId: (index: number) => string;
  deleteTestLayout: (index: number) => void;
  promoteTestLayout: (index: number) => number;

  setElement: (slot: 1 | 2 | 3, key: keyof AppState['textElements1'], settings: Partial<TextSettings>) => void;
  setProductImage: (slot: 1 | 2 | 3, settings: Partial<ImageSettings>) => void;
  setBackground: (settings: Partial<AppState['background']>) => void;

  products: Product[];
  isProductModalOpen: boolean;
  setProductModalOpen: (open: boolean) => void;
  isUserModalOpen: boolean;
  setUserModalOpen: (open: boolean) => void;
  isChangeCredsModalOpen: boolean;
  setChangeCredsModalOpen: (open: boolean) => void;
  userManagementTab: 'stores' | 'flags' | 'groups' | 'locations' | 'access';
  setUserManagementTab: (tab: 'stores' | 'flags' | 'groups' | 'locations' | 'access') => void;
  userManagementSuspendedFilter: boolean;
  setUserManagementSuspendedFilter: (v: boolean) => void;
  isLayoutNamesModalOpen: boolean;
  setLayoutNamesModalOpen: (open: boolean) => void;
  isLayoutManagerModalOpen: boolean;
  setLayoutManagerModalOpen: (open: boolean) => void;
  fetchProducts: () => Promise<void>;
  selectProduct: (slot: 1 | 2 | 3, product: Product) => void;
  /** código de barras do produto escolhido no slot 1 (vai no canto dos modelos com showBarcode) */
  codigoBarras1: string;
  /** troca o texto de um textoExtra do modelo ativo */
  setTextoExtra: (id: string, texto: string) => void;

  saveLayout: () => Promise<void>;
  saveLayoutDebounced: () => void;
  loadLayout: () => Promise<void>;
  saveAll: () => Promise<void>;

  zoom: number;
  setZoom: (zoom: number) => void;

  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  setOptionalText: (slot: 1 | 2 | 3, updates: Partial<AppState['optionalText1']>) => void;
  isPrinting: boolean;
  setPrinting: (isPrinting: boolean) => void;
  isSingleProduct: boolean;
  setSingleProduct: (isSingleProduct: boolean) => void;
  showSingleProductControl: boolean;
  setShowSingleProductControl: (show: boolean) => void;
  showOptionalTextControl: boolean;
  setShowOptionalTextControl: (show: boolean) => void;
  toggleHasThirdProduct: () => void;

  printQueue: { imageData: string; isLandscape: boolean; selected: boolean; editorState?: QueuedPlaquinhaState }[];
  addToQueue: (imageData: string, isLandscape: boolean, editorState?: QueuedPlaquinhaState) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  toggleQueueSelection: (index: number) => void;
  setAllQueueSelected: (selected: boolean) => void;
  // Restaura no editor o modelo/conteudo salvos no momento em que aquele item
  // foi adicionado a fila (nao remove o item da fila). Sem efeito em itens
  // antigos sem editorState (adicionados antes dessa funcionalidade existir).
  editQueueItem: (index: number) => void;
  // Indice do item da fila em edicao (via editQueueItem) — usado so pra saber
  // quando mostrar o botao de destaque "Salvar na Fila" no editor. Null fora
  // desse fluxo (edicao normal, adicionar novo item etc).
  editingQueueIndex: number | null;
  // Sobrescreve o item da fila que estava em edicao com o estado atual do
  // editor (nao cria item novo) e sai do modo de edicao da fila.
  updateQueueItem: (index: number, imageData: string, isLandscape: boolean, editorState: QueuedPlaquinhaState) => void;

  // Pastas de Plaquinhas — biblioteca por loja, sincronizada no servidor via
  // /api/settings/saved_plaquinhas (mesmo padrao de activity_status: um blob
  // so, indexado por cnpj dentro do JSON). Ver docs/superpowers/specs/2026-08-02-pastas-de-plaquinhas-design.md.
  savedPlaquinhas: SavedPlaquinha[];
  loadSavedPlaquinhas: () => Promise<void>;
  savePlaquinhaToFolder: (folder: string, name: string, imageData: string, isLandscape: boolean, editorState: QueuedPlaquinhaState) => Promise<void>;
  editSavedPlaquinha: (id: string) => void;
  updateSavedPlaquinha: (imageData: string, isLandscape: boolean, editorState: QueuedPlaquinhaState) => Promise<void>;
  deleteSavedPlaquinha: (id: string) => Promise<void>;
  renameFolder: (oldName: string, newName: string) => Promise<void>;
  deleteFolder: (folder: string) => Promise<void>;
  editingSavedPlaquinhaId: string | null;
  currentView: View;
  setView: (view: View) => void;
  realtimeInitialized: boolean;
  settingsRealtimeInitialized: boolean;
  lastUpdateTimestamp: string | null;

  flags: string[];
  addFlag: (flag: string) => void;
  removeFlag: (flag: string) => void;
  updateFlag: (oldFlag: string, newFlag: string) => void;

  // Limite de CNPJs simultaneamente online no sistema (null = sem limite)
  maxConcurrentStores: number | null;
  setMaxConcurrentStores: (limit: number | null) => void;
  // Limite de acessos simultâneos por CNPJ individual (chave = cnpj só com
  // dígitos, ausente = sem limite). Como só existe um "online/offline" por
  // CNPJ (não um contador de sessões), na prática só 0 (bloqueia) e 1 (só
  // uma sessão por vez) têm efeito real.
  cnpjUserLimits: Record<string, number>;
  setCnpjUserLimit: (cnpj: string, limit: number | null) => void;

  userGroups: UserGroup[];
  addUserGroup: (name: string) => void;
  removeUserGroup: (id: string) => void;
  updateUserGroup: (id: string, name: string) => void;
  setUserGroup: (cnpj: string, groupId: string | undefined) => void;

  localizacoes: Localizacao[];
  addLocalizacao: (loc: Omit<Localizacao, 'id'>) => void;
  removeLocalizacao: (id: string) => void;

  allowedStores: {
    cnpj: string;
    bandeira: string;
    allowedLayouts?: number[];
    hasProductManagementAccess?: boolean;
    // Ramo da loja: só vê produto desse ramo + 'ambos' (sem valor = farmácia)
    ramo?: 'farmacia' | 'varejo';
    // Encarte Online liberado pra loja (admin sempre tem)
    hasEncarteAccess?: boolean;
    // Lista PV: 'todos' os usuários do CNPJ ou só os de listaPVUsuarios
    listaPVAcesso?: 'nenhum' | 'todos' | 'usuarios';
    listaPVUsuarios?: string[];
    groupId?: string;
    isSuspended?: boolean;
    isOnline?: boolean;
    lastAccess?: string;
    lastUsername?: string;
    // Assinatura Asaas (cobrança recorrente) vinculada a este CNPJ
    asaasCustomerId?: string;
    asaasSubscriptionId?: string;
    subscriptionValue?: number;
    subscriptionDueDay?: number;
    // Pendência de pagamento: gate manual do admin — liberado automaticamente
    // pelo webhook do Asaas quando o pagamento é confirmado
    isPaymentBlocked?: boolean;
    paymentBlockedAt?: string;
    monitoringToken?: string;
  }[];
  addAllowedStore: (store: {
    cnpj: string;
    bandeira: string;
    allowedLayouts?: number[];
    hasProductManagementAccess?: boolean;
    // Ramo da loja: só vê produto desse ramo + 'ambos' (sem valor = farmácia)
    ramo?: 'farmacia' | 'varejo';
    // Encarte Online liberado pra loja (admin sempre tem)
    hasEncarteAccess?: boolean;
    // Lista PV: 'todos' os usuários do CNPJ ou só os de listaPVUsuarios
    listaPVAcesso?: 'nenhum' | 'todos' | 'usuarios';
    listaPVUsuarios?: string[];
    groupId?: string;
    isSuspended?: boolean;
    isOnline?: boolean;
    lastAccess?: string;
    lastUsername?: string;
    asaasCustomerId?: string;
    asaasSubscriptionId?: string;
    subscriptionValue?: number;
    subscriptionDueDay?: number;
    isPaymentBlocked?: boolean;
    paymentBlockedAt?: string;
    monitoringToken?: string;
  }) => void;
  removeAllowedStore: (cnpj: string) => void;
  toggleSuspension: (cnpj: string) => void;
  togglePaymentBlock: (cnpj: string) => void;
  generateMonitoringToken: (cnpj: string) => void;
  monitoringThresholds: { diskPercent: number; memPercent: number; offlineMinutes: number };
  loadMonitoringThresholds: () => Promise<void>;
  saveMonitoringThresholds: (thresholds: { diskPercent: number; memPercent: number; offlineMinutes: number }) => Promise<void>;
  toggleProductManagementAccess: (cnpj: string) => void;
  setStoreRamo: (cnpj: string, ramo: 'farmacia' | 'varejo') => void;
  toggleEncarteAccess: (cnpj: string) => void;
  setListaPVAcesso: (cnpj: string, acesso: 'nenhum' | 'todos' | 'usuarios', usuarios: string[]) => void;
  updateOnlineStatus: () => Promise<void>;
  clearAccessHistory: () => Promise<void>;
  saveUsersAndFlags: () => Promise<void>;
  saveUsersAndFlagsDebounced: () => void;
  loadUsersAndFlags: () => Promise<void>;
  isAuthenticated: boolean;
  lastLoginTimestamp: number | null;
  userRole: 'user' | 'admin' | null;
  currentUser: { username: string; cnpj: string; bandeira: string } | null;
  // Identidade do ultimo login de loja (cnpj+usuario) — sobrevive ao logout para
  // decidir, no proximo login, se o rascunho local (fila/produto/preco) e da
  // mesma loja (mantem) ou de outra (reseta, para nao vazar dado entre lojas
  // que usam o mesmo navegador/dispositivo).
  lastUserIdentity: { cnpj: string; username: string } | null;
  // Rascunhos (fila/produto/preco) por loja, indexados por "cnpj::usuario".
  userDrafts: Record<string, { printQueue: AppState['printQueue']; background: AppState['background']; productImage1: AppState['productImage1']; productImage2: AppState['productImage2']; productImage3: AppState['productImage3']; textElements1: AppState['textElements1']; textElements2: AppState['textElements2']; textElements3: AppState['textElements3']; optionalText1: AppState['optionalText1']; optionalText2: AppState['optionalText2']; optionalText3: AppState['optionalText3']; customTexts: AppState['customTexts']; isSingleProduct: AppState['isSingleProduct']; activeLayoutId?: string | null; activeLayoutIndex?: number; }>;
  isSupportChatOpen: boolean;
  isChatEnabled: boolean;
  setSupportChatOpen: (open: boolean) => void;
  setIsChatEnabled: (isEnabled: boolean) => void;
  isChatConnected: boolean;
  setIsChatConnected: (connected: boolean) => void;
  unreadSupportCount: number;
  setUnreadSupportCount: (count: number | ((prev: number) => number)) => void;
  selectedUserCnpj: string | null;
  setSelectedUserCnpj: (cnpj: string | null) => void;
  unreadPerUser: Record<string, number>;
  setUnreadPerUser: (cnpj: string, count: number | ((prev: number) => number)) => void;
  messages: any[];
  setMessages: (messages: any[] | ((prev: any[]) => any[])) => void;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  conversations: any[];
  setConversations: (conversations: any[] | ((prev: any[]) => any[])) => void;
  isChatLoading: boolean;
  setIsChatLoading: (loading: boolean) => void;

  announcements: Announcement[];
  setAnnouncements: (announcements: Announcement[]) => void;
  addAnnouncement: (announcement: Announcement) => void;
  deleteAnnouncement: (id: string) => void;
  despesas: Despesa[];
  addDespesa: (despesa: Despesa) => void;
  updateDespesa: (id: string, patch: Partial<Despesa>) => void;
  removeDespesa: (id: string) => void;
  /** Alterna o "Efetivado" de uma despesa no mês — calculado em cima da versão
   * mais recente do servidor (ver `mudarFinanceiro`), não da cópia local. */
  togglePagoDespesa: (id: string, ano: number, mes: number) => void;
  /** Relê despesas/saldo/extrato do servidor (chave própria `financeiro`). */
  recarregarFinanceiro: () => Promise<void>;
  /** Saldo em conta — digitado manualmente, não calculado (é o valor real do banco). */
  saldoEmConta: number;
  setSaldoEmConta: (valor: number) => void;
  lancamentosSaldo: LancamentoSaldo[];
  /** Aplica o delta no saldo em conta E registra o lançamento no extrato — usar
   * em vez de setSaldoEmConta sempre que o saldo mudar por depósito, pagamento
   * de despesa, estorno ou ajuste manual (mantém extrato e saldo em sincronia). */
  registrarLancamentoSaldo: (lancamento: Omit<LancamentoSaldo, 'id' | 'data'>) => void;
  isAnnouncementModalOpen: boolean;
  setAnnouncementModalOpen: (open: boolean) => void;
  isProductReportModalOpen: boolean;
  setProductReportModalOpen: (open: boolean) => void;
  seenAnnouncements: string[];
  setSeenAnnouncements: (ids: string[]) => void;

  login: (role: 'user' | 'admin', user: { username: string; cnpj: string; bandeira: string }) => void;
  verifyAdminLogin: (username: string, password: string) => Promise<boolean>;
  changeAdminCredentials: (currentUsername: string, currentPassword: string, newUsername: string, newPassword: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  notifyClosingOffline: () => void;
  setSlotVisibility: (slot: 1 | 2 | 3, visible: boolean) => void;
  bulkUpdateStoreLayouts: (groupId: string, bandeira: string, allowedLayouts: number[]) => void;
}

let saveTimeout: NodeJS.Timeout | null = null;

// ── Financeiro (despesas, saldo, extrato) ────────────────────────────────
// Ficava dentro do blob `users_and_flags`, que é regravado INTEIRO em ~25
// ações de admin (lojas, avisos, flags...) com a cópia que cada navegador
// carregou ao abrir. Com dois admins, o navegador do outro — aberto desde
// antes — regravava as despesas antigas por cima: a despesa efetivada
// voltava a "não paga" e o aviso de vencida reaparecia. Agora mora numa
// chave só dela e toda mudança é lida-alterada-gravada em cima da versão
// mais recente do servidor, aplicando só aquela mudança.
type Financeiro = { despesas: Despesa[]; saldoEmConta: number; lancamentosSaldo: LancamentoSaldo[] };

async function lerFinanceiroServidor(): Promise<Financeiro> {
  const res = await apiGet('/settings/financeiro');
  const v = res?.value;
  if (v && Array.isArray(v.despesas)) {
    return { despesas: v.despesas, saldoEmConta: v.saldoEmConta || 0, lancamentosSaldo: v.lancamentosSaldo || [] };
  }
  // Migração: a chave nova ainda não existe — parte do que está no blob antigo.
  const antigo = (await apiGet('/settings/users_and_flags'))?.value || {};
  return { despesas: antigo.despesas || [], saldoEmConta: antigo.saldoEmConta || 0, lancamentosSaldo: antigo.lancamentosSaldo || [] };
}

let filaFinanceiro: Promise<unknown> = Promise.resolve();

/** Aplica `mut` na hora na tela e, na fila, sobre a versão atual do servidor
 * (grava e sincroniza a tela com o resultado). `mut` tem que ser pura. */
function mudarFinanceiro(mut: (f: Financeiro) => Financeiro) {
  const st = useStore.getState();
  useStore.setState(mut({ despesas: st.despesas, saldoEmConta: st.saldoEmConta, lancamentosSaldo: st.lancamentosSaldo }));
  filaFinanceiro = filaFinanceiro
    .then(async () => {
      const novo = mut(await lerFinanceiroServidor());
      await apiPost('/settings/financeiro', { value: novo });
      useStore.setState(novo);
    })
    .catch((err) => {
      console.error('Erro ao salvar financeiro:', err);
      toast.error('Não foi possível salvar no servidor. Confira a conexão e tente de novo.');
    });
}
let usersAndFlagsSaveTimeout: NodeJS.Timeout | null = null;

const DEFAULT_TEXT = {
  fontSize: 40,
  color: '#000000',
  fontFamily: 'Inter',
  isBold: true,
  isItalic: false,
  x: 50,
  y: 50,
  width: 700,
  align: 'center' as const,
  visible: true,
};

export const THREE_PRODUCT_LAYOUTS = [
  'MARONBA',
  'QUARTA FRALDA PL',
  'SABADÃO PL',
  'QUI KIDS PL',
  'DERMO PL',
  'OFERTA 3',
  'COMBO 3',
  'MODELO 14',
  'MODELO 15',
  'MODELO 16',
  'MODELO 17',
  'MODELO 18',
  'MODELO 19',
  'MODELO 20',
  'MODELO 40',
  'PÁSCOA PL GF',
  'PADRÃO ULTRA'
];

export const isThreeProduct = (name: string, index?: number) => {
  const upperName = name.toUpperCase();
  const isModelInRange = index !== undefined && index >= 51 && index <= 149;
  const modelNumberMatch = upperName.match(/^MODELO (\d+)$/);
  const isModelNameInRange = modelNumberMatch ? (parseInt(modelNumberMatch[1]) >= 52 && parseInt(modelNumberMatch[1]) <= 150) : false;
  return THREE_PRODUCT_LAYOUTS.includes(upperName) ||
         upperName.includes(' 3') ||
         (index !== undefined && THREE_PRODUCT_LAYOUTS.includes(`MODELO ${index + 1}`)) ||
         isModelInRange ||
         isModelNameInRange;
};

export const createDefaultLayout = (name: string, index?: number): Layout => {
  const showThird = isThreeProduct(name, index);
  return {
    id: crypto.randomUUID(),
    name,
    sortOrder: index ?? 0,
    moldUrl: null,
    customTexts: [],
    hasThirdProduct: showThird,
    orientation: 'portrait',
    showSingleProductControl: false,
    showOptionalTextControl: false,
    background: { url: null, mode: 'cover', locked: false },
    productImage1: { url: null, x: 50, y: showThird ? 120 : 150, width: showThird ? 200 : 250, height: showThird ? 200 : 250, rotation: 0, opacity: 1, visible: true, locked: false },
    productImage2: { url: null, x: 50, y: showThird ? 780 : 650, width: showThird ? 200 : 250, height: showThird ? 200 : 250, rotation: 0, opacity: 1, visible: true, locked: false },
    productImage3: { url: null, x: 50, y: 450, width: 200, height: 200, rotation: 0, opacity: 1, visible: false, locked: false },
    textElements1: {
      name: { ...DEFAULT_TEXT, text: 'PRODUTO SUPERIOR', y: showThird ? 50 : 100, fontSize: showThird ? 40 : 50 },
      description: { ...DEFAULT_TEXT, text: 'Descrição do produto.', y: showThird ? 100 : 180, fontSize: 20, isBold: false },
      subtitle: { ...DEFAULT_TEXT, text: 'OFERTA', y: showThird ? 80 : 140, fontSize: 15 },
      price: { ...DEFAULT_TEXT, text: 'R$ 0,00', y: showThird ? 300 : 400, fontSize: showThird ? 80 : 100, color: '#e11d48' },
    },
    textElements2: {
      name: { ...DEFAULT_TEXT, text: 'PRODUTO INFERIOR', y: showThird ? 710 : 600, fontSize: showThird ? 40 : 50 },
      description: { ...DEFAULT_TEXT, text: 'Descrição do produto.', y: showThird ? 760 : 680, fontSize: 20, isBold: false },
      subtitle: { ...DEFAULT_TEXT, text: 'OFERTA', y: showThird ? 740 : 640, fontSize: 15 },
      price: { ...DEFAULT_TEXT, text: 'R$ 0,00', y: showThird ? 960 : 900, fontSize: showThird ? 80 : 100, color: '#e11d48' },
    },
    textElements3: {
      name: { ...DEFAULT_TEXT, text: 'PRODUTO CENTRAL', y: 380, fontSize: 40, visible: false },
      description: { ...DEFAULT_TEXT, text: 'Descrição do produto.', y: 430, fontSize: 20, isBold: false, visible: false },
      subtitle: { ...DEFAULT_TEXT, text: 'OFERTA', y: 410, fontSize: 15, visible: false },
      price: { ...DEFAULT_TEXT, text: 'R$ 0,00', y: 630, fontSize: 80, color: '#e11d48', visible: false },
    },
    optionalText1: { text: '', active: false, x: 50, y: 50, fontSize: 30, color: '#000000', isBold: true, isItalic: false, fontFamily: 'Inter' },
    optionalText2: { text: '', active: false, x: 50, y: 350, fontSize: 30, color: '#000000', isBold: true, isItalic: false, fontFamily: 'Inter' },
    optionalText3: { text: '', active: false, x: 50, y: 650, fontSize: 30, color: '#000000', isBold: true, isItalic: false, fontFamily: 'Inter' },
  };
};

// Rascunho local (fila + canvas em edicao) de uma loja especifica, guardado por
// identidade (cnpj+usuario) para sobreviver a troca de conta no mesmo navegador
// sem vazar dado de uma loja para outra nem perder o que a loja tinha feito.
type UserDraft = AppState['userDrafts'][string];

const userDraftKey = (cnpj: string, username: string) => `${cnpj}::${username.trim()}`;

const extractUserDraft = (state: AppState): UserDraft => ({
  printQueue: state.printQueue,
  background: state.background,
  productImage1: state.productImage1,
  productImage2: state.productImage2,
  productImage3: state.productImage3,
  textElements1: state.textElements1,
  textElements2: state.textElements2,
  textElements3: state.textElements3,
  optionalText1: state.optionalText1,
  optionalText2: state.optionalText2,
  optionalText3: state.optionalText3,
  customTexts: state.customTexts,
  isSingleProduct: state.isSingleProduct,
  // qual modelo é esse desenho — sem isso, restaurar o rascunho deixava a
  // tela com o fundo de um modelo e o id de outro
  activeLayoutId: state.activeLayoutId,
  activeLayoutIndex: state.activeLayoutIndex,
});

// Reabre uma plaquinha da fila/pasta: acha o modelo pelo id (a posição salva
// pode ter mudado desde então); itens antigos, sem id, ficam com a posição.
const editorStateParaAbrir = (state: AppState, es: QueuedPlaquinhaState): Partial<AppState> => {
  // Confere pelo fundo também: item antigo pode ter id/posição de outro modelo.
  const daTela = indiceModeloDaTela(state.layouts, es.activeLayoutId, es.activeLayoutIndex, es.background?.url);
  const idx = daTela >= 0 ? daTela : es.activeLayoutId ? state.layouts.findIndex((l) => l.id === es.activeLayoutId) : -1;
  const activeLayoutIndex = idx >= 0 ? idx : es.activeLayoutIndex;
  return { ...es, activeLayoutIndex, activeLayoutId: state.layouts[activeLayoutIndex]?.id ?? null };
};

// Loja: se o id do modelo ativo não bate com o fundo que está na tela, acerta
// o id/posição pelo fundo (ver lib/modeloDaTela). Admin troca fundo na tela
// antes de salvar, então pra ele o id continua mandando.
const ressincronizarModeloDaTela = (get: () => AppState, set: (p: Partial<AppState>) => void) => {
  const st = get();
  if (st.userRole === 'admin') return;
  const i = indiceModeloDaTela(st.layouts, st.activeLayoutId, st.activeLayoutIndex, st.background?.url);
  const id = i >= 0 ? st.layouts[i]?.id ?? null : null;
  if (i >= 0 && (i !== st.activeLayoutIndex || id !== st.activeLayoutId)) set({ activeLayoutIndex: i, activeLayoutId: id });
};

// Monta o estado de trabalho (o que a tela A4 realmente renderiza) a partir de
// um modelo salvo em `layouts`. Usado ao trocar de modelo ativo e ao excluir o
// modelo que estava ativo no momento, para a tela não continuar mostrando a
// imagem/textos do modelo anterior.
export const buildWorkingStateFromLayout = (nextLayout: Layout | undefined, index: number) => {
  const defaultNext = createDefaultLayout(nextLayout?.name || `Modelo ${index + 1}`, index);
  return {
    // Todo lugar que monta a tela a partir de um modelo grava junto QUAL
    // modelo é — é por esse id (e não pela posição) que `setActiveLayout`
    // sabe onde devolver as edições.
    activeLayoutId: nextLayout?.id ?? null,
    orientation: nextLayout?.orientation || 'portrait',
    isSingleProduct: nextLayout?.isSingleProduct !== undefined ? nextLayout.isSingleProduct : false,
    showSingleProductControl: nextLayout?.showSingleProductControl !== undefined ? nextLayout.showSingleProductControl : false,
    showOptionalTextControl: nextLayout?.showOptionalTextControl !== undefined ? nextLayout.showOptionalTextControl : true,
    background: nextLayout?.background ? { ...defaultNext.background, ...nextLayout.background } : defaultNext.background,
    productImage1: nextLayout?.productImage1 ? { ...defaultNext.productImage1, ...nextLayout.productImage1 } : defaultNext.productImage1,
    productImage2: nextLayout?.productImage2 ? { ...defaultNext.productImage2, ...nextLayout.productImage2 } : defaultNext.productImage2,
    productImage3: nextLayout?.productImage3 ? { ...defaultNext.productImage3, ...nextLayout.productImage3 } : defaultNext.productImage3,
    textElements1: nextLayout?.textElements1 ? { ...defaultNext.textElements1, ...nextLayout.textElements1 } : defaultNext.textElements1,
    textElements2: nextLayout?.textElements2 ? { ...defaultNext.textElements2, ...nextLayout.textElements2 } : defaultNext.textElements2,
    textElements3: nextLayout?.textElements3 ? {
      name: { ...defaultNext.textElements3.name, ...nextLayout.textElements3.name },
      description: { ...defaultNext.textElements3.description, ...nextLayout.textElements3.description },
      subtitle: { ...defaultNext.textElements3.subtitle, ...nextLayout.textElements3.subtitle },
      price: { ...defaultNext.textElements3.price, ...nextLayout.textElements3.price },
    } : defaultNext.textElements3,
    optionalText1: nextLayout?.optionalText1 ? { ...defaultNext.optionalText1, ...nextLayout.optionalText1 } : defaultNext.optionalText1,
    optionalText2: nextLayout?.optionalText2 ? { ...defaultNext.optionalText2, ...nextLayout.optionalText2 } : defaultNext.optionalText2,
    optionalText3: nextLayout?.optionalText3 ? { ...defaultNext.optionalText3, ...nextLayout.optionalText3 } : defaultNext.optionalText3,
    customTexts: nextLayout?.customTexts ?? defaultNext.customTexts,
  };
};

const buildDefaultLayouts = () => {
  const named = [
    'QUARTA FRALDA PL', 'SABADÃO PL', 'QUI KIDS PL', 'DERMO PL', 'MARONBA',
  ];
  const result = named.map((n, i) => createDefaultLayout(n, i));
  for (let i = 5; i < 150; i++) {
    result.push(createDefaultLayout(`Modelo ${i + 1}`, i));
  }
  return result;
};

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      mostrarCodigoBarras: false,
      setMostrarCodigoBarras: (v) => set({ mostrarCodigoBarras: v }),
      toggleTheme: () => set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' })),

      activeLayoutIndex: 0,
      activeLayoutId: null,
      orientation: 'portrait',
      favoriteLayouts: [],
      toggleFavoriteLayout: (index) => set((state) => ({
        favoriteLayouts: state.favoriteLayouts.includes(index)
          ? state.favoriteLayouts.filter((i) => i !== index)
          : [...state.favoriteLayouts, index]
      })),
      optionalText1: { text: '', active: false, x: 50, y: 50, fontSize: 30, color: '#000000', isBold: true, isItalic: false, fontFamily: 'Inter' },
      optionalText2: { text: '', active: false, x: 50, y: 350, fontSize: 30, color: '#000000', isBold: true, isItalic: false, fontFamily: 'Inter' },
      optionalText3: { text: '', active: false, x: 50, y: 650, fontSize: 30, color: '#000000', isBold: true, isItalic: false, fontFamily: 'Inter' },
      customTexts: [],
      layouts: buildDefaultLayouts(),

      background: { url: null, mode: 'cover', locked: false },
      productImage1: { url: null, x: 50, y: 150, width: 250, height: 250, rotation: 0, opacity: 1, visible: true, locked: false },
      productImage2: { url: null, x: 50, y: 650, width: 250, height: 250, rotation: 0, opacity: 1, visible: true, locked: false },
      productImage3: { url: null, x: 50, y: 400, width: 250, height: 250, rotation: 0, opacity: 1, visible: false, locked: false },

      textElements1: {
        name: { ...DEFAULT_TEXT, text: 'PRODUTO 1', y: 100, fontSize: 50 },
        description: { ...DEFAULT_TEXT, text: 'Descrição do produto 1.', y: 180, fontSize: 25, isBold: false },
        subtitle: { ...DEFAULT_TEXT, text: 'OFERTA ESPECIAL', y: 140, fontSize: 20 },
        price: { ...DEFAULT_TEXT, text: 'R$ 0,00', y: 400, fontSize: 100, color: '#e11d48' },
      },
      textElements2: {
        name: { ...DEFAULT_TEXT, text: 'PRODUTO 2', y: 600, fontSize: 50 },
        description: { ...DEFAULT_TEXT, text: 'Descrição do produto 2.', y: 680, fontSize: 25, isBold: false },
        subtitle: { ...DEFAULT_TEXT, text: 'OFERTA ESPECIAL', y: 640, fontSize: 20 },
        price: { ...DEFAULT_TEXT, text: 'R$ 0,00', y: 900, fontSize: 100, color: '#e11d48' },
      },
      textElements3: {
        name: { ...DEFAULT_TEXT, text: 'PRODUTO 3', y: 350, fontSize: 50, visible: false },
        description: { ...DEFAULT_TEXT, text: 'Descrição do produto 3.', y: 430, fontSize: 25, isBold: false, visible: false },
        subtitle: { ...DEFAULT_TEXT, text: 'OFERTA ESPECIAL', y: 390, fontSize: 20, visible: false },
        price: { ...DEFAULT_TEXT, text: 'R$ 0,00', y: 550, fontSize: 100, color: '#e11d48', visible: false },
      },

      setActiveLayout: (index) => {
        const state = get();
        if (index < 0 || !state.layouts[index]) return;
        // Devolve as edições da tela pro modelo que ela está MOSTRANDO — achado
        // pelo id. Antes ia pela posição (`activeLayoutIndex`), que fica velha
        // quando a lista muda (modelo novo entra no topo, reordenar, recarregar
        // do servidor): o desenho de um modelo era gravado na posição de outro,
        // e depois "escolhia o modelo 1 e aparecia o layout do 2".
        // Loja: só devolve se o fundo da tela for mesmo desse modelo — id velho
        // (rascunho de outra loja, plaquinha antiga) gravava um desenho em
        // cima de outro modelo e "clicava num e abria outro" até dar F5.
        const atual = state.userRole !== 'admin'
          ? indiceModeloDaTela(state.layouts, state.activeLayoutId, state.activeLayoutIndex, state.background?.url)
          : state.activeLayoutId
            ? state.layouts.findIndex((l) => l.id === state.activeLayoutId)
            : state.activeLayoutIndex;
        if (atual < 0 || !state.layouts[atual]) {
          // Modelo da tela não existe mais na lista: só troca, sem gravar nada.
          set({ activeLayoutIndex: index, ...buildWorkingStateFromLayout(state.layouts[index], index) });
          if (state.userRole === 'admin') get().saveLayoutDebounced();
          return;
        }
        const currentLayout: Layout = {
          ...state.layouts[atual],
          name: state.layouts[atual]?.name || `Modelo ${atual + 1}`,
          orientation: state.orientation,
          background: state.background,
          productImage1: state.productImage1,
          productImage2: state.productImage2,
          productImage3: state.productImage3,
          textElements1: state.textElements1,
          textElements2: state.textElements2,
          textElements3: state.textElements3,
          optionalText1: state.optionalText1,
          optionalText2: state.optionalText2,
          optionalText3: state.optionalText3,
          customTexts: state.customTexts,
          isSingleProduct: state.isSingleProduct,
          showSingleProductControl: state.showSingleProductControl,
          showOptionalTextControl: state.showOptionalTextControl
        };
        const newLayouts = [...state.layouts];
        newLayouts[atual] = currentLayout;
        const nextLayout = newLayouts[index];
        set({
          activeLayoutIndex: index,
          layouts: newLayouts,
          ...buildWorkingStateFromLayout(nextLayout, index),
        });
        if (get().userRole === 'admin') get().saveLayoutDebounced();
      },

      setLayoutOrientation: (index, orientation) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          newLayouts[index] = { ...newLayouts[index], orientation };
          return { layouts: newLayouts, orientation: index === state.activeLayoutIndex ? orientation : state.orientation };
        });
        get().saveLayoutDebounced();
      },

      setLayoutName: (index, name) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          newLayouts[index] = { ...newLayouts[index], name };
          return { layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      setLayoutBandeira: (index, bandeira) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          newLayouts[index] = { ...newLayouts[index], bandeira };
          return { layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      setLayoutLocalidade: (index, localidade) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          newLayouts[index] = { ...newLayouts[index], localidade };
          return { layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      reorderLayouts: (fromIndex, toIndex) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          const [movedItem] = newLayouts.splice(fromIndex, 1);
          newLayouts.splice(toIndex, 0, movedItem);
          const updatedLayouts = newLayouts.map((l, i) => ({ ...l, sortOrder: i }));
          // Permissões por loja e favoritos guardam POSIÇÃO — sem remapear,
          // reordenar trocava os modelos que cada loja enxerga.
          const remap = (i: number) => {
            if (i === fromIndex) return toIndex;
            if (fromIndex < i && i <= toIndex) return i - 1;
            if (toIndex <= i && i < fromIndex) return i + 1;
            return i;
          };
          let newActiveIndex = state.activeLayoutIndex;
          if (state.activeLayoutIndex === fromIndex) newActiveIndex = toIndex;
          else if (fromIndex < state.activeLayoutIndex && toIndex >= state.activeLayoutIndex) newActiveIndex--;
          else if (fromIndex > state.activeLayoutIndex && toIndex <= state.activeLayoutIndex) newActiveIndex++;
          return {
            layouts: updatedLayouts,
            activeLayoutIndex: newActiveIndex,
            favoriteLayouts: state.favoriteLayouts.map(remap),
            allowedStores: state.allowedStores.map((s) => (s.allowedLayouts ? { ...s, allowedLayouts: s.allowedLayouts.map(remap) } : s)),
          };
        });
        get().saveLayoutDebounced();
        get().saveUsersAndFlagsDebounced();
      },

      setLayoutHasThirdProduct: (index, hasThirdProduct) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          newLayouts[index] = { ...newLayouts[index], hasThirdProduct };
          return { layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      addLayout: (name, bandeira, localidade) => {
        // Modelo novo sempre entra em primeiro (topo da lista), então todo o
        // resto empurra um índice pra frente — precisa remapear as mesmas
        // referências por índice que o deleteLayout já remapeia.
        const newLayout: Layout = {
          ...createDefaultLayout(name.trim() || `Modelo ${get().layouts.length + 1}`, 0),
          bandeira: bandeira || undefined,
          localidade: localidade || undefined,
        };
        set((state) => {
          const newLayouts = [newLayout, ...state.layouts].map((l, i) => ({ ...l, sortOrder: i }));
          return {
            layouts: newLayouts,
            favoriteLayouts: state.favoriteLayouts.map((i) => i + 1),
            allowedStores: state.allowedStores.map((s) => (
              s.allowedLayouts ? { ...s, allowedLayouts: s.allowedLayouts.map((i) => i + 1) } : s
            )),
            activeLayoutIndex: state.activeLayoutIndex + 1,
          };
        });
        get().saveLayoutDebounced();
        get().saveUsersAndFlagsDebounced();
        return 0;
      },

      setLayoutHidden: (index, hidden) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          newLayouts[index] = { ...newLayouts[index], hidden };
          return { layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      deleteLayout: (index) => {
        set((state) => {
          // Remove o modelo e renumera sortOrder dos que restaram
          const newLayouts = state.layouts.filter((_, i) => i !== index).map((l, i) => ({ ...l, sortOrder: i }));

          // Índices numéricos em outros lugares (favoritos, permissões por loja)
          // apontam para a posição no array — precisam ser remapeados após a remoção.
          const remap = (i: number): number | null => (i === index ? null : i > index ? i - 1 : i);

          const newFavoriteLayouts = state.favoriteLayouts
            .map(remap)
            .filter((i): i is number => i !== null);

          const newAllowedStores = state.allowedStores.map((s) => (
            s.allowedLayouts
              ? { ...s, allowedLayouts: s.allowedLayouts.map(remap).filter((i): i is number => i !== null) }
              : s
          ));

          let newActiveIndex = state.activeLayoutIndex;
          const wasActiveDeleted = newActiveIndex === index;
          if (wasActiveDeleted) newActiveIndex = 0;
          else if (newActiveIndex > index) newActiveIndex -= 1;
          newActiveIndex = Math.min(newActiveIndex, Math.max(0, newLayouts.length - 1));

          return {
            layouts: newLayouts,
            favoriteLayouts: newFavoriteLayouts,
            allowedStores: newAllowedStores,
            activeLayoutIndex: newActiveIndex,
            // Se o modelo excluído era o ativo, a tela A4 estava exibindo o fundo/textos
            // dele fora do array `layouts` — recarrega a partir do novo modelo ativo,
            // senão a imagem antiga continua aparecendo mesmo depois de excluído.
            ...(wasActiveDeleted ? buildWorkingStateFromLayout(newLayouts[newActiveIndex], newActiveIndex) : {}),
          };
        });
        // Exclusão é uma ação pontual e destrutiva: salva na hora em vez de
        // esperar o debounce, para não perder o delete se a página recarregar logo em seguida.
        get().saveLayout();
        get().saveUsersAndFlags();
      },

      testLayouts: [],

      addTestLayout: (layout) => {
        set((state) => ({ testLayouts: [layout, ...state.testLayouts] }));
      },

      updateTestLayout: (id, layout) => {
        set((state) => ({
          testLayouts: state.testLayouts.map((t) => (t.id === id ? layout : t)),
        }));
        // Sincroniza em tempo real: todo modelo oficial que espelhou este estilo
        // recebe a formatação atualizada, sem precisar reabrir/resalvar.
        set((state) => {
          const fields = {
            productImage1: layout.productImage1,
            productImage2: layout.productImage2,
            productImage3: layout.productImage3,
            textElements1: layout.textElements1,
            textElements2: layout.textElements2,
            textElements3: layout.textElements3,
            optionalText1: layout.optionalText1,
            optionalText2: layout.optionalText2,
            optionalText3: layout.optionalText3,
            customTexts: layout.customTexts,
            hasThirdProduct: layout.hasThirdProduct,
          };
          let changedActive = false;
          const newLayouts = state.layouts.map((l, i) => {
            if (l.styleSourceTestId !== id) return l;
            if (i === state.activeLayoutIndex) changedActive = true;
            return { ...l, ...fields };
          });
          return {
            layouts: newLayouts,
            ...(changedActive ? fields : {}),
          };
        });
        get().saveLayoutDebounced();
      },

      ensureTestLayoutId: (index) => {
        const existing = get().testLayouts[index]?.id;
        if (existing) return existing;
        const id = crypto.randomUUID();
        set((state) => ({
          testLayouts: state.testLayouts.map((t, i) => (i === index ? { ...t, id } : t)),
        }));
        return id;
      },

      deleteTestLayout: (index) => {
        set((state) => ({ testLayouts: state.testLayouts.filter((_, i) => i !== index) }));
      },

      promoteTestLayout: (index) => {
        const layout = get().testLayouts[index];
        if (!layout) return -1;
        set((state) => ({
          layouts: [layout, ...state.layouts].map((l, i) => ({ ...l, sortOrder: i })),
          favoriteLayouts: state.favoriteLayouts.map((i) => i + 1),
          allowedStores: state.allowedStores.map((s) => (
            s.allowedLayouts ? { ...s, allowedLayouts: s.allowedLayouts.map((i) => i + 1) } : s
          )),
          activeLayoutIndex: state.activeLayoutIndex + 1,
          testLayouts: state.testLayouts.filter((_, i) => i !== index),
        }));
        get().saveLayoutDebounced();
        get().saveUsersAndFlagsDebounced();
        return 0;
      },

      setLayoutBackground: (index, url) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          const target = newLayouts[index];
          if (!target) return {};
          newLayouts[index] = { ...target, background: { ...target.background, url } };
          // Se o modelo editado é o ativo no momento, espelha no `background` de trabalho também.
          const newBackground = index === state.activeLayoutIndex
            ? { ...state.background, url }
            : state.background;
          return { layouts: newLayouts, background: newBackground };
        });
        get().saveLayoutDebounced();
      },

      applyLayoutFormatting: (targetIndex, sourceIndex) => {
        set((state) => {
          const source = state.layouts[sourceIndex];
          const target = state.layouts[targetIndex];
          if (!source || !target) return {};
          const fields = {
            productImage1: source.productImage1,
            productImage2: source.productImage2,
            productImage3: source.productImage3,
            textElements1: source.textElements1,
            textElements2: source.textElements2,
            textElements3: source.textElements3,
            optionalText1: source.optionalText1,
            optionalText2: source.optionalText2,
            optionalText3: source.optionalText3,
            customTexts: source.customTexts,
            hasThirdProduct: source.hasThirdProduct,
          };
          const newLayouts = [...state.layouts];
          newLayouts[targetIndex] = { ...target, ...fields };
          // Se o modelo editado é o ativo no momento, espelha nos campos de trabalho também.
          const isActive = targetIndex === state.activeLayoutIndex;
          return {
            layouts: newLayouts,
            ...(isActive ? fields : {}),
          };
        });
        get().saveLayoutDebounced();
      },

      applyTestStyleToLayout: (targetIndex, testLayoutId) => {
        set((state) => {
          const source = state.testLayouts.find((t) => t.id === testLayoutId);
          const target = state.layouts[targetIndex];
          if (!source || !target) return {};
          const fields = {
            productImage1: source.productImage1,
            productImage2: source.productImage2,
            productImage3: source.productImage3,
            textElements1: source.textElements1,
            textElements2: source.textElements2,
            textElements3: source.textElements3,
            optionalText1: source.optionalText1,
            optionalText2: source.optionalText2,
            optionalText3: source.optionalText3,
            customTexts: source.customTexts,
            hasThirdProduct: source.hasThirdProduct,
          };
          const newLayouts = [...state.layouts];
          newLayouts[targetIndex] = { ...target, ...fields, styleSourceTestId: testLayoutId };
          const isActive = targetIndex === state.activeLayoutIndex;
          return {
            layouts: newLayouts,
            ...(isActive ? fields : {}),
          };
        });
        get().saveLayoutDebounced();
      },

      setElement: (slot, key, settings) => {
        const elementKey = slot === 1 ? 'textElements1' : slot === 2 ? 'textElements2' : 'textElements3';
        set((state) => {
          const newState = { [elementKey]: { ...state[elementKey], [key]: { ...state[elementKey][key], ...settings } } } as any;
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], ...newState };
          return { ...newState, layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      setOptionalText: (slot, updates) => {
        const key = slot === 1 ? 'optionalText1' : slot === 2 ? 'optionalText2' : 'optionalText3';
        set((state) => {
          const newOptionalText = { ...state[key], ...updates };
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], [key]: newOptionalText };
          return { [key]: newOptionalText, layouts: newLayouts };
        });
        if (get().userRole === 'admin') get().saveLayoutDebounced();
      },

      setProductImage: (slot, settings) => {
        const imageKey = slot === 1 ? 'productImage1' : slot === 2 ? 'productImage2' : 'productImage3';
        set((state) => {
          const newState = { [imageKey]: { ...state[imageKey], ...settings } } as any;
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], ...newState };
          return { ...newState, layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      setBackground: (settings) => {
        set((state) => {
          const newState = { background: { ...state.background, ...settings } };
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], ...newState };
          return { ...newState, layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      setSlotVisibility: (slot, visible) => {
        const imageKey = slot === 1 ? 'productImage1' : slot === 2 ? 'productImage2' : 'productImage3';
        const textKey = slot === 1 ? 'textElements1' : slot === 2 ? 'textElements2' : 'textElements3';
        set((state) => {
          const newState: any = {
            [imageKey]: { ...state[imageKey], visible },
            [textKey]: {
              name: { ...state[textKey].name, visible },
              description: { ...state[textKey].description, visible },
              subtitle: { ...state[textKey].subtitle, visible },
              price: { ...state[textKey].price, visible },
            }
          };
          const newLayouts = [...state.layouts];
          newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], [imageKey]: newState[imageKey], [textKey]: newState[textKey] };
          return { ...newState, layouts: newLayouts };
        });
        get().saveLayoutDebounced();
      },

      products: [],
      isProductModalOpen: false,
      setProductModalOpen: (open) => set({ isProductModalOpen: open }),
      isUserModalOpen: false,
      setUserModalOpen: (open) => set({ isUserModalOpen: open }),
      isChangeCredsModalOpen: false,
      setChangeCredsModalOpen: (open) => set({ isChangeCredsModalOpen: open }),
      userManagementTab: 'stores',
      setUserManagementTab: (tab) => set({ userManagementTab: tab }),
      userManagementSuspendedFilter: false,
      setUserManagementSuspendedFilter: (v) => set({ userManagementSuspendedFilter: v }),
      isLayoutNamesModalOpen: false,
      setLayoutNamesModalOpen: (open) => set({ isLayoutNamesModalOpen: open }),
      isLayoutManagerModalOpen: false,
      setLayoutManagerModalOpen: (open) => set({ isLayoutManagerModalOpen: open }),
      isAnnouncementModalOpen: false,
      setAnnouncementModalOpen: (open) => set({ isAnnouncementModalOpen: open }),
      isProductReportModalOpen: false,
      setProductReportModalOpen: (open) => set({ isProductReportModalOpen: open }),
      announcements: [],
      setAnnouncements: (announcements) => set({ announcements }),
      addAnnouncement: (announcement) => set((state) => {
        const newAnnouncements = [...state.announcements, announcement];
        setTimeout(() => get().saveUsersAndFlags(), 0);
        return { announcements: newAnnouncements };
      }),
      deleteAnnouncement: (id) => set((state) => {
        const newAnnouncements = state.announcements.filter(a => a.id !== id);
        setTimeout(() => get().saveUsersAndFlags(), 0);
        return { announcements: newAnnouncements };
      }),
      despesas: [],
      addDespesa: (despesa) => mudarFinanceiro((f) => ({ ...f, despesas: [...f.despesas.filter((d) => d.id !== despesa.id), despesa] })),
      updateDespesa: (id, patch) => mudarFinanceiro((f) => ({ ...f, despesas: f.despesas.map((d) => d.id === id ? { ...d, ...patch } : d) })),
      removeDespesa: (id) => mudarFinanceiro((f) => ({ ...f, despesas: f.despesas.filter((d) => d.id !== id) })),
      togglePagoDespesa: (id, ano, mes) => mudarFinanceiro((f) => ({
        ...f,
        despesas: f.despesas.map((d) => d.id === id ? { ...d, ...patchTogglePago(d, ano, mes) } : d),
      })),
      saldoEmConta: 0,
      setSaldoEmConta: (valor) => mudarFinanceiro((f) => ({ ...f, saldoEmConta: valor })),
      lancamentosSaldo: [],
      registrarLancamentoSaldo: (lancamento) => {
        // id/data gerados FORA da mutação: ela roda 2x (local e sobre o servidor)
        // e as duas têm que produzir o mesmo lançamento.
        const completo: LancamentoSaldo = {
          ...lancamento,
          id: crypto.randomUUID(),
          data: new Date().toISOString(),
        };
        mudarFinanceiro((f) => ({
          ...f,
          saldoEmConta: (f.saldoEmConta || 0) + lancamento.valor,
          lancamentosSaldo: f.lancamentosSaldo.some((l) => l.id === completo.id) ? f.lancamentosSaldo : [...f.lancamentosSaldo, completo],
        }));
      },
      recarregarFinanceiro: async () => {
        try {
          const f = await lerFinanceiroServidor();
          set(f);
        } catch (err) {
          console.error('Erro ao carregar financeiro:', err);
        }
      },
      seenAnnouncements: [],
      setSeenAnnouncements: (ids) => set({ seenAnnouncements: ids }),

      // ── fetchProducts → /api/products ──────────────────────────────────────
      fetchProducts: async () => {
        try {
          let allProducts: Product[] = [];
          let offset = 0;
          const limit = 1000;
          while (true) {
            const data: Product[] = await apiGet(`/products?limit=${limit}&offset=${offset}&order=name`);
            if (!data || data.length === 0) break;
            allProducts = [...allProducts, ...data];
            if (data.length < limit) break;
            offset += limit;
          }
          // Garantia extra contra o mesmo produto vir em duas páginas
          // (aparecia repetido na busca do encarte e no Gerenciar Estoque).
          const vistos = new Set<Product['id']>();
          allProducts = allProducts.filter((p) => (vistos.has(p.id) ? false : (vistos.add(p.id), true)));
          set({ products: allProducts });
        } catch (error) {
          console.error('Error fetching products:', error);
        }
      },

      selectProduct: (slot, product) => {
        const elementKey = slot === 1 ? 'textElements1' : slot === 2 ? 'textElements2' : 'textElements3';
        const imageKey = slot === 1 ? 'productImage1' : slot === 2 ? 'productImage2' : 'productImage3';
        set((state) => {
          const newState = {
            [elementKey]: { ...state[elementKey], name: { ...state[elementKey].name, text: product.name }, description: { ...state[elementKey].description, text: product.description }, price: { ...state[elementKey].price, text: product.price } },
            [imageKey]: { ...state[imageKey], url: product.image }
          } as any;
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], ...newState };
          return { ...newState, layouts: newLayouts, ...(slot === 1 ? { codigoBarras1: String(product.barcode || '').trim() } : {}) };
        });
        get().saveLayout();
      },

      saveLayoutDebounced: () => {
        if (saveTimeout) clearTimeout(saveTimeout);
        saveTimeout = setTimeout(() => get().saveLayout(), 1000);
      },

      // ── saveLayout → /api/settings/current_layout ──────────────────────────
      saveLayout: async () => {
        const state = get();
        if (state.userRole !== 'admin') return;
        const timestamp = new Date().toISOString();
        const layout = {
          background: state.background,
          productImage1: state.productImage1,
          productImage2: state.productImage2,
          productImage3: state.productImage3,
          textElements1: state.textElements1,
          textElements2: state.textElements2,
          textElements3: state.textElements3,
          activeLayoutIndex: state.activeLayoutIndex,
          activeLayoutId: state.activeLayoutId,
          layouts: state.layouts,
          optionalText1: state.optionalText1,
          optionalText2: state.optionalText2,
          optionalText3: state.optionalText3,
          isSingleProduct: state.isSingleProduct,
          showSingleProductControl: state.showSingleProductControl,
          showOptionalTextControl: state.showOptionalTextControl,
          orientation: state.orientation,
          updated_at: timestamp
        };
        set({ lastUpdateTimestamp: timestamp });
        try {
          await apiPost('/settings/current_layout', { value: layout });
        } catch (error) {
          console.error('Error saving layout:', error);
          toast.error('Falha ao salvar no servidor. Se atualizar a página agora, a alteração pode ser perdida.');
          throw error;
        }
      },

      saveAll: async () => {
        const state = get();
        if (state.userRole !== 'admin') return;
        try {
          await Promise.all([state.saveLayout(), state.saveUsersAndFlags()]);
        } catch (error) {
          console.error('Error in saveAll:', error);
          throw error;
        }
      },

      // ── loadLayout → /api/settings/current_layout ──────────────────────────
      loadLayout: async () => {
        try {
          await get().loadUsersAndFlags();
          const data = await apiGet('/settings/current_layout');
          const layout = data?.value;
          if (!layout) return;

          const currentState = get();
          if (currentState.lastUpdateTimestamp && layout.updated_at && layout.updated_at <= currentState.lastUpdateTimestamp) return;

          let rawLayouts = layout.layouts || currentState.layouts;
          if (rawLayouts.length < 150) {
            const model75 = rawLayouts[74] || createDefaultLayout('Modelo 75', 74);
            const missing = Array.from({ length: 150 - rawLayouts.length }, (_, i) => {
              const idx = rawLayouts.length + i;
              return { ...model75, name: `Modelo ${idx + 1}`, sortOrder: idx, productImage3: { ...model75.productImage3, visible: false }, textElements3: { name: { ...model75.textElements3.name, visible: false }, description: { ...model75.textElements3.description, visible: false }, subtitle: { ...model75.textElements3.subtitle, visible: false }, price: { ...model75.textElements3.price, visible: false } } };
            });
            rawLayouts = [...rawLayouts, ...missing];
            if (currentState.userRole === 'admin') setTimeout(() => get().saveLayout(), 1000);
          }

          const loadedLayouts = rawLayouts.map((l: any, idx: number) => {
            const name = l.name || `Modelo ${idx + 1}`;
            const defaultL = createDefaultLayout(name, idx);
            return { ...defaultL, ...l, id: l.id || defaultL.id, textElements1: l.textElements1 ? { ...defaultL.textElements1, ...l.textElements1 } : defaultL.textElements1, textElements2: l.textElements2 ? { ...defaultL.textElements2, ...l.textElements2 } : defaultL.textElements2, textElements3: l.textElements3 ? { ...defaultL.textElements3, ...l.textElements3 } : defaultL.textElements3, customTexts: l.customTexts ?? defaultL.customTexts };
          }).sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

          const isUser = currentState.userRole !== 'admin';
          // Qual modelo está na tela — pelo id, porque a posição na lista nova
          // pode ser outra (modelo novo no topo, reordenação). Posição só
          // quando ainda não há id (dados de antes dessa correção).
          const idxPorId = (id: string | null | undefined) => (id ? loadedLayouts.findIndex((l: Layout) => l.id === id) : -1);
          const idAtivo = isUser ? currentState.activeLayoutId : (layout.activeLayoutId ?? null);
          const achado = idxPorId(idAtivo);
          if (isUser && idAtivo && achado < 0 && loadedLayouts.length) {
            // O modelo que o usuário tinha na tela foi excluído: abre o primeiro
            // de verdade, em vez de deixar o desenho antigo sob outro modelo.
            set({
              layouts: loadedLayouts,
              activeLayoutIndex: 0,
              ...buildWorkingStateFromLayout(loadedLayouts[0], 0),
              lastUpdateTimestamp: layout.updated_at || null,
            } as any);
            return;
          }
          const activeLayoutIndexFromDB = layout.activeLayoutIndex !== undefined ? layout.activeLayoutIndex : currentState.activeLayoutIndex;
          const activeLayoutIndex = achado >= 0 ? achado : (isUser ? currentState.activeLayoutIndex : activeLayoutIndexFromDB);
          const activeLayout = loadedLayouts[activeLayoutIndex] || loadedLayouts[0];

          set({
            activeLayoutIndex,
            activeLayoutId: activeLayout?.id ?? null,
            layouts: loadedLayouts,
            background: isUser ? (currentState.background || activeLayout?.background) : (layout.background || activeLayout?.background),
            productImage1: isUser ? (currentState.productImage1 || activeLayout?.productImage1) : (layout.productImage1 || activeLayout?.productImage1),
            productImage2: isUser ? (currentState.productImage2 || activeLayout?.productImage2) : (layout.productImage2 || activeLayout?.productImage2),
            productImage3: isUser ? (currentState.productImage3 || activeLayout?.productImage3) : (layout.productImage3 || activeLayout?.productImage3),
            textElements1: isUser ? (currentState.textElements1 || activeLayout?.textElements1) : (layout.textElements1 || activeLayout?.textElements1),
            textElements2: isUser ? (currentState.textElements2 || activeLayout?.textElements2) : (layout.textElements2 || activeLayout?.textElements2),
            textElements3: isUser ? (currentState.textElements3 || activeLayout?.textElements3) : (layout.textElements3 || activeLayout?.textElements3),
            optionalText1: isUser ? (currentState.optionalText1 || activeLayout?.optionalText1) : (layout.optionalText1 || activeLayout?.optionalText1),
            optionalText2: isUser ? (currentState.optionalText2 || activeLayout?.optionalText2) : (layout.optionalText2 || activeLayout?.optionalText2),
            optionalText3: isUser ? (currentState.optionalText3 || activeLayout?.optionalText3) : (layout.optionalText3 || activeLayout?.optionalText3),
            customTexts: isUser ? (currentState.customTexts || activeLayout?.customTexts || []) : (activeLayout?.customTexts || []),
            orientation: isUser ? (currentState.orientation || activeLayout?.orientation) : (layout.orientation || activeLayout?.orientation),
            isSingleProduct: isUser ? (currentState.isSingleProduct ?? activeLayout?.isSingleProduct ?? false) : (activeLayout?.isSingleProduct ?? layout.isSingleProduct ?? false),
            showSingleProductControl: activeLayout?.showSingleProductControl !== undefined ? activeLayout.showSingleProductControl : (layout.showSingleProductControl !== undefined ? layout.showSingleProductControl : currentState.showSingleProductControl),
            showOptionalTextControl: activeLayout?.showOptionalTextControl !== undefined ? activeLayout.showOptionalTextControl : (layout.showOptionalTextControl !== undefined ? layout.showOptionalTextControl : currentState.showOptionalTextControl),
            lastUpdateTimestamp: layout.updated_at || null
          } as any);
          ressincronizarModeloDaTela(get, set as any);
        } catch (error) {
          console.error('Error loading layout:', error);
        }
      },

      zoom: 1,
      setZoom: (zoom) => set({ zoom }),
      selectedId: null,
      setSelectedId: (id) => set({ selectedId: id }),
      isPrinting: false,
      setPrinting: (isPrinting) => set({ isPrinting }),
      isSingleProduct: false,
      codigoBarras1: '',
      setTextoExtra: (id, texto) => {
        set((state) => {
          const atual = state.layouts[state.activeLayoutIndex];
          if (!atual?.textosExtras) return {};
          const newLayouts = [...state.layouts];
          newLayouts[state.activeLayoutIndex] = { ...atual, textosExtras: atual.textosExtras.map((t) => (t.id === id ? { ...t, texto } : t)) };
          return { layouts: newLayouts };
        });
        if (get().userRole === 'admin') get().saveLayoutDebounced();
      },
      setSingleProduct: (isSingleProduct) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], isSingleProduct };
          return { isSingleProduct, layouts: newLayouts };
        });
        if (get().userRole === 'admin') get().saveLayoutDebounced();
      },
      showSingleProductControl: false,
      setShowSingleProductControl: (show) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], showSingleProductControl: show };
          return { showSingleProductControl: show, layouts: newLayouts };
        });
        if (get().userRole === 'admin') get().saveLayoutDebounced();
      },
      showOptionalTextControl: true,
      setShowOptionalTextControl: (show) => {
        set((state) => {
          const newLayouts = [...state.layouts];
          if (newLayouts[state.activeLayoutIndex]) newLayouts[state.activeLayoutIndex] = { ...newLayouts[state.activeLayoutIndex], showOptionalTextControl: show };
          return { showOptionalTextControl: show, layouts: newLayouts };
        });
        if (get().userRole === 'admin') get().saveLayoutDebounced();
      },
      toggleHasThirdProduct: () => {
        set((state) => {
          const newLayouts = [...state.layouts];
          const currentLayout = newLayouts[state.activeLayoutIndex];
          if (currentLayout) {
            const newValue = !currentLayout.hasThirdProduct;
            newLayouts[state.activeLayoutIndex] = { ...currentLayout, hasThirdProduct: newValue, productImage3: { ...currentLayout.productImage3, visible: newValue }, textElements3: { name: { ...currentLayout.textElements3.name, visible: newValue }, description: { ...currentLayout.textElements3.description, visible: newValue }, subtitle: { ...currentLayout.textElements3.subtitle, visible: newValue }, price: { ...currentLayout.textElements3.price, visible: newValue } } };
            return { layouts: newLayouts };
          }
          return state;
        });
        if (get().userRole === 'admin') get().saveLayoutDebounced();
      },

      printQueue: [],
      addToQueue: (imageData, isLandscape, editorState) => set((state) => ({ printQueue: [...state.printQueue, { imageData, isLandscape, selected: true, editorState }] })),
      removeFromQueue: (index) => set((state) => {
        let editingQueueIndex = state.editingQueueIndex;
        if (editingQueueIndex !== null) {
          if (editingQueueIndex === index) editingQueueIndex = null;
          else if (editingQueueIndex > index) editingQueueIndex -= 1;
        }
        return { printQueue: state.printQueue.filter((_, i) => i !== index), editingQueueIndex };
      }),
      clearQueue: () => set({ printQueue: [], editingQueueIndex: null }),
      toggleQueueSelection: (index) => set((state) => ({ printQueue: state.printQueue.map((item, i) => i === index ? { ...item, selected: !item.selected } : item) })),
      setAllQueueSelected: (selected) => set((state) => ({ printQueue: state.printQueue.map((item) => ({ ...item, selected })) })),
      editQueueItem: (index) => {
        const item = get().printQueue[index];
        if (!item?.editorState) return;
        set({ ...editorStateParaAbrir(get(), item.editorState), currentView: 'editor', editingQueueIndex: index, editingSavedPlaquinhaId: null });
      },
      editingQueueIndex: null,
      updateQueueItem: (index, imageData, isLandscape, editorState) => set((state) => {
        if (!state.printQueue[index]) return {};
        const newQueue = [...state.printQueue];
        newQueue[index] = { ...newQueue[index], imageData, isLandscape, editorState };
        return { printQueue: newQueue, editingQueueIndex: null };
      }),

      savedPlaquinhas: [],
      editingSavedPlaquinhaId: null,
      loadSavedPlaquinhas: async () => {
        const cnpj = get().currentUser?.cnpj?.replace(/[^\d]/g, '');
        if (!cnpj) return;
        try {
          const res = await apiGet('/settings/saved_plaquinhas');
          const all = res?.value || {};
          set({ savedPlaquinhas: all[cnpj] || [] });
        } catch (err) {
          console.error('Erro ao carregar pastas salvas:', err);
        }
      },
      savePlaquinhaToFolder: async (folder, name, imageData, isLandscape, editorState) => {
        const cnpj = get().currentUser?.cnpj?.replace(/[^\d]/g, '');
        if (!cnpj) return;
        const trimmedFolder = folder.trim();
        if (!trimmedFolder) return;
        const newItem: SavedPlaquinha = {
          id: crypto.randomUUID(),
          folder: trimmedFolder,
          name: name.trim() || 'Sem nome',
          imageData,
          isLandscape,
          editorState,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        try {
          // Le a lista do servidor ANTES de mexer: o estado local so e populado
          // no login, entao apos um F5 ele esta vazio/desatualizado e usa-lo
          // como base apagaria o que ja estava salvo (inclusive de outra aba).
          const res = await apiGet('/settings/saved_plaquinhas');
          const all = res?.value || {};
          const serverList: SavedPlaquinha[] = all[cnpj] || [];
          const newList = [...serverList, newItem];
          all[cnpj] = newList;
          await apiPost('/settings/saved_plaquinhas', { value: all });
          set({ savedPlaquinhas: newList });
        } catch (err) {
          console.error('Erro ao salvar plaquinha na pasta:', err);
          throw err;
        }
      },
      editSavedPlaquinha: (id) => {
        const item = get().savedPlaquinhas.find((p) => p.id === id);
        if (!item) return;
        set({ ...editorStateParaAbrir(get(), item.editorState), currentView: 'editor', editingSavedPlaquinhaId: id, editingQueueIndex: null });
      },
      updateSavedPlaquinha: async (imageData, isLandscape, editorState) => {
        const id = get().editingSavedPlaquinhaId;
        const cnpj = get().currentUser?.cnpj?.replace(/[^\d]/g, '');
        if (!id || !cnpj) return;
        try {
          const res = await apiGet('/settings/saved_plaquinhas');
          const all = res?.value || {};
          const serverList: SavedPlaquinha[] = all[cnpj] || [];
          const newList = serverList.map((p) =>
            p.id === id ? { ...p, imageData, isLandscape, editorState, updatedAt: new Date().toISOString() } : p
          );
          all[cnpj] = newList;
          await apiPost('/settings/saved_plaquinhas', { value: all });
          set({ savedPlaquinhas: newList, editingSavedPlaquinhaId: null });
        } catch (err) {
          console.error('Erro ao atualizar plaquinha salva:', err);
          throw err;
        }
      },
      deleteSavedPlaquinha: async (id) => {
        const cnpj = get().currentUser?.cnpj?.replace(/[^\d]/g, '');
        if (!cnpj) return;
        try {
          const res = await apiGet('/settings/saved_plaquinhas');
          const all = res?.value || {};
          const serverList: SavedPlaquinha[] = all[cnpj] || [];
          const newList = serverList.filter((p) => p.id !== id);
          all[cnpj] = newList;
          await apiPost('/settings/saved_plaquinhas', { value: all });
          const editingSavedPlaquinhaId = get().editingSavedPlaquinhaId === id ? null : get().editingSavedPlaquinhaId;
          set({ savedPlaquinhas: newList, editingSavedPlaquinhaId });
        } catch (err) {
          console.error('Erro ao excluir plaquinha salva:', err);
          throw err;
        }
      },
      renameFolder: async (oldName, newName) => {
        const cnpj = get().currentUser?.cnpj?.replace(/[^\d]/g, '');
        const trimmedNew = newName.trim();
        if (!cnpj || !trimmedNew) return;
        try {
          const res = await apiGet('/settings/saved_plaquinhas');
          const all = res?.value || {};
          const serverList: SavedPlaquinha[] = all[cnpj] || [];
          const newList = serverList.map((p) =>
            p.folder === oldName ? { ...p, folder: trimmedNew, updatedAt: new Date().toISOString() } : p
          );
          all[cnpj] = newList;
          await apiPost('/settings/saved_plaquinhas', { value: all });
          set({ savedPlaquinhas: newList });
        } catch (err) {
          console.error('Erro ao renomear pasta:', err);
          throw err;
        }
      },
      deleteFolder: async (folder) => {
        const cnpj = get().currentUser?.cnpj?.replace(/[^\d]/g, '');
        if (!cnpj) return;
        try {
          const res = await apiGet('/settings/saved_plaquinhas');
          const all = res?.value || {};
          const serverList: SavedPlaquinha[] = all[cnpj] || [];
          const currentEditingId = get().editingSavedPlaquinhaId;
          const editingItem = currentEditingId ? serverList.find((p) => p.id === currentEditingId) : null;
          const newList = serverList.filter((p) => p.folder !== folder);
          const editingSavedPlaquinhaId = editingItem?.folder === folder ? null : currentEditingId;
          all[cnpj] = newList;
          await apiPost('/settings/saved_plaquinhas', { value: all });
          set({ savedPlaquinhas: newList, editingSavedPlaquinhaId });
        } catch (err) {
          console.error('Erro ao excluir pasta:', err);
          throw err;
        }
      },
      currentView: 'editor',
      setView: (view) => set({ currentView: view }),
      realtimeInitialized: false,
      settingsRealtimeInitialized: false,
      lastUpdateTimestamp: null,

      flags: ['Ultra Popular', 'Maxi Popular', 'Entrefarma', 'Farmanorte', 'Outra'],
      addFlag: (flag) => set((state) => { const exists = state.flags.some((f) => f.toLowerCase() === flag.toLowerCase()); const newState = { flags: exists ? state.flags : [...state.flags, flag] }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      removeFlag: (flag) => set((state) => { const newState = { flags: state.flags.filter(f => f !== flag) }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      updateFlag: (oldFlag, newFlag) => set((state) => {
        // Se o novo nome já existe (ex: corrigindo "Bigforte" -> "Bigfort"), funde
        // as duas: remove a antiga da lista em vez de duplicar, e migra todos os
        // modelos que apontavam pra ela — senão eles ficam órfãos, referenciando
        // uma bandeira que nem aparece mais nas opções.
        const mergingIntoExisting = state.flags.some((f) => f !== oldFlag && f.toLowerCase() === newFlag.toLowerCase());
        const newState = {
          flags: mergingIntoExisting
            ? state.flags.filter((f) => f !== oldFlag)
            : state.flags.map((f) => (f === oldFlag ? newFlag : f)),
          layouts: state.layouts.map((l) => (l.bandeira === oldFlag ? { ...l, bandeira: newFlag } : l)),
          testLayouts: state.testLayouts.map((l) => (l.bandeira === oldFlag ? { ...l, bandeira: newFlag } : l)),
        };
        setTimeout(() => { get().saveUsersAndFlags(); get().saveLayout(); }, 0);
        return newState;
      }),

      maxConcurrentStores: null,
      setMaxConcurrentStores: (limit) => { set({ maxConcurrentStores: limit }); get().saveUsersAndFlagsDebounced(); },
      cnpjUserLimits: {},
      setCnpjUserLimit: (cnpj, limit) => set((state) => {
        const nc = cnpj?.replace(/[^\d]/g, '') || '';
        const next = { ...state.cnpjUserLimits };
        if (limit === null || limit === undefined) delete next[nc]; else next[nc] = limit;
        setTimeout(() => get().saveUsersAndFlags(), 0);
        return { cnpjUserLimits: next };
      }),

      userGroups: [],
      addUserGroup: (name) => set((state) => { const newState = { userGroups: [...state.userGroups, { id: crypto.randomUUID(), name }] }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      removeUserGroup: (id) => set((state) => { const newState = { userGroups: state.userGroups.filter(g => g.id !== id), allowedStores: state.allowedStores.map(s => s.groupId === id ? { ...s, groupId: undefined } : s) }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      localizacoes: [],
      addLocalizacao: (loc) => set((state) => { const newState = { localizacoes: [...state.localizacoes, { ...loc, id: crypto.randomUUID() }] }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      removeLocalizacao: (id) => set((state) => { const newState = { localizacoes: state.localizacoes.filter(l => l.id !== id) }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      updateUserGroup: (id, name) => set((state) => { const newState = { userGroups: state.userGroups.map(g => g.id === id ? { ...g, name } : g) }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      setUserGroup: (cnpj, groupId) => set((state) => { const nc = cnpj?.replace(/[^\d]/g, '') || ''; const newAllowedStores = state.allowedStores.map(s => s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, groupId } : s); setTimeout(() => get().saveUsersAndFlags(), 0); return { allowedStores: newAllowedStores }; }),

      allowedStores: [],
      addAllowedStore: (store) => set((state) => {
        const nc = store.cnpj?.replace(/[^\d]/g, '') || '';
        const existingIndex = state.allowedStores.findIndex(s => s.cnpj?.replace(/[^\d]/g, '') === nc);
        const updatedStore = { ...store, cnpj: store.cnpj.trim(), allowedLayouts: store.allowedLayouts !== undefined ? store.allowedLayouts : (existingIndex !== -1 ? state.allowedStores[existingIndex].allowedLayouts : undefined), hasProductManagementAccess: store.hasProductManagementAccess !== undefined ? store.hasProductManagementAccess : (existingIndex !== -1 ? state.allowedStores[existingIndex].hasProductManagementAccess : false), hasEncarteAccess: store.hasEncarteAccess !== undefined ? store.hasEncarteAccess : (existingIndex !== -1 ? state.allowedStores[existingIndex].hasEncarteAccess : false), listaPVAcesso: store.listaPVAcesso ?? (existingIndex !== -1 ? state.allowedStores[existingIndex].listaPVAcesso : undefined), listaPVUsuarios: store.listaPVUsuarios ?? (existingIndex !== -1 ? state.allowedStores[existingIndex].listaPVUsuarios : undefined) };
        let newAllowedStores;
        if (existingIndex !== -1) { newAllowedStores = [...state.allowedStores]; newAllowedStores[existingIndex] = updatedStore; } else { newAllowedStores = [...state.allowedStores, updatedStore]; }
        setTimeout(() => get().saveUsersAndFlags(), 0);
        return { allowedStores: newAllowedStores };
      }),
      removeAllowedStore: (cnpj) => set((state) => { const nc = cnpj?.replace(/[^\d]/g, '') || ''; const newState = { allowedStores: state.allowedStores.filter(s => s.cnpj?.replace(/[^\d]/g, '') !== nc) }; setTimeout(() => get().saveUsersAndFlags(), 0); return newState; }),
      setStoreRamo: (cnpj, ramo) => set((state) => { const nc = cnpj?.replace(/[^\d]/g, '') || ''; const newAllowedStores = state.allowedStores.map(s => s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, ramo } : s); setTimeout(() => get().saveUsersAndFlags(), 0); return { allowedStores: newAllowedStores }; }),
      toggleProductManagementAccess: (cnpj) => set((state) => { const nc = cnpj?.replace(/[^\d]/g, '') || ''; const newAllowedStores = state.allowedStores.map(s => s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, hasProductManagementAccess: !s.hasProductManagementAccess } : s); setTimeout(() => get().saveUsersAndFlags(), 0); return { allowedStores: newAllowedStores }; }),
      setListaPVAcesso: (cnpj, acesso, usuarios) => set((state) => {
        const nc = cnpj?.replace(/[^\d]/g, '') || '';
        const newAllowedStores = state.allowedStores.map((s) => (s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, listaPVAcesso: acesso, listaPVUsuarios: usuarios } : s));
        setTimeout(() => get().saveUsersAndFlags(), 0);
        return { allowedStores: newAllowedStores };
      }),
      toggleEncarteAccess: (cnpj) => set((state) => { const nc = cnpj?.replace(/[^\d]/g, '') || ''; const newAllowedStores = state.allowedStores.map(s => s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, hasEncarteAccess: !s.hasEncarteAccess } : s); setTimeout(() => get().saveUsersAndFlags(), 0); return { allowedStores: newAllowedStores }; }),
      toggleSuspension: (cnpj) => set((state) => { const nc = cnpj?.replace(/[^\d]/g, '') || ''; const newAllowedStores = state.allowedStores.map(s => s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, isSuspended: !s.isSuspended } : s); setTimeout(() => get().saveUsersAndFlags(), 0); return { allowedStores: newAllowedStores }; }),
      togglePaymentBlock: (cnpj) => set((state) => { const nc = cnpj?.replace(/[^\d]/g, '') || ''; const newAllowedStores = state.allowedStores.map(s => s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, isPaymentBlocked: !s.isPaymentBlocked, paymentBlockedAt: !s.isPaymentBlocked ? new Date().toISOString() : s.paymentBlockedAt } : s); setTimeout(() => get().saveUsersAndFlags(), 0); return { allowedStores: newAllowedStores }; }),
      generateMonitoringToken: (cnpj) => set((state) => {
        const nc = cnpj?.replace(/[^\d]/g, '') || '';
        const token = crypto.randomUUID();
        const newAllowedStores = state.allowedStores.map(s => s.cnpj?.replace(/[^\d]/g, '') === nc ? { ...s, monitoringToken: token } : s);
        setTimeout(() => get().saveUsersAndFlags(), 0);
        return { allowedStores: newAllowedStores };
      }),
      monitoringThresholds: { diskPercent: 90, memPercent: 90, offlineMinutes: 5 },
      loadMonitoringThresholds: async () => {
        try {
          const data = await apiGet('/settings/monitoring_thresholds');
          if (data?.value) set({ monitoringThresholds: data.value });
        } catch (error) {
          console.error('Error loading monitoring thresholds:', error);
        }
      },
      saveMonitoringThresholds: async (thresholds) => {
        set({ monitoringThresholds: thresholds });
        try {
          await apiPost('/settings/monitoring_thresholds', { value: thresholds });
        } catch (error) {
          console.error('Error saving monitoring thresholds:', error);
        }
      },
      bulkUpdateStoreLayouts: (groupId, bandeira, allowedLayouts) => set((state) => { const newAllowedStores = state.allowedStores.map(s => s.groupId === groupId && s.bandeira === bandeira ? { ...s, allowedLayouts } : s); setTimeout(() => get().saveUsersAndFlags(), 0); return { allowedStores: newAllowedStores }; }),

      // ── updateOnlineStatus → /api/activity/:cnpj ───────────────────────────
      updateOnlineStatus: async () => {
        const state = get();
        if (!state.isAuthenticated || state.userRole !== 'user' || !state.currentUser?.cnpj) return;
        try {
          const nc = state.currentUser.cnpj.replace(/[^\d]/g, '');
          set((s) => ({ allowedStores: s.allowedStores.map(store => store.cnpj?.replace(/[^\d]/g, '') === nc ? { ...store, isOnline: true, lastAccess: new Date().toISOString(), lastUsername: s.currentUser?.username } : store) }));
          await apiPost(`/activity/${nc}`, { isOnline: true, lastAccess: new Date().toISOString(), lastUsername: state.currentUser.username });
        } catch (error) {
          console.error('Error updating online status:', error);
        }
      },

      // ── clearAccessHistory → zera /api/settings/activity_status, preservando as lojas online ──
      clearAccessHistory: async () => {
        const state = get();
        if (state.userRole !== 'admin') return;
        try {
          set((s) => ({
            allowedStores: s.allowedStores.map(store =>
              isStoreOnline(store)
                ? store
                : { ...store, isOnline: false, lastAccess: undefined, lastUsername: undefined }
            ),
          }));
          const preserved = Object.fromEntries(
            get().allowedStores
              .filter(isStoreOnline)
              .map((store) => [store.cnpj, {
                isOnline: store.isOnline,
                lastAccess: store.lastAccess,
                lastUsername: store.lastUsername,
              }])
          );
          await apiPost('/settings/activity_status', { value: preserved });
        } catch (error) {
          console.error('Error clearing access history:', error);
        }
      },

      saveUsersAndFlagsDebounced: () => {
        if (usersAndFlagsSaveTimeout) clearTimeout(usersAndFlagsSaveTimeout);
        usersAndFlagsSaveTimeout = setTimeout(() => get().saveUsersAndFlags(), 1000);
      },

      // ── saveUsersAndFlags → /api/settings/users_and_flags ──────────────────
      saveUsersAndFlags: async () => {
        const state = get();
        if (state.userRole !== 'admin') return;
        try {
          const cleanAllowedStores = state.allowedStores.map(({ isOnline, lastAccess, lastUsername, ...clean }) => clean);
          await apiPost('/settings/users_and_flags', {
            value: {
              allowedStores: cleanAllowedStores,
              flags: state.flags,
              maxConcurrentStores: state.maxConcurrentStores,
              cnpjUserLimits: state.cnpjUserLimits,
              userGroups: state.userGroups,
              localizacoes: state.localizacoes,
              announcements: state.announcements,
              seenAnnouncements: state.seenAnnouncements,
              // despesas/saldo/extrato NÃO entram mais aqui — chave própria
              // `financeiro` (ver `mudarFinanceiro`).
              // theme NÃO entra aqui de propósito — é preferência pessoal de
              // cada admin (claro/escuro), fica só local (localStorage via
              // persist), nunca sincroniza pro servidor. Ver loadUsersAndFlags.
              isChatEnabled: state.isChatEnabled
            }
          });
        } catch (error) {
          console.error('Error saving users and flags:', error);
          throw error;
        }
      },

      // ── loadUsersAndFlags → /api/settings/users_and_flags + activity ───────
      loadUsersAndFlags: async () => {
        try {
          const [settingsData, activityData] = await Promise.all([
            apiGet('/settings/users_and_flags').catch(() => ({ value: {} })),
            apiGet('/settings/activity_status').catch(() => ({ value: {} }))
          ]);

          const settings = settingsData?.value || {};
          const activity = activityData?.value || {};
          const currentState = get();

          let mergedStores = settings.allowedStores || [];
          if (mergedStores.length > 0) {
            mergedStores = mergedStores.map((store: any) => {
              const nc = store.cnpj?.replace(/[^\d]/g, '') || '';
              const act = activity[nc];
              return act ? { ...store, isOnline: act.isOnline, lastAccess: act.lastAccess, lastUsername: act.lastUsername } : store;
            });
          }

          set({
            allowedStores: mergedStores,
            flags: settings.flags || currentState.flags,
            maxConcurrentStores: settings.maxConcurrentStores !== undefined ? settings.maxConcurrentStores : currentState.maxConcurrentStores,
            cnpjUserLimits: settings.cnpjUserLimits || currentState.cnpjUserLimits,
            userGroups: settings.userGroups || [],
            localizacoes: settings.localizacoes || [],
            announcements: settings.announcements || [],
            seenAnnouncements: settings.seenAnnouncements || currentState.seenAnnouncements,
            // theme não é carregado do servidor de propósito — cada admin mantém
            // o próprio tema local (ver saveUsersAndFlags acima).
            isChatEnabled: settings.isChatEnabled !== undefined ? settings.isChatEnabled : true
          });
          if (get().userRole === 'admin') await get().recarregarFinanceiro();
        } catch (error) {
          console.error('Error loading users and flags:', error);
        }
      },

      isAuthenticated: false,
      lastLoginTimestamp: null,
      userRole: null,
      currentUser: null,
      lastUserIdentity: null,
      userDrafts: {},
      isSupportChatOpen: false,
      isChatEnabled: true,
      setSupportChatOpen: (open) => set({ isSupportChatOpen: open }),
      setIsChatEnabled: (isEnabled) => { set({ isChatEnabled: isEnabled }); get().saveUsersAndFlagsDebounced(); },
      isChatConnected: false,
      setIsChatConnected: (connected) => set({ isChatConnected: connected }),
      unreadSupportCount: 0,
      setUnreadSupportCount: (count) => set((state) => ({ unreadSupportCount: typeof count === 'function' ? count(state.unreadSupportCount) : count })),
      selectedUserCnpj: null,
      setSelectedUserCnpj: (cnpj) => set({ selectedUserCnpj: cnpj }),
      unreadPerUser: {},
      setUnreadPerUser: (cnpj, count) => set((state) => { const current = state.unreadPerUser[cnpj] || 0; const newCount = typeof count === 'function' ? count(current) : count; return { unreadPerUser: { ...state.unreadPerUser, [cnpj]: newCount } }; }),
      messages: [],
      setMessages: (messages) => set((state) => ({ messages: typeof messages === 'function' ? messages(state.messages) : messages })),
      activeConversationId: null,
      setActiveConversationId: (id) => set({ activeConversationId: id }),
      conversations: [],
      setConversations: (conversations) => set((state) => ({ conversations: typeof conversations === 'function' ? (conversations as any)(state.conversations) : conversations })),
      isChatLoading: false,
      setIsChatLoading: (loading) => set({ isChatLoading: loading }),

      // ── verifyAdminLogin → /api/admin/login (senha checada só no servidor) ──
      verifyAdminLogin: async (username, password) => {
        try {
          const result = await apiPost('/admin/login', { username, password });
          return !!result?.success;
        } catch {
          return false;
        }
      },

      // ── changeAdminCredentials → /api/admin/credentials ─────────────────────
      changeAdminCredentials: async (currentUsername, currentPassword, newUsername, newPassword) => {
        try {
          const res = await fetch(`${API_BASE}/admin/credentials`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ currentUsername, currentPassword, newUsername, newPassword }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { success: false, error: data?.error || 'Erro ao alterar credenciais.' };
          }
          return { success: true };
        } catch {
          return { success: false, error: 'Erro ao alterar credenciais.' };
        }
      },

      // ── login ───────────────────────────────────────────────────────────────
      login: async (role, user) => {
        await get().loadUsersAndFlags();
        const stateBeforeLogin = get();
        const nc = user.cnpj?.replace(/[^\d]/g, '') || '';
        // A fila/produto/preco em edicao sao rascunho local por loja. Ao trocar
        // de cnpj+usuario no mesmo navegador: guarda o rascunho da loja anterior
        // (por identidade) antes de trocar, e restaura o rascunho salvo da nova
        // loja se existir — senao comeca do zero. Se for a mesma loja voltando a
        // logar, nao mexe em nada (mantem o que ja esta carregado).
        const previousIdentity = stateBeforeLogin.lastUserIdentity;
        const previousKey = previousIdentity ? userDraftKey(previousIdentity.cnpj, previousIdentity.username) : null;
        const newKey = role === 'user' ? userDraftKey(nc, user.username) : null;
        const isSameUser = role === 'user' && previousKey === newKey;

        let switchUpdate: Partial<AppState> = {};
        if (role === 'user' && !isSameUser) {
          const updatedDrafts = { ...stateBeforeLogin.userDrafts };
          if (previousKey) updatedDrafts[previousKey] = extractUserDraft(stateBeforeLogin);
          const savedDraft = newKey ? updatedDrafts[newKey] : undefined;
          switchUpdate = {
            userDrafts: updatedDrafts,
            ...(savedDraft ?? {
              printQueue: [],
              ...buildWorkingStateFromLayout(stateBeforeLogin.layouts[stateBeforeLogin.activeLayoutIndex], stateBeforeLogin.activeLayoutIndex),
            }),
          };
        }
        set({
          isAuthenticated: true,
          userRole: role,
          currentUser: user,
          lastLoginTimestamp: Date.now(),
          currentView: role === 'admin' ? 'dashboard' : 'editor',
          lastUserIdentity: role === 'user' ? { cnpj: nc, username: user.username } : stateBeforeLogin.lastUserIdentity,
          editingQueueIndex: null,
          editingSavedPlaquinhaId: null,
          ...switchUpdate,
        } as any);
        ressincronizarModeloDaTela(get, set as any);
        if (role === 'user' && user.cnpj) {
          const nc = user.cnpj.replace(/[^\d]/g, '');
          set((state) => ({ allowedStores: state.allowedStores.map(s => s.cnpj.replace(/[^\d]/g, '') === nc ? { ...s, isOnline: true, lastAccess: new Date().toISOString(), lastUsername: user.username } : s) }));
          try {
            await apiPost(`/activity/${nc}`, { isOnline: true, lastAccess: new Date().toISOString(), lastUsername: user.username });
          } catch (err) {
            console.error('Error setting activity on login:', err);
          }
        }
        await get().loadLayout();
        await get().fetchProducts();
        await get().loadSavedPlaquinhas();
      },

      // ── logout ──────────────────────────────────────────────────────────────
      logout: async () => {
        const state = get();
        if (state.userRole === 'user' && state.currentUser?.cnpj) {
          try {
            const nc = state.currentUser.cnpj.replace(/[^\d]/g, '');
            set((s) => ({ allowedStores: s.allowedStores.map(store => store.cnpj?.replace(/[^\d]/g, '') === nc ? { ...store, isOnline: false } : store) }));
            await apiPost(`/activity/${nc}`, { isOnline: false, lastUsername: state.currentUser.username });
          } catch (error) {
            console.error('Error during logout activity update:', error);
          }
        }
        // Nao reseta printQueue/rascunho aqui: se a mesma loja logar de novo,
        // o login compara lastUserIdentity e mantem o que ela deixou.
        // Limpa o estado antes de fechar a sessão no servidor, senão o 401 de
        // algum pedido em andamento reabriria a sessão da loja sozinho.
        set({ isAuthenticated: false, userRole: null, currentUser: null });
        await sairDaSessao();
        set({ isAuthenticated: false, userRole: null, currentUser: null, lastLoginTimestamp: null, editingQueueIndex: null, editingSavedPlaquinhaId: null });
      },

      // Chamado no evento 'pagehide' (fechar aba/janela). fetch() normal não
      // tem garantia de completar nesse momento, então usa sendBeacon (fire-and-forget,
      // sobrevive ao unload da página) só para marcar isOnline:false no servidor.
      // O logout completo (limpar isAuthenticated) acontece no próximo acesso,
      // via o check de "fresh access" em App.tsx.
      notifyClosingOffline: () => {
        const state = get();
        if (state.userRole === 'user' && state.currentUser?.cnpj && typeof navigator !== 'undefined' && navigator.sendBeacon) {
          const nc = state.currentUser.cnpj.replace(/[^\d]/g, '');
          const blob = new Blob(
            [JSON.stringify({ isOnline: false, lastUsername: state.currentUser.username })],
            { type: 'application/json' }
          );
          navigator.sendBeacon(`${API_BASE}/activity/${nc}`, blob);
        }
      },
    }),
    {
      name: 'smartprice-storage',
      storage: armazenamentoPersist(),
      partialize: (state) => ({
        theme: state.theme,
        mostrarCodigoBarras: state.mostrarCodigoBarras,
        orientation: state.orientation,
        background: state.background,
        productImage1: state.productImage1,
        productImage2: state.productImage2,
        productImage3: state.productImage3,
        textElements1: state.textElements1,
        textElements2: state.textElements2,
        textElements3: state.textElements3,
        activeLayoutIndex: state.activeLayoutIndex,
        activeLayoutId: state.activeLayoutId,
        layouts: state.layouts,
        testLayouts: state.testLayouts,
        favoriteLayouts: state.favoriteLayouts,
        zoom: state.zoom,
        allowedStores: state.allowedStores,
        flags: state.flags,
        maxConcurrentStores: state.maxConcurrentStores,
        cnpjUserLimits: state.cnpjUserLimits,
        userGroups: state.userGroups,
        localizacoes: state.localizacoes,
        isAuthenticated: state.isAuthenticated,
        lastLoginTimestamp: state.lastLoginTimestamp,
        userRole: state.userRole,
        currentUser: state.currentUser,
        lastUserIdentity: state.lastUserIdentity,
        userDrafts: state.userDrafts,
        currentView: state.currentView,
        announcements: state.announcements,
        seenAnnouncements: state.seenAnnouncements,
        despesas: state.despesas,
        saldoEmConta: state.saldoEmConta,
        lancamentosSaldo: state.lancamentosSaldo,
        isSingleProduct: state.isSingleProduct,
        showSingleProductControl: state.showSingleProductControl,
        showOptionalTextControl: state.showOptionalTextControl,
        printQueue: state.printQueue,
        unreadSupportCount: state.unreadSupportCount,
        unreadPerUser: state.unreadPerUser,
        isChatEnabled: state.isChatEnabled,
      }),
    }
  )
);
