import express from 'express';
import 'dotenv/config';
import path from 'path';
import fs from 'fs';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import {
  getDatabase,
  getAllCompanies,
  saveOrUpdateCompany,
  deleteCompany,
  getAllInventory,
  saveOrUpdateInventoryItem,
  bulkSaveOrUpdateInventoryItems,
  deleteInventoryItemBySku,
  deleteMultipleInventoryItems,
  resyncInventoryFromInvoices,
  getAllInvoices,
  deleteInvoiceById,
  clearInvoices,
  clearCompanyData,
  clearAllInventoryAndInvoices,
  addInvoiceAndUpdateStock,
  getGmailConfig,
  saveGmailConfig,
  getAllEmailLogs,
  addEmailLog,
  exportBackupJson,
  restoreBackupJson,
  DB_FILE_PATH,
  saveDatabase,
} from './src/db/sqliteServer.js';
import { Company, InventoryItem, Invoice, EmailLog } from './src/types.js';
import { parseInvoiceXml } from './src/utils/xmlParser.js';

type AppRole = 'admin' | 'user';
type AppUser = { id: string; username: string; role: AppRole; createdAt: string };
const authSessions = new Map<string, { userId: string; expiresAt: number }>();
const authCookieName = 'taxvault_session';

function getUserByUsername(db: any, username: string): any | null {
  const stmt = db.prepare('SELECT id, username, passwordHash, passwordSalt, role, createdAt FROM app_users WHERE username = ? COLLATE NOCASE');
  stmt.bind([username]);
  const user = stmt.step() ? stmt.getAsObject() : null;
  stmt.free();
  return user;
}

function getUserById(db: any, id: string): AppUser | null {
  const stmt = db.prepare('SELECT id, username, role, createdAt FROM app_users WHERE id = ?');
  stmt.bind([id]);
  const row = stmt.step() ? stmt.getAsObject() as Record<string, any> : null;
  stmt.free();
  return row ? { id: String(row.id), username: String(row.username), role: row.role as AppRole, createdAt: String(row.createdAt) } : null;
}

function getPublicUsers(db: any): AppUser[] {
  const result = db.exec('SELECT id, username, role, createdAt FROM app_users ORDER BY createdAt ASC');
  if (!result.length) return [];
  return result[0].values.map((row: any[]) => ({
    id: String(row[0]), username: String(row[1]), role: row[2] as AppRole, createdAt: String(row[3]),
  }));
}

function countAppUsers(db: any): number {
  const result = db.exec('SELECT COUNT(*) FROM app_users');
  return Number(result?.[0]?.values?.[0]?.[0] || 0);
}

function getRequestCookie(req: express.Request, name: string): string {
  const cookies = (req.headers.cookie || '').split(';');
  const entry = cookies.map((value) => value.trim()).find((value) => value.startsWith(`${name}=`));
  if (!entry) return '';
  try { return decodeURIComponent(entry.slice(name.length + 1)); } catch { return ''; }
}

function issueSession(res: express.Response, user: AppUser) {
  const token = randomBytes(32).toString('hex');
  authSessions.set(token, { userId: user.id, expiresAt: Date.now() + 12 * 60 * 60 * 1000 });
  const secure = process.env.NODE_ENV === 'production' && process.env.TAXVAULT_DESKTOP !== '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${authCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}`);
}

function getSessionUser(req: express.Request, db: any): AppUser | null {
  const token = getRequestCookie(req, authCookieName);
  const session = authSessions.get(token);
  if (!token || !session) return null;
  if (session.expiresAt <= Date.now()) {
    authSessions.delete(token);
    return null;
  }
  return getUserById(db, session.userId);
}

const requireAdmin: express.RequestHandler = (_req, res, next) => {
  if (res.locals.authUser?.role !== 'admin') {
    return res.status(403).json({ error: 'Chỉ tài khoản Admin được phép thực hiện thao tác này.' });
  }
  next();
};

let aiClient: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey) return null;
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

async function startServer() {
  const app = express();
  const PORT = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
  const HOST = process.env.HOST || '0.0.0.0';
  let httpServer: ReturnType<typeof app.listen> | null = null;
  const isProduction = process.env.NODE_ENV === 'production';
  const isDesktopHost = process.env.TAXVAULT_DESKTOP === '1';
  const adminUsername = process.env.ADMIN_USERNAME || '';
  const adminPassword = process.env.ADMIN_PASSWORD || '';

  app.set('trust proxy', 1);
  app.get('/healthz', (_req, res) => res.status(200).send('ok'));

  if (isProduction && !isDesktopHost && (!adminUsername || adminPassword.length < 16)) {
    throw new Error('Production requires ADMIN_USERNAME and an ADMIN_PASSWORD of at least 16 characters.');
  }

  // A single-user gate protects the app and every data-changing API in remote deployments.
  app.use((req, res, next) => {
    if (isDesktopHost) {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const origin = req.get('origin');
        const host = req.get('host');
        const address = httpServer?.address();
        const expectedHost = address && typeof address !== 'string'
          ? `127.0.0.1:${address.port}`
          : '';
        if (!origin || !host || !expectedHost || host !== expectedHost || origin !== `http://${expectedHost}`) {
          return res.status(403).send('Yêu cầu không cùng nguồn.');
        }
      }
      return next();
    }
    if (!isProduction) return next();

    const authorization = req.headers.authorization || '';
    const encoded = authorization.startsWith('Basic ') ? authorization.slice(6) : '';
    let providedUsername = '';
    let providedPassword = '';
    try {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const separator = decoded.indexOf(':');
      if (separator >= 0) {
        providedUsername = decoded.slice(0, separator);
        providedPassword = decoded.slice(separator + 1);
      }
    } catch {
      // Invalid credentials receive the same response as missing credentials.
    }

    const usernameMatches = secretsMatch(providedUsername, adminUsername);
    const passwordMatches = secretsMatch(providedPassword, adminPassword);

    if (!usernameMatches || !passwordMatches) {
      res.setHeader('WWW-Authenticate', 'Basic realm="QLKHOVATFIX", charset="UTF-8"');
      return res.status(401).send('Vui lòng đăng nhập để sử dụng ứng dụng.');
    }

    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.get('origin');
      const host = req.get('host');
      if (!origin || !host) return res.status(403).send('Yêu cầu không hợp lệ.');
      try {
        const parsedOrigin = new URL(origin);
        if (parsedOrigin.protocol !== 'https:' || parsedOrigin.host !== host) {
          return res.status(403).send('Yêu cầu không cùng nguồn.');
        }
      } catch {
        return res.status(403).send('Yêu cầu không hợp lệ.');
      }
    }

    next();
  });

  app.use(express.json({ limit: '10mb' }));

  // Initialize SQLite database (vat_database.db)
  const db = await getDatabase();
  console.log('SQLite Database (vat_database.db) initialized successfully.');

  // First-run setup and sign-in routes stay public; all other API routes require a session.
  app.get('/api/auth/status', (req, res) => {
    res.json({ needsSetup: countAppUsers(db) === 0, user: getSessionUser(req, db) });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (countAppUsers(db) > 0) return res.status(409).json({ error: 'Tài khoản Admin đã được tạo.' });
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      return res.status(400).json({ error: 'Tên đăng nhập cần từ 3 đến 32 ký tự, gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.' });
    }
    if (password.length < 8) return res.status(400).json({ error: 'Mật khẩu cần có ít nhất 8 ký tự.' });
    const salt = randomBytes(16).toString('hex');
    const user: AppUser = { id: `user-${randomBytes(12).toString('hex')}`, username, role: 'admin', createdAt: new Date().toISOString() };
    try {
      db.run('INSERT INTO app_users (id, username, passwordHash, passwordSalt, role, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
        user.id, user.username, scryptSync(password, salt, 64).toString('hex'), salt, user.role, user.createdAt,
      ]);
      saveDatabase(db);
      issueSession(res, user);
      res.status(201).json({ user });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Không thể tạo tài khoản Admin.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const stored = getUserByUsername(db, username);
    if (!stored) return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu chưa đúng.' });
    const expected = Buffer.from(String(stored.passwordHash), 'hex');
    const actual = scryptSync(password, String(stored.passwordSalt), 64);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu chưa đúng.' });
    }
    const user = getUserById(db, String(stored.id))!;
    issueSession(res, user);
    res.json({ user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = getRequestCookie(req, authCookieName);
    if (token) authSessions.delete(token);
    res.setHeader('Set-Cookie', `${authCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    res.json({ success: true });
  });

  app.use('/api', (req, res, next) => {
    if (['/auth/status', '/auth/setup', '/auth/login', '/auth/logout'].includes(req.path)) return next();
    const user = getSessionUser(req, db);
    if (!user) return res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
    res.locals.authUser = user;
    next();
  });

  app.get('/api/auth/users', requireAdmin, (_req, res) => res.json(getPublicUsers(db)));
  app.post('/api/auth/users', requireAdmin, (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      return res.status(400).json({ error: 'Tên đăng nhập cần từ 3 đến 32 ký tự, gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.' });
    }
    if (password.length < 8) return res.status(400).json({ error: 'Mật khẩu cần có ít nhất 8 ký tự.' });
    const salt = randomBytes(16).toString('hex');
    const role: AppRole = req.body?.role === 'admin' ? 'admin' : 'user';
    const user: AppUser = { id: `user-${randomBytes(12).toString('hex')}`, username, role, createdAt: new Date().toISOString() };
    try {
      db.run('INSERT INTO app_users (id, username, passwordHash, passwordSalt, role, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
        user.id, user.username, scryptSync(password, salt, 64).toString('hex'), salt, user.role, user.createdAt,
      ]);
      saveDatabase(db);
      res.status(201).json({ user, users: getPublicUsers(db) });
    } catch (err: any) {
      const duplicate = String(err.message || '').toLowerCase().includes('unique');
      res.status(duplicate ? 409 : 500).json({ error: duplicate ? 'Tên đăng nhập này đã được sử dụng.' : 'Không thể tạo tài khoản User.' });
    }
  });
  app.delete('/api/auth/users/:id', requireAdmin, (req, res) => {
    const target = getUserById(db, req.params.id);
    if (!target) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    if (target.role === 'admin') {
      if (target.id === res.locals.authUser.id) return res.status(400).json({ error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
      const adminCount = Number(db.exec("SELECT COUNT(*) FROM app_users WHERE role = 'admin'")?.[0]?.values?.[0]?.[0] || 0);
      if (adminCount <= 1) return res.status(400).json({ error: 'Cần giữ lại ít nhất một tài khoản Admin.' });
    }
    db.run('DELETE FROM app_users WHERE id = ?', [target.id]);
    for (const [token, session] of authSessions) if (session.userId === target.id) authSessions.delete(token);
    saveDatabase(db);
    res.json({ success: true, users: getPublicUsers(db) });
  });

  // ==========================================
  // API ROUTES
  // ==========================================

  // 0. Company Routes
  app.get('/api/companies', (req, res) => {
    try {
      const companies = getAllCompanies(db);
      res.json(companies);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/companies', (req, res) => {
    try {
      const company: Company = req.body;
      const updated = saveOrUpdateCompany(db, company);
      res.json({ success: true, company, companies: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/companies/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      const updated = deleteCompany(db, id);
      res.json({ success: true, id, companies: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 1. Inventory Routes
  const handleResync = (req: express.Request, res: express.Response) => {
    try {
      const companyId = (req.query.company_id || req.query.companyId || req.body?.company_id || req.body?.companyId) as string | undefined;
      const resyncedInventory = resyncInventoryFromInvoices(db, companyId);
      res.json(resyncedInventory);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  };

  app.post('/api/inventory/resync', handleResync);
  app.get('/api/inventory/resync', handleResync);
  app.post('/api/resync-inventory', handleResync);
  app.get('/api/resync-inventory', handleResync);

  app.post('/api/inventory/bulk-delete', requireAdmin, (req, res) => {
    try {
      const { skus, companyId } = req.body;
      deleteMultipleInventoryItems(db, skus, companyId);
      const updated = getAllInventory(db, companyId);
      res.json({ success: true, count: skus.length, inventory: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/inventory/import-excel', requireAdmin, (req, res) => {
    try {
      const { items } = req.body as { items?: unknown };
      if (!Array.isArray(items) || items.length === 0 || items.length > 5000) {
        return res.status(400).json({ error: 'Danh sách nhập Excel không hợp lệ (tối đa 5.000 mặt hàng).' });
      }
      const validItems = items.every((item: any) =>
        item && typeof item.sku === 'string' && item.sku.trim() &&
        typeof item.name === 'string' && item.name.trim() &&
        typeof item.unit === 'string' && item.unit.trim() &&
        typeof item.companyId === 'string' && item.companyId.trim() &&
        ['totalInbound', 'totalOutbound', 'currentStock', 'minStockThreshold', 'averageCost'].every((key) => Number.isFinite(Number(item[key])))
      );
      if (!validItems) return res.status(400).json({ error: 'Một hoặc nhiều dòng thiếu mã/tên/đơn vị tính hoặc có số liệu không hợp lệ.' });
      const companyIds = new Set((items as any[]).map((item) => item.companyId));
      if (companyIds.size !== 1) return res.status(400).json({ error: 'Một lần nhập chỉ được áp dụng cho một công ty.' });
      bulkSaveOrUpdateInventoryItems(db, items as InventoryItem[]);
      const companyId = String((items[0] as any).companyId);
      res.json({ success: true, imported: items.length, inventory: getAllInventory(db, companyId) });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Không thể lưu dữ liệu Excel.' });
    }
  });

  app.get('/api/inventory', (req, res) => {
    try {
      const companyId = req.query.companyId as string | undefined;
      const items = getAllInventory(db, companyId);
      res.json(items);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/inventory', (req, res) => {
    try {
      const item = req.body;
      saveOrUpdateInventoryItem(db, item);
      const updated = getAllInventory(db, item.companyId);
      res.json({ success: true, item, inventory: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/inventory/:sku', requireAdmin, (req, res) => {
    try {
      const { sku } = req.params;
      const companyId = req.query.companyId as string | undefined;
      deleteInventoryItemBySku(db, sku, companyId);
      const updated = getAllInventory(db, companyId);
      res.json({ success: true, sku, inventory: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Invoice Routes
  app.get('/api/invoices', (req, res) => {
    try {
      const companyId = req.query.companyId as string | undefined;
      const invoices = getAllInvoices(db, companyId);
      res.json(invoices);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/invoices', (req, res) => {
    try {
      const invoice: Invoice = req.body;
      addInvoiceAndUpdateStock(db, invoice);
      const updatedInvoices = getAllInvoices(db, invoice.companyId);
      const updatedInventory = getAllInventory(db, invoice.companyId);
      res.json({ success: true, invoice, invoices: updatedInvoices, inventory: updatedInventory });
    } catch (err: any) {
      const isDup = err.message && err.message.includes('đã tồn tại trong kho');
      res.status(isDup ? 400 : 500).json({ error: err.message, isDuplicate: Boolean(isDup) });
    }
  });

  app.delete('/api/invoices/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      const companyId = (req.query.company_id || req.query.companyId) as string | undefined;
      const result = deleteInvoiceById(db, id, companyId);
      res.json({ success: true, id, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/invoices', requireAdmin, (req, res) => {
    try {
      const companyId = (req.query.company_id || req.query.companyId) as string | undefined;
      const result = clearInvoices(db, companyId);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.all('/api/clear-company-data', requireAdmin, (req, res) => {
    try {
      const companyId = (req.query.company_id || req.query.companyId || req.body?.company_id || req.body?.companyId) as string | undefined;
      const result = clearCompanyData(db, companyId);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/clear-all', requireAdmin, (req, res) => {
    try {
      const companyId = (req.query.company_id || req.query.companyId || req.body?.company_id || req.body?.companyId) as string | undefined;
      const result = clearCompanyData(db, companyId);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/clear-all', requireAdmin, (req, res) => {
    try {
      const companyId = (req.query.company_id || req.query.companyId) as string | undefined;
      const result = clearCompanyData(db, companyId);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Gmail Config Routes
  app.get('/api/gmail-config', (req, res) => {
    try {
      const config = getGmailConfig(db);
      res.json(config);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/gmail-config', (req, res) => {
    try {
      const config = req.body;
      saveGmailConfig(db, config);
      const updated = getGmailConfig(db);
      res.json({ success: true, config: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Email Log Routes
  app.get('/api/email-logs', (req, res) => {
    try {
      const logs = getAllEmailLogs(db);
      res.json(logs);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/email-logs', (req, res) => {
    try {
      const log: EmailLog = req.body;
      addEmailLog(db, log);
      const updated = getAllEmailLogs(db);
      res.json({ success: true, logs: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4a. AI Data Analyst Chat Route
  app.post('/api/ai-chat', async (req, res) => {
    try {
      const { message, companyId, history, inventoryData, invoiceData } = req.body;
      if (!message || typeof message !== 'string') {
        return res.status(400).json({ error: 'Message is required' });
      }

      const activeCompanyId = companyId || 'comp-1';
      const companies = getAllCompanies(db);
      const currentCompany = companies.find((c) => c.id === activeCompanyId) || companies[0] || { name: 'Công ty TaxVault', taxCode: '0101234567' };

      let inventory = getAllInventory(db, activeCompanyId);
      if ((!inventory || inventory.length === 0) && Array.isArray(inventoryData) && inventoryData.length > 0) {
        inventory = inventoryData;
      }

      let invoices = getAllInvoices(db, activeCompanyId);
      if ((!invoices || invoices.length === 0) && Array.isArray(invoiceData) && invoiceData.length > 0) {
        invoices = invoiceData;
      }

      const totalInventoryVal = inventory.reduce((sum, item) => sum + (item.currentStock || 0) * (item.averageCost || 0), 0);
      const lowStockItems = inventory.filter((item) => (item.currentStock || 0) <= (item.minStockThreshold ?? 5));

      const inboundInvoices = invoices.filter((i) => i.type === 'INBOUND');
      const outboundInvoices = invoices.filter((i) => i.type === 'OUTBOUND');

      const totalInboundVat = inboundInvoices.reduce((sum, i) => sum + (i.vatAmount || 0), 0);
      const totalOutboundVat = outboundInvoices.reduce((sum, i) => sum + (i.vatAmount || 0), 0);
      const totalInboundWithTax = inboundInvoices.reduce((sum, i) => sum + (i.totalWithTax || 0), 0);
      const totalOutboundWithTax = outboundInvoices.reduce((sum, i) => sum + (i.totalWithTax || 0), 0);

      const highestValInvoice = invoices.length > 0 ? [...invoices].sort((a, b) => (b.totalWithTax || 0) - (a.totalWithTax || 0))[0] : null;

      const dynamicContextJSON = JSON.stringify({
        companyName: currentCompany.name,
        taxCode: currentCompany.taxCode,
        inventory: {
          totalProductsCount: inventory.length,
          totalInventoryValueVND: totalInventoryVal,
          lowStockCount: lowStockItems.length,
          lowStockList: lowStockItems.map((i) => ({ sku: i.sku, name: i.name, stock: i.currentStock, unit: i.unit, minStockThreshold: i.minStockThreshold ?? 5 })),
          allProductsList: inventory.map((i) => ({ sku: i.sku, name: i.name, stock: i.currentStock, unit: i.unit, cost: i.averageCost, totalVal: (i.currentStock || 0) * (i.averageCost || 0) })),
        },
        invoices: {
          totalInvoicesCount: invoices.length,
          inboundCount: inboundInvoices.length,
          outboundCount: outboundInvoices.length,
          totalInboundVATVND: totalInboundVat,
          totalOutboundVATVND: totalOutboundVat,
          totalInboundAmountVND: totalInboundWithTax,
          totalOutboundAmountVND: totalOutboundWithTax,
          highestInvoice: highestValInvoice
            ? {
                invoiceNumber: highestValInvoice.invoiceNumber,
                symbol: highestValInvoice.symbol,
                type: highestValInvoice.type === 'INBOUND' ? 'Mua vào' : 'Bán ra',
                partnerName: highestValInvoice.partnerName,
                partnerTaxCode: highestValInvoice.partnerTaxCode,
                totalWithTax: highestValInvoice.totalWithTax,
                vatAmount: highestValInvoice.vatAmount,
                date: highestValInvoice.date,
              }
            : null,
          recentList: invoices.slice(0, 20).map((inv) => ({
            number: inv.invoiceNumber,
            symbol: inv.symbol,
            date: inv.date,
            type: inv.type === 'INBOUND' ? 'Mua vào' : 'Bán ra',
            partner: inv.partnerName,
            partnerTaxCode: inv.partnerTaxCode,
            vat: inv.vatAmount,
            totalWithTax: inv.totalWithTax,
          })),
        },
      }, null, 2);

      const SYSTEM_PROMPT = `Bạn là Trợ lý Kế toán Phân tích Dữ liệu của phần mềm TaxVault Pro. Nhiệm vụ DUY NHẤT của bạn là phân tích, tính toán, và tóm tắt thông tin dựa trên dữ liệu hóa đơn và tồn kho được cung cấp. KHÔNG trả lời các câu hỏi ngoài lề hoặc kiến thức chung. Hãy trả lời ngắn gọn, trực diện bằng tiếng Việt chuyên ngành kế toán, sử dụng gạch đầu dòng để làm nổi bật các con số quan trọng.`;

      const promptWithContext = `DỮ LIỆU CSDL SQLITE THỜI GIAN THỰC CỦA CÔNG TY (${currentCompany.name} - MST: ${currentCompany.taxCode}):
\`\`\`json
${dynamicContextJSON}
\`\`\`

CÂU HỎI CỦA KẾ TOÁN/NGƯỜI DÙNG:
${message}`;

      const ai = getGenAI();
      if (ai) {
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-3.6-flash',
            contents: promptWithContext,
            config: {
              systemInstruction: SYSTEM_PROMPT,
            },
          });

          if (response && response.text) {
            return res.json({ reply: response.text });
          }
        } catch (geminiError: any) {
          console.error('Gemini API call failed, using intelligent fallback:', geminiError.message);
        }
      }

      // Smart Fallback if Gemini key is missing or call fails
      let fallbackReply = '';
      const msgLower = message.toLowerCase();

      if (msgLower.includes('tóm tắt tồn kho') || msgLower.includes('tồn kho')) {
        fallbackReply = `📊 **Tóm Tắt Tồn Kho Hiện Tại (${currentCompany.name}):**\n\n` +
          `• **Tổng số mặt hàng phân loại:** ${inventory.length} sản phẩm\n` +
          `• **Tổng giá trị tồn kho VAT:** ${totalInventoryVal.toLocaleString('vi-VN')} VNĐ\n` +
          `• **Mặt hàng cần chú ý (sắp hết/hết):** ${lowStockItems.length} sản phẩm\n` +
          (lowStockItems.length > 0
            ? `• **Danh sách sắp hết:** ` + lowStockItems.map((i) => `${i.name} (còn ${i.currentStock} ${i.unit})`).join(', ')
            : `• **Trạng thái kho:** Tất cả mặt hàng đều duy trì mức tồn kho an toàn!`);
      } else if (msgLower.includes('cao nhất') || msgLower.includes('giá trị cao')) {
        if (highestValInvoice) {
          fallbackReply = `🔝 **Hóa Đơn Có Giá Trị Cao Nhất:**\n\n` +
            `• **Số hóa đơn:** ${highestValInvoice.invoiceNumber} (Mẫu/Ký hiệu: ${highestValInvoice.symbol})\n` +
            `• **Phân loại:** ${highestValInvoice.type === 'INBOUND' ? 'Mua vào (Đầu vào)' : 'Bán ra (Đầu ra)'}\n` +
            `• **Đối tác:** ${highestValInvoice.partnerName} (MST: ${highestValInvoice.partnerTaxCode || 'N/A'})\n` +
            `• **Ngày chứng từ:** ${highestValInvoice.date}\n` +
            `• **Tiền thuế VAT:** ${(highestValInvoice.vatAmount || 0).toLocaleString('vi-VN')} VNĐ\n` +
            `• **Tổng thanh toán:** ${(highestValInvoice.totalWithTax || 0).toLocaleString('vi-VN')} VNĐ`;
        } else {
          fallbackReply = `Hệ thống chưa ghi nhận hóa đơn nào trong CSDL của ${currentCompany.name}.`;
        }
      } else if (msgLower.includes('sắp hết') || msgLower.includes('cảnh báo')) {
        if (lowStockItems.length > 0) {
          fallbackReply = `⚠️ **Cảnh Báo Mặt Hàng Sắp Hết Tồn Kho (${lowStockItems.length} SP):**\n\n` +
            lowStockItems.map((i) => `• **${i.name}** (Mã SKU: ${i.sku}): Còn **${i.currentStock} ${i.unit}** (Ngưỡng tối thiểu: ${i.minStockThreshold ?? 5} ${i.unit})`).join('\n');
        } else {
          fallbackReply = `✅ Tất cả ${inventory.length} sản phẩm trong kho của ${currentCompany.name} đều có số lượng an toàn vượt mức tối thiểu!`;
        }
      } else if (msgLower.includes('vat') || msgLower.includes('thuế')) {
        fallbackReply = `💰 **Tổng Quan Thuế VAT (${currentCompany.name}):**\n\n` +
          `• **Tổng VAT Hóa Đơn Mua Vào (${inboundInvoices.length} HD):** ${totalInboundVat.toLocaleString('vi-VN')} VNĐ (Tổng tiền: ${totalInboundWithTax.toLocaleString('vi-VN')} VNĐ)\n` +
          `• **Tổng VAT Hóa Đơn Bán Ra (${outboundInvoices.length} HD):** ${totalOutboundVat.toLocaleString('vi-VN')} VNĐ (Tổng tiền: ${totalOutboundWithTax.toLocaleString('vi-VN')} VNĐ)\n` +
          `• **Chênh lệch VAT (Đầu ra - Đầu vào):** ${(totalOutboundVat - totalInboundVat).toLocaleString('vi-VN')} VNĐ`;
      } else {
        fallbackReply = `🤖 **Trợ Lý TaxVault Pro Phân Tích Dữ Liệu (${currentCompany.name}):**\n\n` +
          `• **Tổng số sản phẩm trong kho:** ${inventory.length} mặt hàng (Tổng giá trị: ${totalInventoryVal.toLocaleString('vi-VN')} VNĐ)\n` +
          `• **Tổng số chứng từ hóa đơn:** ${invoices.length} hóa đơn\n` +
          `• **Tổng VAT mua vào:** ${totalInboundVat.toLocaleString('vi-VN')} VNĐ\n` +
          `• **Cảnh báo kho:** ${lowStockItems.length} sản phẩm chạm ngưỡng tối thiểu.\n\n` +
          `Bạn có thể chọn nút gợi ý nhanh ở trên để truy vấn chi tiết!`;
      }

      return res.json({ reply: fallbackReply });
    } catch (err: any) {
      console.error('Error in /api/ai-chat:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // 4b. Backup & Restore CSDL Routes
  app.get('/api/backup/download', (req, res) => {
    try {
      const dbPath = DB_FILE_PATH;
      if (fs.existsSync(dbPath)) {
        res.download(dbPath, 'vat_database.db');
      } else {
        res.status(404).json({ error: 'File vat_database.db không tồn tại.' });
      }
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/backup/json', (req, res) => {
    try {
      const backup = exportBackupJson(db);
      res.json(backup);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/backup/restore', requireAdmin, (req, res) => {
    try {
      const backupData = req.body;
      restoreBackupJson(db, backupData);
      const companies = getAllCompanies(db);
      const inventory = getAllInventory(db);
      const invoices = getAllInvoices(db);
      const gmailConfig = getGmailConfig(db);
      const emailLogs = getAllEmailLogs(db);
      res.json({
        success: true,
        message: 'Khôi phục cơ sở dữ liệu SQLite (vat_database.db) thành công!',
        companies,
        inventory,
        invoices,
        gmailConfig,
        emailLogs,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Scan real mailbox attachments. Only structured XML invoices are imported;
  // unreadable files, PDFs, duplicate invoices and invoices for another company
  // are reported without inventing invoice data.
  app.post('/api/scan-gmail', requireAdmin, async (req, res) => {
    const config = getGmailConfig(db);
    const companyId = String(req.body?.companyId || 'comp-1');
    const company = getAllCompanies(db).find((item) => item.id === companyId);
    if (!company) return res.status(400).json({ error: 'Không tìm thấy công ty đang chọn để đối chiếu hóa đơn.' });
    if (!config.email?.trim() || !config.appPassword?.trim()) {
      return res.status(400).json({ error: 'Hãy lưu địa chỉ Gmail và App Password trước khi quét.' });
    }
    if (!company.taxCode?.trim()) {
      return res.status(400).json({ error: `Công ty “${company.name}” chưa có mã số thuế; hãy bổ sung để phân biệt hóa đơn mua vào và bán ra.` });
    }

    const client = new ImapFlow({
      host: config.imapHost || 'imap.gmail.com',
      port: Number(config.imapPort) || 993,
      secure: (Number(config.imapPort) || 993) === 993,
      auth: { user: config.email.trim(), pass: config.appPassword },
      logger: false,
      socketTimeout: 30_000,
      greetingTimeout: 15_000,
    });
    client.on('error', (error) => console.error('Gmail IMAP error:', error.message));

    const now = new Date();
    const timestamp = now.toISOString().replace('T', ' ').slice(0, 19);
    const normalizedTaxCode = (value: string) => (value || '').replace(/\D/g, '');
    let addedInvoices = 0;
    let skippedInvoices = 0;
    let failedAttachments = 0;
    let scannedMessages = 0;
    let mailboxLock: { release: () => void } | undefined;

    try {
      await client.connect();
      const mailboxes = await client.list();
      const allMail = mailboxes.find((box) => /\\all$/i.test(box.specialUse || '') || /(?:all mail|mọi thư)/i.test(box.path));
      const mailboxPath = allMail?.path || 'INBOX';
      mailboxLock = await client.getMailboxLock(mailboxPath);

      let uids: number[] = [];
      if (/gmail\.com$/i.test(config.imapHost || 'imap.gmail.com')) {
        try {
          const searchResult = await client.search({ gmraw: 'has:attachment' }, { uid: true });
          uids = Array.isArray(searchResult) ? searchResult : [];
        } catch {
          // Non-Gmail IMAP servers do not implement Gmail's X-GM-RAW extension.
          const searchResult = await client.search({ all: true }, { uid: true });
          uids = Array.isArray(searchResult) ? searchResult : [];
        }
      } else {
        const searchResult = await client.search({ all: true }, { uid: true });
        uids = Array.isArray(searchResult) ? searchResult : [];
      }

      const loggedSuccessIds = new Set(getAllEmailLogs(db).filter((entry) => entry.status === 'SUCCESS').map((entry) => entry.id));
      const companyTaxCode = normalizedTaxCode(company.taxCode);
      for (const uid of uids) {
        const message = await client.fetchOne(uid, { uid: true, source: true, envelope: true, internalDate: true }, { uid: true });
        if (!message || !message.source) continue;
        let parsedMail;
        try {
          parsedMail = await simpleParser(message.source);
        } catch (error: any) {
          const messageKey = message.envelope?.messageId || `${mailboxPath}:${message.uid || uid}`;
          const logId = `gmail-${createHash('sha256').update(`${companyId}:${config.email.toLowerCase()}:${messageKey}`).digest('hex')}`;
          addEmailLog(db, {
            id: logId,
            timestamp,
            sender: message.envelope?.from?.map((entry) => entry.address).filter(Boolean).join(', ') || config.email,
            subject: message.envelope?.subject || '(Không đọc được tiêu đề thư)',
            hasAttachment: true,
            attachmentName: '',
            status: 'ERROR',
            parsedItemCount: 0,
          });
          failedAttachments += 1;
          continue;
        }
        const invoiceAttachments = parsedMail.attachments.filter((attachment) => {
          const filename = (attachment.filename || '').toLowerCase();
          return filename.endsWith('.xml') || filename.endsWith('.pdf') || /(?:text|application)\/(?:xml|pdf)/i.test(attachment.contentType || '');
        });
        if (invoiceAttachments.length === 0) continue;
        scannedMessages += 1;

        const messageKey = parsedMail.messageId || `${mailboxPath}:${message.uid || uid}`;
        const logId = `gmail-${createHash('sha256').update(`${companyId}:${config.email.toLowerCase()}:${messageKey}`).digest('hex')}`;
        if (loggedSuccessIds.has(logId)) continue;

        const sender = parsedMail.from?.text || message.envelope?.from?.map((entry) => entry.address).filter(Boolean).join(', ') || config.email;
        const subject = parsedMail.subject || message.envelope?.subject || '(Không có tiêu đề)';
        const attachments = invoiceAttachments.filter((attachment) => {
          const filename = (attachment.filename || '').toLowerCase();
          return filename.endsWith('.xml') || /(?:text|application)\/xml/i.test(attachment.contentType || '');
        });
        if (attachments.length === 0) {
          failedAttachments += invoiceAttachments.length;
          addEmailLog(db, {
            id: logId,
            timestamp: message.internalDate instanceof Date ? message.internalDate.toISOString().replace('T', ' ').slice(0, 19) : timestamp,
            sender,
            subject,
            hasAttachment: true,
            attachmentName: invoiceAttachments.map((attachment) => attachment.filename || 'PDF').slice(0, 3).join(', '),
            status: 'ERROR',
            parsedItemCount: 0,
          });
          continue;
        }
        let importedFromMessage = 0;
        let messageErrors = 0;
        let attachmentName = '';

        for (const attachment of attachments) {
          const filename = (attachment.filename || 'hoa-don.xml').replace(/[\r\n]/g, '').slice(0, 180);
          attachmentName ||= filename;
          try {
            if (attachment.content.length > 10 * 1024 * 1024) throw new Error('Tệp XML vượt quá giới hạn 10 MB.');
            const parsed = parseInvoiceXml(attachment.content.toString('utf8'));
            const sellerTax = normalizedTaxCode(parsed.sellerTaxCode);
            const buyerTax = normalizedTaxCode(parsed.buyerTaxCode);
            let type: 'INBOUND' | 'OUTBOUND';
            let partnerName: string;
            let partnerTaxCode: string;
            let partnerAddress: string;
            if (buyerTax && buyerTax === companyTaxCode) {
              type = 'INBOUND';
              partnerName = parsed.sellerName;
              partnerTaxCode = parsed.sellerTaxCode;
              partnerAddress = parsed.sellerAddress || '';
            } else if (sellerTax && sellerTax === companyTaxCode) {
              type = 'OUTBOUND';
              partnerName = parsed.buyerName;
              partnerTaxCode = parsed.buyerTaxCode;
              partnerAddress = parsed.buyerAddress || '';
            } else {
              throw new Error(`Mã số thuế trên XML không khớp bên mua hoặc bán của công ty ${company.name}.`);
            }
            const invoice: Invoice = {
              id: `gmail-invoice-${createHash('sha256').update(`${companyId}:${parsed.invoiceNumber}:${parsed.symbol}:${partnerTaxCode}`).digest('hex').slice(0, 32)}`,
              companyId,
              invoiceNumber: parsed.invoiceNumber,
              symbol: parsed.symbol,
              date: parsed.date,
              type,
              partnerName,
              partnerTaxCode,
              partnerAddress,
              buyerName: parsed.buyerName,
              buyerTaxCode: parsed.buyerTaxCode,
              items: parsed.items,
              totalBeforeTax: parsed.totalBeforeTax,
              vatAmount: parsed.vatAmount,
              totalWithTax: parsed.totalWithTax,
              source: 'GMAIL',
              emailSubject: subject,
              createdAt: timestamp,
            };
            addInvoiceAndUpdateStock(db, invoice);
            importedFromMessage += 1;
            addedInvoices += 1;
          } catch (error: any) {
            if (/đã tồn tại/i.test(error?.message || '')) {
              skippedInvoices += 1;
            } else {
              messageErrors += 1;
              failedAttachments += 1;
              console.warn(`Không nhập được XML ${filename}:`, error?.message || error);
            }
          }
        }

        const log: EmailLog = {
          id: logId,
          timestamp: message.internalDate instanceof Date ? message.internalDate.toISOString().replace('T', ' ').slice(0, 19) : timestamp,
          sender,
          subject,
          hasAttachment: true,
          attachmentName,
          status: messageErrors > 0 ? 'ERROR' : 'SUCCESS',
          parsedItemCount: importedFromMessage,
        };
        addEmailLog(db, log);
        if (log.status === 'SUCCESS') loggedSuccessIds.add(logId);
      }

      config.lastSyncTime = timestamp;
      config.isConnected = true;
      saveGmailConfig(db, config);
      const warnings = failedAttachments ? ` Có ${failedAttachments} tệp XML/PDF không đọc/đối chiếu được; xem nhật ký để xử lý.` : '';
      res.json({
        success: true,
        inventory: getAllInventory(db, companyId),
        invoices: getAllInvoices(db, companyId),
        emailLogs: getAllEmailLogs(db),
        gmailConfig: getGmailConfig(db),
        message: `Đã quét ${scannedMessages} thư có XML; nhập ${addedInvoices} hóa đơn, bỏ qua ${skippedInvoices} hóa đơn trùng.${warnings} Tệp XML được đọc từ email, chưa xác minh trạng thái pháp lý trên hệ thống CQT.`,
      });
    } catch (error: any) {
      config.isConnected = false;
      saveGmailConfig(db, config);
      res.status(502).json({ error: `Không quét được Gmail: ${error?.message || 'Lỗi kết nối IMAP'}. Kiểm tra App Password, quyền IMAP và máy chủ/mạng.` });
    } finally {
      mailboxLock?.release();
      if (client.usable) await client.logout().catch(() => undefined);
    }
  });

  // Shutdown API Endpoint
  app.post('/api/shutdown', requireAdmin, (req, res) => {
    if (isProduction && !isDesktopHost) {
      return res.status(404).json({ error: 'Không thể tắt máy chủ từ ứng dụng đã triển khai.' });
    }
    res.json({ success: true, message: 'Phần mềm đã được đóng an toàn. Toàn bộ dữ liệu đã được lưu.' });
    setTimeout(() => {
      console.log('User requested application shutdown. Terminating process...');
      process.exit(0);
    }, 500);
  });

  // Vite Middleware for Dev
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = process.env.TAXVAULT_STATIC_DIR || path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = httpServer = app.listen(PORT, HOST);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', () => {
      server.removeListener('error', reject);
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : PORT;
      console.log(`Server listening on http://${HOST}:${port}`);
      resolve();
    });
  });
  return server;
}

function secretsMatch(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);
}

if (process.env.TAXVAULT_DESKTOP !== '1') {
  startServer().catch((error) => {
    console.error('Unable to start TaxVault Pro server:', error);
    process.exitCode = 1;
  });
}

export { startServer };

