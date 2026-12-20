import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileText,
  Loader2,
  Play,
  Upload,
  X,
} from 'lucide-react';
import {
  generateBoilerplateBundle,
  type FindingCategory,
  type FindingSeverity,
  type GeneratedFile,
  type ParsedSpec,
  type RequirementFinding,
} from '../../lib/codegen';
import { getRoleCapabilities } from '../../lib/rbac';
import { useApp } from '../../contexts/AppContext';

const CATEGORY_LABEL: Record<FindingCategory, string> = {
  gap: 'Gap',
  ambiguity: 'Ambiguity',
  edge_case: 'Edge case',
  security: 'Security',
  ux_state: 'UX state',
};

export function SpecGeneratorModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { firebaseUser, profile, notify } = useApp();
  const caps = getRoleCapabilities(profile?.role);
  const [specText, setSpecText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedSpec | null>(null);
  const [files, setFiles] = useState<GeneratedFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'spec' | 'parsed' | 'audit' | 'code'>('spec');

  // Interactive Requirement Analyzer state
  const [severityFilter, setSeverityFilter] = useState<'all' | FindingSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FindingCategory>('all');
  const [resolvedMap, setResolvedMap] = useState<Record<string, boolean>>({});
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  const fileRef = useRef<HTMLInputElement | null>(null);

  const findings: RequirementFinding[] = useMemo(
    () => parsed?.requirementsAudit || [],
    [parsed]
  );

  const filteredFindings = useMemo(() => {
    return findings.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      return true;
    });
  }, [categoryFilter, findings, severityFilter]);

  const unresolvedHighCount = useMemo(
    () => findings.filter((f) => f.severity === 'high' && !resolvedMap[f.id]).length,
    [findings, resolvedMap]
  );

  const resolvedCount = useMemo(
    () => findings.filter((f) => Boolean(resolvedMap[f.id])).length,
    [findings, resolvedMap]
  );

  if (!open) return null;

  async function loadMerchantSpec() {
    setError(null);
    try {
      const res = await fetch('/assets/aistudio/the-merchant-app-spec-google-ai-studio_858c94f8.md');
      if (!res.ok) throw new Error('Could not load the attached specification file.');
      const text = await res.text();
      setSpecText(text);
      notify('Loaded The Merchant specification.', 'neutral');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load spec.');
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setSpecText(text);
      setError(null);
    } catch {
      setError('Could not read uploaded file.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleParse() {
    if (!caps.canRunSpecAnalyzer) {
      setError('Owner or manager access is required to run the Spec Analyzer.');
      return;
    }
    if (!firebaseUser) {
      setError('Sign in with your verified Google shop account to run the Spec Analyzer.');
      return;
    }
    if (!specText.trim()) {
      setError('Paste or upload a specification before parsing.');
      return;
    }
    setParsing(true);
    setError(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/parse-spec', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ specText }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to parse specification.');
      }
      setParsed(data as ParsedSpec);
      setResolvedMap({});
      setDecisionNotes({});
      const bundle = generateBoilerplateBundle(data as ParsedSpec);
      setFiles(bundle);
      setSelectedPath(bundle[0]?.path || '');
      const auditCount = Array.isArray(data.requirementsAudit) ? data.requirementsAudit.length : 0;
      setActiveTab(auditCount > 0 ? 'audit' : 'parsed');
      notify(
        `Parsed ${(data.screens || []).length} screens, ${(data.entities || []).length} entities, and ${auditCount} findings.`,
        'success'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Specification parsing failed.');
    } finally {
      setParsing(false);
    }
  }

  async function copyFile(file: GeneratedFile) {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedPath(file.path);
      window.setTimeout(() => setCopiedPath(null), 1600);
      notify(`Copied ${file.label}`, 'success');
    } catch {
      notify('Could not copy to clipboard.', 'error');
    }
  }

  function downloadFile(file: GeneratedFile) {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.label;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadBundleJson() {
    if (!parsed) return;
    const payload = JSON.stringify(
      {
        spec: parsed,
        decisions: findings.map((f) => ({
          ...f,
          resolved: Boolean(resolvedMap[f.id]),
          decisionNote: decisionNotes[f.id] || '',
        })),
        files,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${parsed.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'app'}-analysis-and-boilerplate.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Downloaded specification analysis and boilerplate bundle.', 'success');
  }

  const activeFile = files.find((f) => f.path === selectedPath) || files[0] || null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-2 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Specification Analyzer & Boilerplate Generator"
        className="w-full max-w-5xl max-h-[92vh] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] shadow-2xl flex flex-col overflow-hidden animate-merchant-in"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Code2 className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                Spec analyzer & boilerplate generator
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                Extract components, flag gaps and edge cases, and generate React & Express boilerplate
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close analyzer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-2 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['spec', '1. Specification'],
              ['parsed', `2. Structure${parsed ? ` (${parsed.screens.length}/${parsed.entities.length})` : ''}`],
              ['audit', `3. Gaps & risks${findings.length ? ` (${findings.length - resolvedCount} open)` : ''}`],
              ['code', `4. Generated code${files.length ? ` (${files.length})` : ''}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              disabled={id !== 'spec' && !parsed}
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap disabled:opacity-40 ${
                activeTab === id
                  ? 'border-[#0e6f4e] dark:border-[#2bb584] text-[#0e6f4e] dark:text-[#2bb584]'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mx-5 mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 min-h-[380px]">
          {activeTab === 'spec' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadMerchantSpec()}
                  className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Load The Merchant spec
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload .md / .txt
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".md,.txt,text/markdown,text/plain"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>

              <textarea
                value={specText}
                onChange={(e) => setSpecText(e.target.value)}
                rows={13}
                placeholder="Paste your Markdown or plain-text application specification here..."
                className="w-full rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0d1110] p-4 font-mono text-xs leading-relaxed text-neutral-900 dark:text-neutral-100"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={parsing || !specText.trim()}
                  onClick={() => void handleParse()}
                  className="h-10 px-5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  {parsing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  {parsing ? 'Analyzing spec...' : 'Analyze & generate'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'parsed' && parsed && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
                <div>
                  <h3 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                    {parsed.appName}
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {parsed.shopOrDomain} · Roles: {parsed.roles.join(', ') || 'standard'}
                  </p>
                  <p className="text-sm text-neutral-700 dark:text-neutral-300 mt-2 max-w-2xl">
                    {parsed.summary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('audit')}
                  className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium whitespace-nowrap shrink-0"
                >
                  Review gaps & risks
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div>
                  <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
                    Screens ({parsed.screens.length})
                  </h4>
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    {parsed.screens.map((s) => (
                      <li key={s.name} className="p-3 bg-neutral-50/50 dark:bg-[#0d1110]/60">
                        <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                          {s.name}
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                          {s.purpose}
                        </div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">
                          Primary: {s.primaryAction || '—'} · Actions: {s.actions.length}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
                      Data entities ({parsed.entities.length})
                    </h4>
                    <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                      {parsed.entities.map((ent) => (
                        <li key={ent.name} className="p-3 bg-neutral-50/50 dark:bg-[#0d1110]/60">
                          <div className="text-sm font-mono font-medium text-neutral-900 dark:text-neutral-100">
                            {ent.name}
                          </div>
                          <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400 mt-0.5">
                            {ent.fields.map((f) => `${f.name}: ${f.type}`).join(', ')}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
                      API routes ({parsed.apiRoutes.length})
                    </h4>
                    <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                      {parsed.apiRoutes.slice(0, 12).map((r, i) => (
                        <li
                          key={`${r.method}-${r.path}-${i}`}
                          className="px-3 py-2 text-xs font-mono flex items-center gap-2 bg-neutral-50/50 dark:bg-[#0d1110]/60"
                        >
                          <span className="font-semibold text-[#0e6f4e] dark:text-[#2bb584] w-14 shrink-0">
                            {r.method.toUpperCase()}
                          </span>
                          <span className="text-neutral-900 dark:text-neutral-100 truncate">
                            {r.path}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'audit' && parsed && (
            <div className="space-y-4">
              {/* Audit summary + filters */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center gap-4 text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
                  <span>
                    <strong className="text-neutral-900 dark:text-neutral-100 font-semibold">
                      {findings.length}
                    </strong>{' '}
                    findings
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={unresolvedHighCount > 0 ? 'text-red-600 dark:text-red-400 font-medium' : ''}>
                    {unresolvedHighCount} high priority open
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#0e6f4e] dark:text-[#2bb584]">
                    {resolvedCount} resolved
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={severityFilter}
                    onChange={(e) => setSeverityFilter(e.target.value as 'all' | FindingSeverity)}
                    aria-label="Filter by severity"
                    className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    <option value="all">All severities</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as 'all' | FindingCategory)}
                    aria-label="Filter by category"
                    className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    <option value="all">All types</option>
                    {(Object.keys(CATEGORY_LABEL) as FindingCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {CATEGORY_LABEL[k]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setActiveTab('code')}
                    className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium whitespace-nowrap"
                  >
                    Open generated code
                  </button>
                </div>
              </div>

              {filteredFindings.length === 0 ? (
                <div className="p-8 text-center text-sm text-neutral-500">
                  No findings match the selected filters.
                </div>
              ) : (
                <ul className="space-y-3">
                  {filteredFindings.map((f) => {
                    const resolved = Boolean(resolvedMap[f.id]);
                    return (
                      <li
                        key={f.id}
                        className={`rounded-xl border p-4 transition-colors ${
                          resolved
                            ? 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-[#0d1110]/50 opacity-75'
                            : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                              <span
                                className={
                                  f.severity === 'high'
                                    ? 'text-red-600 dark:text-red-400 font-semibold'
                                    : f.severity === 'medium'
                                      ? 'text-orange-600 dark:text-orange-400 font-semibold'
                                      : 'text-neutral-600 dark:text-neutral-400 font-medium'
                                }
                              >
                                {f.severity.toUpperCase()}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{CATEGORY_LABEL[f.category] || f.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{f.area}</span>
                            </div>
                            <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mt-1 flex items-center gap-2">
                              {resolved ? (
                                <CheckCircle2 className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
                              ) : (
                                <AlertTriangle
                                  className={`w-4 h-4 shrink-0 ${
                                    f.severity === 'high'
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-orange-500'
                                  }`}
                                />
                              )}
                              <span>{f.title}</span>
                            </h4>
                            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1.5 leading-relaxed">
                              {f.detail}
                            </p>
                            <p className="text-xs text-neutral-800 dark:text-neutral-200 mt-2">
                              <strong className="font-medium">Suggested fix:</strong>{' '}
                              {f.recommendation}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setResolvedMap((prev) => ({ ...prev, [f.id]: !prev[f.id] }))
                            }
                            className={`h-8 px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                              resolved
                                ? 'border-[#0e6f4e]/40 text-[#0e6f4e] dark:text-[#2bb584]'
                                : 'border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                            }`}
                          >
                            {resolved ? 'Resolved' : 'Mark resolved'}
                          </button>
                        </div>

                        <div className="mt-3 pt-3 border-t border-neutral-100 dark:border-neutral-800/80">
                          <input
                            type="text"
                            value={decisionNotes[f.id] || ''}
                            onChange={(e) =>
                              setDecisionNotes((prev) => ({ ...prev, [f.id]: e.target.value }))
                            }
                            placeholder="Record a decision or clarification note..."
                            className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0d1110] text-xs text-neutral-900 dark:text-neutral-100"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'code' && files.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4 min-h-[380px]">
              <div className="space-y-2 border-b md:border-b-0 md:border-r border-neutral-200 dark:border-neutral-800 pb-3 md:pb-0 md:pr-3 overflow-y-auto max-h-[55vh]">
                <button
                  type="button"
                  onClick={downloadBundleJson}
                  className="w-full h-9 px-3 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download bundle (.json)
                </button>
                <div className="space-y-0.5 pt-1">
                  {files.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setSelectedPath(f.path)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors ${
                        activeFile?.path === f.path
                          ? 'bg-[#e7f3ee] dark:bg-[#132b23] text-[#0e6f4e] dark:text-[#2bb584] font-medium'
                          : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      <div className="truncate font-mono">{f.label}</div>
                      <div className="text-[10px] opacity-70 capitalize">{f.kind}</div>
                    </button>
                  ))}
                </div>
              </div>

              {activeFile && (
                <div className="min-w-0 flex flex-col rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden bg-neutral-50 dark:bg-[#0d1110]">
                  <div className="px-3.5 py-2.5 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-neutral-600 dark:text-neutral-300 truncate">
                      {activeFile.path}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void copyFile(activeFile)}
                        className="h-8 px-2.5 rounded-md border border-neutral-300 dark:border-neutral-700 text-xs inline-flex items-center gap-1 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                      >
                        {copiedPath === activeFile.path ? (
                          <Check className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadFile(activeFile)}
                        className="h-8 px-2.5 rounded-md border border-neutral-300 dark:border-neutral-700 text-xs inline-flex items-center gap-1 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Save
                      </button>
                    </div>
                  </div>
                  <pre className="flex-1 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-neutral-900 dark:text-neutral-200 max-h-[52vh]">
                    <code>{activeFile.content}</code>
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
