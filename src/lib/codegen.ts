export interface ParsedField {
  name: string;
  type: string;
  required: boolean;
}

export interface ParsedEntity {
  name: string;
  fields: ParsedField[];
}

export interface ParsedScreen {
  name: string;
  purpose: string;
  shows: string[];
  actions: string[];
  primaryAction: string;
}

export interface ParsedApiRoute {
  method: string;
  path: string;
  entity: string;
  description: string;
}

export type FindingSeverity = 'high' | 'medium' | 'low';
export type FindingCategory = 'gap' | 'ambiguity' | 'edge_case' | 'security' | 'ux_state';

export interface RequirementFinding {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  area: string;
  title: string;
  detail: string;
  recommendation: string;
}

export interface ParsedSpec {
  appName: string;
  shopOrDomain: string;
  summary: string;
  roles: string[];
  screens: ParsedScreen[];
  entities: ParsedEntity[];
  apiRoutes: ParsedApiRoute[];
  requirementsAudit?: RequirementFinding[];
}

export interface GeneratedFile {
  path: string;
  kind: 'types' | 'component' | 'route' | 'client';
  label: string;
  content: string;
}

function toPascal(input: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9]+/g, ' ').trim();
  if (!cleaned) return 'Item';
  return cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
}

function toCamel(input: string): string {
  const p = toPascal(input);
  return p.charAt(0).toLowerCase() + p.slice(1);
}

function toKebab(input: string): string {
  return input
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'item';
}

function safeFieldName(name: string): string {
  const clean = name.trim().replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[0-9]/.test(clean) ? `_${clean}` : clean || 'field';
}

function normalizeTsType(raw: string): string {
  const t = raw.trim().toLowerCase();
  if (t.includes('num') || t.includes('int') || t.includes('float') || t.includes('qty') || t.includes('price')) return 'number';
  if (t.includes('bool')) return 'boolean';
  if (t.includes('[]') || t.includes('array') || t.includes('list')) return 'string[]';
  if (t.includes('date') || t.includes('time')) return 'string';
  return 'string';
}

function generateTypesFile(spec: ParsedSpec): string {
  const lines: string[] = [
    `// Generated from specification: ${spec.appName}`,
    `// Domain: ${spec.shopOrDomain || 'General'}`,
    '',
  ];

  if (spec.roles.length > 0) {
    const union = spec.roles.map((r) => `'${r.toLowerCase().replace(/[^a-z0-9_]/g, '')}'`).join(' | ');
    lines.push(`export type UserRole = ${union};`, '');
  }

  for (const entity of spec.entities) {
    const iface = toPascal(entity.name);
    lines.push(`export interface ${iface} {`);
    const hasId = entity.fields.some((f) => safeFieldName(f.name) === 'id');
    if (!hasId) {
      lines.push(`  id: string;`);
    }
    for (const f of entity.fields) {
      const fn = safeFieldName(f.name);
      const opt = f.required ? '' : '?';
      lines.push(`  ${fn}${opt}: ${normalizeTsType(f.type)};`);
    }
    lines.push(`}`, '');
  }

  return lines.join('\n');
}

function generateApiClientFile(spec: ParsedSpec): string {
  const lines: string[] = [
    `// Generated API client for ${spec.appName}`,
    `const API_BASE = '/api';`,
    '',
    `async function request<T>(path: string, init?: RequestInit): Promise<T> {`,
    `  const res = await fetch(\`\${API_BASE}\${path}\`, {`,
    `    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },`,
    `    ...init,`,
    `  });`,
    `  if (!res.ok) {`,
    `    const body = await res.json().catch(() => ({}));`,
    `    throw new Error(body.error || \`Request failed (\${res.status})\`);`,
    `  }`,
    `  return res.json() as Promise<T>;`,
    `}`,
    '',
  ];

  for (const entity of spec.entities) {
    const pascal = toPascal(entity.name);
    const camel = toCamel(entity.name);
    const slug = toKebab(entity.name);
    lines.push(
      `export const ${camel}Api = {`,
      `  list: () => request<Record<string, unknown>[]>('/${slug}'),`,
      `  get: (id: string) => request<Record<string, unknown>>(\`/${slug}/\${encodeURIComponent(id)}\`),`,
      `  create: (payload: Record<string, unknown>) =>`,
      `    request<Record<string, unknown>>('/${slug}', { method: 'POST', body: JSON.stringify(payload) }),`,
      `  update: (id: string, patch: Record<string, unknown>) =>`,
      `    request<Record<string, unknown>>(\`/${slug}/\${encodeURIComponent(id)}\`, { method: 'PATCH', body: JSON.stringify(patch) }),`,
      `  remove: (id: string) =>`,
      `    request<{ deleted: boolean }>(\`/${slug}/\${encodeURIComponent(id)}\`, { method: 'DELETE' }),`,
      `};`,
      `// Entity model: ${pascal}`,
      ''
    );
  }

  return lines.join('\n');
}

function generateRouteFile(entity: ParsedEntity, routes: ParsedApiRoute[]): GeneratedFile {
  const pascal = toPascal(entity.name);
  const slug = toKebab(entity.name);
  const matching = routes.filter(
    (r) =>
      r.entity.toLowerCase() === entity.name.toLowerCase() ||
      r.path.toLowerCase().includes(slug)
  );
  const requiredFields = entity.fields.filter((f) => f.required).map((f) => safeFieldName(f.name));

  const lines: string[] = [
    `import { Router } from 'express';`,
    `import crypto from 'crypto';`,
    `import type { ${pascal} } from '../types';`,
    '',
    `export const ${toCamel(entity.name)}Router = Router();`,
    '',
    `// In-memory store stub — replace with Firestore/database repository`,
    `const records = new Map<string, ${pascal}>();`,
    '',
    `// GET /api/${slug}`,
    `${toCamel(entity.name)}Router.get('/', (_req, res) => {`,
    `  res.json(Array.from(records.values()));`,
    `});`,
    '',
    `// GET /api/${slug}/:id`,
    `${toCamel(entity.name)}Router.get('/:id', (req, res) => {`,
    `  const item = records.get(req.params.id);`,
    `  if (!item) {`,
    `    res.status(404).json({ error: '${pascal} not found.' });`,
    `    return;`,
    `  }`,
    `  res.json(item);`,
    `});`,
    '',
    `// POST /api/${slug}`,
    `${toCamel(entity.name)}Router.post('/', (req, res) => {`,
    `  const body = req.body ?? {};`,
    ...(requiredFields.length > 0
      ? [
          `  const missing = ${JSON.stringify(requiredFields)}.filter((k) => body[k] === undefined || body[k] === '');`,
          `  if (missing.length > 0) {`,
          `    res.status(400).json({ error: \`Missing required fields: \${missing.join(', ')}\` });`,
          `    return;`,
          `  }`,
        ]
      : []),
    `  const id = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID();`,
    `  const record = { ...body, id } as ${pascal};`,
    `  records.set(id, record);`,
    `  res.status(201).json(record);`,
    `});`,
    '',
    `// PATCH /api/${slug}/:id`,
    `${toCamel(entity.name)}Router.patch('/:id', (req, res) => {`,
    `  const existing = records.get(req.params.id);`,
    `  if (!existing) {`,
    `    res.status(404).json({ error: '${pascal} not found.' });`,
    `    return;`,
    `  }`,
    `  const updated = { ...existing, ...(req.body ?? {}), id: existing.id } as ${pascal};`,
    `  records.set(existing.id, updated);`,
    `  res.json(updated);`,
    `});`,
    '',
    `// DELETE /api/${slug}/:id`,
    `${toCamel(entity.name)}Router.delete('/:id', (req, res) => {`,
    `  if (!records.delete(req.params.id)) {`,
    `    res.status(404).json({ error: '${pascal} not found.' });`,
    `    return;`,
    `  }`,
    `  res.json({ deleted: true });`,
    `});`,
  ];

  if (matching.length > 0) {
    lines.push('', '// Additional routes from specification:');
    matching.forEach((r) => {
      lines.push(`// ${r.method.toUpperCase()} ${r.path} — ${r.description}`);
    });
  }

  return {
    path: `server/routes/${slug}.routes.ts`,
    kind: 'route',
    label: `${slug}.routes.ts`,
    content: lines.join('\n'),
  };
}

function generateComponentFile(screen: ParsedScreen): GeneratedFile {
  const componentName = `${toPascal(screen.name)}Screen`;
  const primaryLabel = screen.primaryAction || screen.actions[0] || 'Create';
  const secondaryActions = screen.actions.filter((a) => a !== primaryLabel).slice(0, 3);

  const lines: string[] = [
    `import React, { useState } from 'react';`,
    '',
    `interface ${componentName}Props {`,
    `  loading?: boolean;`,
    `  error?: string | null;`,
    `  onRetry?: () => void;`,
    `  onPrimaryAction?: () => void;`,
    `}`,
    '',
    `export function ${componentName}({`,
    `  loading = false,`,
    `  error = null,`,
    `  onRetry,`,
    `  onPrimaryAction,`,
    `}: ${componentName}Props) {`,
    `  const [search, setSearch] = useState('');`,
    `  const [items] = useState<string[]>([]);`,
    '',
    `  if (loading) {`,
    `    return (`,
    `      <div className="p-6 space-y-3" aria-busy="true">`,
    `        <div className="h-8 w-48 rounded-lg bg-neutral-200 dark:bg-neutral-800 animate-pulse" />`,
    `        <div className="h-40 rounded-xl bg-neutral-200 dark:bg-neutral-800 animate-pulse" />`,
    `      </div>`,
    `    );`,
    `  }`,
    '',
    `  if (error) {`,
    `    return (`,
    `      <div className="p-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30">`,
    `        <p className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>`,
    `        {onRetry && (`,
    `          <button type="button" onClick={onRetry} className="mt-3 px-4 py-2 rounded-lg border text-sm">`,
    `            Retry`,
    `          </button>`,
    `        )}`,
    `      </div>`,
    `    );`,
    `  }`,
    '',
    `  return (`,
    `    <section className="space-y-5">`,
    `      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">`,
    `        <div>`,
    `          <p className="text-xs text-neutral-500">${screen.purpose.replace(/"/g, '&quot;')}</p>`,
    `          <h1 className="text-2xl font-bold tracking-tight mt-1">${screen.name}</h1>`,
    `        </div>`,
    `        <div className="flex items-center gap-2">`,
    ...secondaryActions.map(
      (a) =>
        `          <button type="button" className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-medium">\n            ${a}\n          </button>`
    ),
    `          <button`,
    `            type="button"`,
    `            onClick={onPrimaryAction}`,
    `            className="h-10 px-4 rounded-lg bg-[#0e6f4e] text-white text-sm font-medium"`,
    `          >`,
    `            ${primaryLabel}`,
    `          </button>`,
    `        </div>`,
    `      </header>`,
    '',
    `      <input`,
    `        type="text"`,
    `        value={search}`,
    `        onChange={(e) => setSearch(e.target.value)}`,
    `        placeholder="Search ${screen.name.toLowerCase()}..."`,
    `        className="w-full max-w-md h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm"`,
    `      />`,
    '',
    `      {items.length === 0 ? (`,
    `        <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 p-8 text-center">`,
    `          <p className="text-sm font-medium">No ${screen.name.toLowerCase()} items yet</p>`,
    `          <p className="text-xs text-neutral-500 mt-1">Planned sections: ${screen.shows.join(', ')}</p>`,
    `        </div>`,
    `      ) : (`,
    `        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">`,
    `          {items.map((item) => (`,
    `            <li key={item} className="py-3 text-sm">{item}</li>`,
    `          ))}`,
    `        </ul>`,
    `      )}`,
    `    </section>`,
    `  );`,
    `}`,
  ];

  return {
    path: `src/components/screens/${componentName}.tsx`,
    kind: 'component',
    label: `${componentName}.tsx`,
    content: lines.join('\n'),
  };
}

export function generateBoilerplateBundle(spec: ParsedSpec): GeneratedFile[] {
  const files: GeneratedFile[] = [
    {
      path: 'src/types/generated.ts',
      kind: 'types',
      label: 'generated.ts',
      content: generateTypesFile(spec),
    },
    {
      path: 'src/lib/apiClient.ts',
      kind: 'client',
      label: 'apiClient.ts',
      content: generateApiClientFile(spec),
    },
  ];

  spec.screens.forEach((screen) => {
    files.push(generateComponentFile(screen));
  });

  spec.entities.forEach((entity) => {
    files.push(generateRouteFile(entity, spec.apiRoutes));
  });

  return files;
}
