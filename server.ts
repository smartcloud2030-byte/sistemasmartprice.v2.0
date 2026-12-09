import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { createServer } from "http";
import { Server } from "socket.io";
import 'dotenv/config';
import galleryRouter from './src/gallery';
import paymentsRouter, { setPaymentsSocketServer } from './src/payments';
import notaFiscalRouter, { ensureNotaFiscalSchema, iniciarAgendadorDeNotas } from './src/notaFiscal';
import dominiosRouter, { ensureDominiosSchema } from './src/dominios';
import monitoringRouter, { ensureMonitoringSchema, startMonitoringJobs } from './src/monitoring';
import despesasViagemRouter, { ensureDespesasViagemSchema } from './src/despesasViagem';
import whatsappBotRouter, { ensureWhatsappSchema } from './src/whatsappBot';
import { ensureBucketRecibos } from './src/lib/recibos';
import apiRouter, { pool, setSocketServer } from './api';
import { decodificarSessao, lerCookie } from './src/lib/sessao';
import { acharLoja } from './src/lib/acessoLojas';

// ── Suporte / Chat: schema no Postgres local ──
// Observação: se a tabela já existir (criada por uma migration.sql antiga com
// colunas user_id/message), os ALTER TABLE abaixo apenas adicionam o que falta.
async function ensureChatSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS support_conversations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL,
      user_name TEXT,
      status TEXT DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS support_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id UUID REFERENCES support_conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_type TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`ALTER TABLE support_conversations ADD COLUMN IF NOT EXISTS bandeira TEXT;`);
  await pool.query(`ALTER TABLE support_messages ADD COLUMN IF NOT EXISTS attachment_url TEXT;`);
  await pool.query(`ALTER TABLE support_messages ADD COLUMN IF NOT EXISTS attachment_type TEXT;`);
  await pool.query(`ALTER TABLE support_messages ADD COLUMN IF NOT EXISTS read BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_support_conversations_user_id ON support_conversations(user_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_support_messages_conv_created ON support_messages(conversation_id, created_at);`);
}

// Ramo do produto (farmácia/varejo/ambos). O catálogo antigo vira farmácia.
async function ensureProductsRamo() {
  await pool.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS ramo TEXT NOT NULL DEFAULT 'farmacia';`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_products_ramo ON products(ramo);`);
}

const conversationIdCache = new Map<string, string>();

async function findOrCreateConversation(cnpj: string, username?: string, bandeira?: string) {
  const res = await pool.query(
    `INSERT INTO support_conversations (user_id, user_name, bandeira, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (user_id) DO UPDATE SET
       user_name = COALESCE(EXCLUDED.user_name, support_conversations.user_name),
       bandeira = COALESCE(EXCLUDED.bandeira, support_conversations.bandeira)
     RETURNING *`,
    [cnpj, username || null, bandeira || null]
  );
  conversationIdCache.set(cnpj, res.rows[0].id);
  return res.rows[0];
}

async function fetchMessages(conversationId: string) {
  const res = await pool.query(
    'SELECT * FROM support_messages WHERE conversation_id = $1 ORDER BY created_at ASC',
    [conversationId]
  );
  return res.rows.map(rowToMessage);
}

function rowToMessage(row: any) {
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    sender_id: row.sender_id,
    sender_name: row.sender_name,
    sender_type: row.sender_type,
    text: row.message,
    timestamp: row.created_at,
    read: row.read,
    attachment_url: row.attachment_url || undefined,
    attachment_type: row.attachment_type || undefined,
  };
}

async function fetchConversationsWithUnread() {
  // Toda loja que só faz login já ganha uma linha em support_conversations
  // (necessário pra ela conseguir receber seu próprio histórico, mesmo vazio).
  // Por isso o admin só deve ver as que realmente têm mensagem — senão a lista
  // mostraria todas as lojas do sistema, não só quem entrou em contato.
  const res = await pool.query(`
    SELECT c.id, c.user_id AS user_id, c.user_name, c.bandeira, c.updated_at,
      (SELECT COUNT(*) FROM support_messages m WHERE m.conversation_id = c.id AND m.sender_type = 'user' AND m.read = false)::int AS unread_count
    FROM support_conversations c
    WHERE EXISTS (SELECT 1 FROM support_messages m WHERE m.conversation_id = c.id)
    ORDER BY c.updated_at DESC
  `);
  return res.rows;
}

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    path: "/socket.io/",
    // Sem CORS: o app e o socket são do mesmo domínio. Conexão vinda de outro
    // site (Origin diferente) é recusada — senão uma página qualquer abria o
    // socket usando o cookie de sessão de quem estivesse logado.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (!origin) return callback(null, true);
      try {
        callback(null, new URL(origin).host === req.headers.host);
      } catch {
        callback(null, false);
      }
    },
    transports: ['polling', 'websocket'],
    maxHttpBufferSize: 2e6
  });
  setSocketServer(io);
  setPaymentsSocketServer(io);
  startMonitoringJobs(io);

  const PORT = parseInt(process.env.PORT || '3000', 10);

  // Cabeçalhos de segurança (equivalente ao básico do helmet, sem dependência)
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '50mb', verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));

  // ── Rotas da API (ANTES do static) ────────
  app.use('/gallery', galleryRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/notafiscal', notaFiscalRouter);
  app.use('/api/dominios', dominiosRouter);
  app.use('/api/monitoring', monitoringRouter);
  app.use('/api/despesas-viagem', despesasViagemRouter);
  app.use('/api/whatsapp', whatsappBotRouter);
  app.use('/api', apiRouter);

  await ensureChatSchema().catch(err => console.error('Erro ao preparar schema do chat:', err));
  await ensureProductsRamo().catch(err => console.error('Erro ao preparar ramo dos produtos:', err));
  await ensureNotaFiscalSchema().catch(err => console.error('Erro ao preparar schema de notas fiscais:', err));
  iniciarAgendadorDeNotas();
  await ensureDominiosSchema().catch(err => console.error('Erro ao preparar schema de domínios:', err));
  await ensureMonitoringSchema().catch(err => console.error('Erro ao preparar schema de monitoramento:', err));
  await ensureDespesasViagemSchema().catch(err => console.error('Erro ao preparar schema de despesas de viagem:', err));
  await ensureWhatsappSchema().catch(err => console.error('Erro ao preparar schema do WhatsApp:', err));
  await ensureBucketRecibos().catch(err => console.error('Erro ao preparar bucket de recibos:', err));

  io.on("connection", (socket) => {
    console.log("New socket connection attempt:", socket.id);

    // Sessão vencida não manda mais nada pelo socket (a checagem do
    // user:join sozinha deixava o socket aberto vivo depois de expirar).
    socket.use((_packet, next) => {
      const exp = socket.data.sessaoExp as number | undefined;
      if (exp && Date.now() > exp) {
        socket.emit('sessao:invalida');
        socket.disconnect(true);
        return;
      }
      next();
    });

    socket.on("error", (err) => {
      console.error("Socket error for", socket.id, ":", err);
    });

    socket.on("user:join", async (userData) => {
      if (!userData) return;
      // Quem é a pessoa vem do cookie de sessão (lido no handshake), não do
      // que o navegador manda — antes bastava mandar role: 'admin'.
      const sessao = decodificarSessao(lerCookie(socket.request.headers.cookie));
      if (!sessao) {
        socket.emit('sessao:invalida');
        return;
      }
      const role = sessao.papel === 'admin' ? 'admin' : 'user';
      const cnpj = role === 'admin' ? '' : String(sessao.cnpj || '');
      const username = String(userData.username || sessao.usuario || 'Usuário').slice(0, 80);
      const bandeira = userData.bandeira ? String(userData.bandeira).slice(0, 80) : undefined;
      if (role === 'user') {
        const loja = await acharLoja(cnpj).catch(() => null);
        if (!loja || loja.isSuspended) return;
      }

      socket.data.sessaoExp = sessao.exp;
      socket.data.cnpj = cnpj;
      socket.data.username = username;
      socket.data.role = role;

      // Sala por CNPJ — usada pelo webhook de pagamento (src/payments.ts) pra
      // liberar o acesso em tempo real assim que o pagamento é confirmado.
      if (cnpj) socket.join(`cnpj_${cnpj}`);

      try {
        if (role === 'admin') {
          socket.join('admin_room');
          const conversations = await fetchConversationsWithUnread();
          socket.emit('conversation:list', { conversations });
        } else {
          if (!cnpj) return;
          const conv = await findOrCreateConversation(cnpj, username, bandeira);
          socket.join(`conv_${conv.id}`);
          const messages = await fetchMessages(conv.id);
          socket.emit('message:history', { conversationId: conv.id, cnpj, messages });
        }
      } catch (err) {
        console.error('[CHAT] Erro no user:join:', err);
      }
    });

    socket.on("conversation:open", async (data) => {
      if (socket.data.role !== 'admin') return;
      const cnpj = String(data?.cnpj || '').replace(/[^\d]/g, '');
      if (!cnpj) return;
      try {
        const conv = await findOrCreateConversation(cnpj);
        const messages = await fetchMessages(conv.id);
        socket.emit('message:history', { conversationId: conv.id, cnpj, messages });
      } catch (err) {
        console.error('[CHAT] Erro no conversation:open:', err);
      }
    });

    socket.on("message:send", async (data) => {
      const senderRole = socket.data.role === 'admin' ? 'admin' : 'user';
      const targetCnpj = senderRole === 'admin'
        ? String(data?.cnpj || '').replace(/[^\d]/g, '')
        : String(socket.data.cnpj || '');
      const text = typeof data?.text === 'string' ? data.text.trim().slice(0, 5000) : '';
      // Anexo só pode ser arquivo enviado pela própria galeria (http/https),
      // nunca javascript:/data: — o link é aberto pelo outro lado do chat.
      const attachmentUrlBruta = data?.attachmentUrl ? String(data.attachmentUrl).slice(0, 1000) : null;
      const attachmentUrl = attachmentUrlBruta && /^(https?:\/\/|\/)/i.test(attachmentUrlBruta) ? attachmentUrlBruta : null;
      const attachmentType = data?.attachmentType ? String(data.attachmentType).slice(0, 40) : null;

      if (!targetCnpj || (!text && !attachmentUrl)) return;

      try {
        const conv = await findOrCreateConversation(targetCnpj);
        const senderId = senderRole === 'admin' ? 'admin' : targetCnpj;
        const senderName = socket.data.username || (senderRole === 'admin' ? 'Suporte' : 'Usuário');

        const inserted = await pool.query(
          `INSERT INTO support_messages (conversation_id, sender_id, sender_name, sender_type, message, attachment_url, attachment_type, read, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, false, now()) RETURNING *`,
          [conv.id, senderId, senderName, senderRole, text, attachmentUrl, attachmentType]
        );
        await pool.query('UPDATE support_conversations SET updated_at = now() WHERE id = $1', [conv.id]);

        const message = rowToMessage(inserted.rows[0]);

        io.to(`conv_${conv.id}`).emit('message:receive', { cnpj: targetCnpj, message });
        io.to('admin_room').emit('message:receive', { cnpj: targetCnpj, message });
      } catch (err) {
        console.error('[CHAT] Erro no message:send:', err);
      }
    });

    socket.on("message:read", async (data) => {
      const readerRole = socket.data.role === 'admin' ? 'admin' : 'user';
      const targetCnpj = readerRole === 'admin'
        ? String(data?.cnpj || '').replace(/[^\d]/g, '')
        : String(socket.data.cnpj || '');
      if (!targetCnpj) return;

      try {
        const conv = await findOrCreateConversation(targetCnpj);
        const otherType = readerRole === 'admin' ? 'user' : 'admin';
        await pool.query(
          `UPDATE support_messages SET read = true WHERE conversation_id = $1 AND sender_type = $2 AND read = false`,
          [conv.id, otherType]
        );
        io.to(`conv_${conv.id}`).emit('message:read_receipt', { cnpj: targetCnpj, readerType: readerRole });
        io.to('admin_room').emit('message:read_receipt', { cnpj: targetCnpj, readerType: readerRole });
      } catch (err) {
        console.error('[CHAT] Erro no message:read:', err);
      }
    });

    socket.on("message:clear", async (data) => {
      const requesterRole = socket.data.role === 'admin' ? 'admin' : 'user';
      const targetCnpj = requesterRole === 'admin'
        ? String(data?.cnpj || '').replace(/[^\d]/g, '')
        : String(socket.data.cnpj || '');
      if (!targetCnpj) return;

      try {
        const conv = await findOrCreateConversation(targetCnpj);
        await pool.query('DELETE FROM support_messages WHERE conversation_id = $1', [conv.id]);
        io.to(`conv_${conv.id}`).emit('message:cleared', { cnpj: targetCnpj });
        io.to('admin_room').emit('message:cleared', { cnpj: targetCnpj });
      } catch (err) {
        console.error('[CHAT] Erro no message:clear:', err);
      }
    });

    socket.on("typing:update", async (data) => {
      const role = socket.data.role === 'admin' ? 'admin' : 'user';
      const targetCnpj = role === 'admin'
        ? String(data?.cnpj || '').replace(/[^\d]/g, '')
        : String(socket.data.cnpj || '');
      const isTyping = !!data?.isTyping;
      if (!targetCnpj) return;

      const cachedId = conversationIdCache.get(targetCnpj);
      const convId = cachedId || (await findOrCreateConversation(targetCnpj)).id;

      io.to(`conv_${convId}`).emit('typing:update', { cnpj: targetCnpj, role, isTyping });
      io.to('admin_room').emit('typing:update', { cnpj: targetCnpj, role, isTyping });
    });

    // Desconectar/atualizar remotamente um CNPJ a partir do painel admin
    // (Gerenciar Usuários → Status de Acesso). Reaproveita a sala `cnpj_*`
    // já usada pelo webhook de pagamento pra falar com aquela sessão.
    socket.on("admin:force_logout", (data) => {
      if (socket.data.role !== 'admin') return;
      const cnpj = String(data?.cnpj || '').replace(/[^\d]/g, '');
      if (!cnpj) return;
      io.to(`cnpj_${cnpj}`).emit('session:force_logout');
    });

    socket.on("admin:force_reload", (data) => {
      if (socket.data.role !== 'admin') return;
      const cnpj = String(data?.cnpj || '').replace(/[^\d]/g, '');
      if (!cnpj) return;
      io.to(`cnpj_${cnpj}`).emit('session:force_reload');
    });

    socket.on("disconnect", () => {});
  });

  // ── Frontend ───────────────────────────────
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // index.html sempre revalida (senão, depois de um deploy, o navegador abre
    // a página antiga apontando pra arquivos /assets/ que já não existem →
    // tela branca). /assets/ tem hash no nome, pode ficar em cache à vontade.
    app.use(express.static(path.join(process.cwd(), "dist"), {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith("index.html")) res.setHeader("Cache-Control", "no-cache");
        else if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      },
    }));
    // Arquivo de /assets/ que não existe → 404 de verdade, não o index.html
    // (HTML no lugar de JS o navegador recusa em silêncio → tela branca).
    app.get(/^\/assets\//, (_req, res) => { res.status(404).end(); });
    // SPA fallback — exclui rotas da API
    app.get(/^(?!\/api|\/gallery|\/socket\.io).*/, (req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(process.cwd(), "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
