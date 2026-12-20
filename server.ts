import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const portArgIdx = process.argv.indexOf('--port');
const cliPort = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : NaN;
const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

type UserRole = 'owner' | 'manager' | 'staff';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const firebaseConfig: FirebaseAppletConfig = (() => {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return {};
  }
})();

const FIREBASE_PROJECT_ID = firebaseConfig.projectId || 'gen-lang-client-0185931662';
const FIRESTORE_DATABASE_ID =
  firebaseConfig.firestoreDatabaseId || 'ai-studio-d120ba99-4086-4061-94cf-a38604e282ce';
const STORE_ID = 'sediba-spar-express';
const BOOTSTRAP_OWNER_EMAIL = 'katlegojosh@gmail.com';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: FIREBASE_PROJECT_ID });
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    role: UserRole;
  };
}

async function resolveCallerRole(uid: string, email: string | undefined, idToken: string): Promise<UserRole | null> {
  if (email && email.toLowerCase() === BOOTSTRAP_OWNER_EMAIL) {
    return 'owner';
  }
  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}` +
    `/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}` +
    `/documents/stores/${encodeURIComponent(STORE_ID)}/profiles/${encodeURIComponent(uid)}`;

  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!resp.ok) {
    return null;
  }

  const docJson = (await resp.json()) as {
    fields?: {
      role?: { stringValue?: string };
    };
  };
  const rawRole = docJson?.fields?.role?.stringValue;
  if (rawRole === 'owner' || rawRole === 'manager' || rawRole === 'staff') {
    return rawRole;
  }
  return null;
}

function requireRole(allowedRoles: UserRole[]) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const match = typeof authHeader === 'string' ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null;
    if (!match || !match[1]) {
      res.status(401).json({
        error: 'Authentication required. Sign in with your verified Google shop account.',
      });
      return;
    }

    const idToken = match[1].trim();
    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch {
      res.status(401).json({
        error: 'Your session token is invalid or expired. Please sign in again.',
      });
      return;
    }

    if (decoded.email_verified !== true) {
      res.status(403).json({
        error: 'A verified Google account email is required.',
      });
      return;
    }

    let role: UserRole | null = null;
    try {
      role = await resolveCallerRole(decoded.uid, decoded.email, idToken);
    } catch {
      res.status(503).json({
        error: 'Could not verify store membership right now. Please retry.',
      });
      return;
    }

    if (!role) {
      res.status(403).json({
        error: 'Store membership required. Ask the shop owner for an invite code.',
      });
      return;
    }

    if (!allowedRoles.includes(role)) {
      res.status(403).json({
        error: `Access denied. The ${role} role cannot run this endpoint.`,
      });
      return;
    }

    req.authUser = {
      uid: decoded.uid,
      email: decoded.email || '',
      role,
    };
    next();
  };
}

app.use(express.json({ limit: '10mb' }));

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

app.post('/api/extract-label', requireRole(['owner', 'manager', 'staff']), async (req: AuthenticatedRequest, res) => {
  try {
    const { imageBase64, mimeType, categories, sizes } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'No image data provided.' });
      return;
    }

    const cleanMime = typeof mimeType === 'string' && ALLOWED_IMAGE_TYPES.has(mimeType.toLowerCase())
      ? (mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimeType.toLowerCase())
      : 'image/jpeg';

    const base64Payload = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;

    if (base64Payload.length > 9 * 1024 * 1024) {
      res.status(413).json({ error: 'Image is too large. Please capture a smaller photo.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Label reading is not configured yet. Please check your API key in Settings > Secrets.',
      });
      return;
    }

    const categoryList = Array.isArray(categories)
      ? categories.slice(0, 40).filter((v): v is string => typeof v === 'string').join(', ')
      : '';
    const sizeList = Array.isArray(sizes)
      ? sizes.slice(0, 40).filter((v): v is string => typeof v === 'string').join(', ')
      : '';

    const todayStr = new Date().toISOString().slice(0, 10);

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You extract retail grocery product details from a label photo for a South African supermarket (SEDIBA SPAR EXPRESS). ' +
        'Return accurate values seen on the package. If a field is unreadable or missing, return an empty string (or 0 for price). ' +
        'Format expiry_date strictly as YYYY-MM-DD when any Best Before / Use By / Sell By date is visible (today is ' + todayStr + '). ' +
        'Keep the size compact (e.g. "500ml", "1L", "2L", "700g", "330ml").',
      input: [
        {
          type: 'image',
          mime_type: cleanMime,
          data: base64Payload,
        },
        {
          type: 'text',
          text:
            `Extract product details from this grocery label image. ` +
            (categoryList ? `Prefer matching category from: ${categoryList}. ` : '') +
            (sizeList ? `Prefer matching size from: ${sizeList}.` : ''),
        },
      ],
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Brand and product name seen on label.' },
            size: { type: 'string', description: 'Package size or volume/weight.' },
            barcode: { type: 'string', description: 'EAN/UPC digits if visible.' },
            category: { type: 'string', description: 'Best matching store category.' },
            supplier: { type: 'string', description: 'Brand or manufacturer/supplier name.' },
            expiry_date: { type: 'string', description: 'Expiry / Best Before date as YYYY-MM-DD.' },
            price: { type: 'number', description: 'Price tag amount in ZAR if visible, else 0.' },
          },
          required: ['name', 'size', 'barcode', 'category', 'supplier', 'expiry_date', 'price'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Could not read details from that photo. Please try a clearer angle.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json({
      name: typeof parsed.name === 'string' ? parsed.name.slice(0, 160) : '',
      size: typeof parsed.size === 'string' ? parsed.size.slice(0, 64) : '',
      barcode: typeof parsed.barcode === 'string' ? parsed.barcode.replace(/[^0-9A-Za-z-]/g, '').slice(0, 64) : '',
      category: typeof parsed.category === 'string' ? parsed.category.slice(0, 80) : '',
      supplier: typeof parsed.supplier === 'string' ? parsed.supplier.slice(0, 120) : '',
      expiry_date: typeof parsed.expiry_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.expiry_date)
        ? parsed.expiry_date
        : '',
      price: typeof parsed.price === 'number' && Number.isFinite(parsed.price) && parsed.price >= 0
        ? Math.min(parsed.price, 100000)
        : 0,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected server error.';
    if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
      res.status(401).json({
        error: 'Gemini API key issue. Please check Settings > Secrets.',
      });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'Rate limit reached while reading label. Please wait a moment and try again.',
      });
      return;
    }
    res.status(500).json({ error: `Label extraction failed: ${message}` });
  }
});

app.post('/api/parse-spec', requireRole(['owner', 'manager']), async (req: AuthenticatedRequest, res) => {
  try {
    const { specText } = req.body ?? {};
    if (typeof specText !== 'string' || !specText.trim()) {
      res.status(400).json({ error: 'Provide specification text to parse.' });
      return;
    }
    if (specText.length > 100000) {
      res.status(413).json({ error: 'Specification text is too large (max 100,000 characters).' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Specification parsing is not configured yet. Please check your API key in Settings > Secrets.',
      });
      return;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a senior software architect and QA requirements analyst. Given a product or app spec in markdown or plain text, ' +
        'extract a clean structured JSON representation containing: (1) app metadata and roles, (2) screens (purpose, data shown, actions), ' +
        '(3) data model entities (typed fields), (4) recommended REST API routes, and (5) a thorough requirementsAudit highlighting ' +
        'potential gaps, ambiguities, missing edge cases, security/RBAC risks, and missing UX states (loading, empty, error, offline, validation). ' +
        'Be specific and practical — reference exact screen names or fields from the spec.',
      input: [
        {
          type: 'text',
          text: `Parse and critically analyze the following specification into structured JSON:\n\n${specText}`,
        },
      ],
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            appName: { type: 'string' },
            shopOrDomain: { type: 'string' },
            summary: { type: 'string' },
            roles: {
              type: 'array',
              items: { type: 'string' },
            },
            screens: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  purpose: { type: 'string' },
                  shows: { type: 'array', items: { type: 'string' } },
                  actions: { type: 'array', items: { type: 'string' } },
                  primaryAction: { type: 'string' },
                },
                required: ['name', 'purpose', 'shows', 'actions', 'primaryAction'],
              },
            },
            entities: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  fields: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        type: { type: 'string', description: 'TypeScript type: string, number, boolean, string[], Date' },
                        required: { type: 'boolean' },
                      },
                      required: ['name', 'type', 'required'],
                    },
                  },
                },
                required: ['name', 'fields'],
              },
            },
            apiRoutes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  method: { type: 'string', description: 'GET, POST, PATCH, or DELETE' },
                  path: { type: 'string' },
                  entity: { type: 'string' },
                  description: { type: 'string' },
                },
                required: ['method', 'path', 'entity', 'description'],
              },
            },
            requirementsAudit: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  severity: { type: 'string', description: 'high, medium, or low' },
                  category: { type: 'string', description: 'gap, ambiguity, edge_case, security, or ux_state' },
                  area: { type: 'string', description: 'Screen, entity, or workflow affected' },
                  title: { type: 'string' },
                  detail: { type: 'string' },
                  recommendation: { type: 'string' },
                },
                required: ['id', 'severity', 'category', 'area', 'title', 'detail', 'recommendation'],
              },
            },
          },
          required: ['appName', 'shopOrDomain', 'summary', 'roles', 'screens', 'entities', 'apiRoutes', 'requirementsAudit'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'The parser returned an empty response. Please try again.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json(parsed);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected server error.';
    if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
      res.status(401).json({ error: 'Gemini API key issue. Please check Settings > Secrets.' });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({ error: 'Rate limit reached while parsing specification. Please retry shortly.' });
      return;
    }
    res.status(500).json({ error: `Specification parsing failed: ${message}` });
  }
});

app.post('/api/morning-briefing', requireRole(['owner', 'manager']), async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body ?? {};
    const storeName =
      typeof body.storeName === 'string' && body.storeName.trim()
        ? body.storeName.trim().slice(0, 120)
        : 'SEDIBA SPAR EXPRESS';
    const dateLabel =
      typeof body.dateLabel === 'string' && body.dateLabel.trim()
        ? body.dateLabel.trim().slice(0, 80)
        : new Date().toISOString().slice(0, 10);

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Morning briefing generation is not configured yet. Check your API key in Settings > Secrets.',
      });
      return;
    }

    const compactSnapshot = JSON.stringify(
      {
        storeName,
        dateLabel,
        metrics: body.metrics ?? {},
        urgentItems: Array.isArray(body.urgentItems) ? body.urgentItems.slice(0, 15) : [],
        stockGaps: Array.isArray(body.stockGaps) ? body.stockGaps.slice(0, 12) : [],
        recentWaste: Array.isArray(body.recentWaste) ? body.recentWaste.slice(0, 10) : [],
        pendingDeliveries: Array.isArray(body.pendingDeliveries) ? body.pendingDeliveries.slice(0, 6) : [],
        openOrders: Array.isArray(body.openOrders) ? body.openOrders.slice(0, 6) : [],
        latestHandoverNote: body.latestHandoverNote ?? null,
      },
      null,
      2
    );

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You write crisp, practical opening-shift morning briefing notes for a South African grocery store (use ZAR / "R"). ' +
        'Base every single number, product name, and task strictly on the provided snapshot JSON. Do not invent items or numbers. ' +
        'If there are no urgent items or deliveries, explicitly say so and focus on routine chilled-aisle checks.',
      input: [
        {
          type: 'text',
          text:
            `Generate a morning briefing summary note for the opening shift based strictly on this live store snapshot:\n\n${compactSnapshot}`,
        },
      ],
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short note title with store/date, e.g. Morning Briefing — Sat 19 Dec.' },
            headline: { type: 'string', description: 'One direct sentence summarizing today’s opening focus.' },
            summary: { type: 'string', description: '2–3 concise sentences covering key store metrics and risk areas.' },
            priorityChecks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  item: { type: 'string', description: 'Specific product or area to check.' },
                  action: { type: 'string', description: 'Concrete floor action (e.g., mark down 30%, pull from chiller, reorder).' },
                  urgency: { type: 'string', description: 'urgent, high, or normal' },
                },
                required: ['item', 'action', 'urgency'],
              },
            },
            openingChecklist: {
              type: 'array',
              items: { type: 'string' },
              description: '4 to 6 short, checkable opening-shift steps.',
            },
            noteText: {
              type: 'string',
              description: 'Clean plain-text formatted briefing note ready to save in Google Docs or paste into Google Keep (use simple dashes and [ ] checkboxes, no markdown bold stars).',
            },
          },
          required: ['title', 'headline', 'summary', 'priorityChecks', 'openingChecklist', 'noteText'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Received an empty morning briefing. Please try again.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    const priorityChecks = Array.isArray(parsed.priorityChecks)
      ? parsed.priorityChecks
          .slice(0, 8)
          .map((c: { item?: unknown; action?: unknown; urgency?: unknown }) => ({
            item: typeof c?.item === 'string' ? c.item.slice(0, 140) : '',
            action: typeof c?.action === 'string' ? c.action.slice(0, 220) : '',
            urgency:
              c?.urgency === 'urgent' || c?.urgency === 'high' || c?.urgency === 'normal'
                ? c.urgency
                : 'normal',
          }))
          .filter((c: { item: string }) => c.item.length > 0)
      : [];

    const openingChecklist = Array.isArray(parsed.openingChecklist)
      ? parsed.openingChecklist
          .slice(0, 8)
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => s.trim().slice(0, 180))
      : [];

    res.json({
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 120) : `Morning Briefing — ${dateLabel}`,
      headline: typeof parsed.headline === 'string' ? parsed.headline.trim().slice(0, 240) : '',
      summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 600) : '',
      priorityChecks,
      openingChecklist,
      noteText: typeof parsed.noteText === 'string' ? parsed.noteText.trim().slice(0, 6000) : '',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected server error.';
    if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
      res.status(401).json({ error: 'Gemini API key issue. Please check Settings > Secrets.' });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({ error: 'Rate limit reached while generating briefing. Please retry shortly.' });
      return;
    }
    res.status(500).json({ error: `Morning briefing failed: ${message}` });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`The Merchant server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
