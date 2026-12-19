import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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

app.post('/api/extract-label', async (req, res) => {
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

app.post('/api/parse-spec', async (req, res) => {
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
