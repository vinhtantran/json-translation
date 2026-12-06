import React, { useState, useMemo } from 'react';
import JSZip from 'jszip';
import {
  Upload,
  Download,
  FileJson,
  Search,
  RefreshCw,
  Trash2,
  CheckCircle,
  Info,
  AlertTriangle,
  MapPin,
  FileText,
  Tag,
  FolderOpen,
  Package,
  FileCode
} from 'lucide-react';

/**
 * Utility: Parses JSON or ARB files.
 * Separates translatable strings from @metadata blocks and @@locale.
 */
const parseLocalizationFile = (obj) => {
  const flat = {};
  const meta = {};

  const traverse = (current, prefix = '') => {
    Object.keys(current).forEach((k) => {
      if (k === '@@locale') return;

      if (k.startsWith('@')) {
        const targetKey = prefix ? `${prefix}.${k.slice(1)}` : k.slice(1);
        meta[targetKey] = current[k];
        return;
      }

      const fullKey = prefix ? `${prefix}.${k}` : k;
      if (typeof current[k] === 'object' && current[k] !== null && !Array.isArray(current[k])) {
        traverse(current[k], fullKey);
      } else {
        flat[fullKey] = current[k];
      }
    });
  };

  traverse(obj);
  return { flat, meta };
};

/**
 * Utility: Unflattens dot-notation object back to nested JSON/ARB.
 * Omits empty values to comply with Kiosk Satellite's catalog rules.
 */
const buildExportObject = (data, isArb, targetLocale = 'vi') => {
  const result = isArb ? { '@@locale': targetLocale } : {};

  for (const key in data) {
    const val = data[key];
    if (isArb && (!val || val.trim() === '')) continue;

    const keys = key.split('.');
    keys.reduce((acc, k, index) => {
      if (index === keys.length - 1) {
        acc[k] = val;
      } else {
        acc[k] = acc[k] || (isNaN(Number(keys[index + 1])) ? {} : []);
      }
      return acc[k];
    }, result);
  }

  return result;
};

/**
 * Helper: Extracts {variable} placeholders from a string
 */
const extractPlaceholders = (text) => {
  if (typeof text !== 'string') return [];
  const matches = text.match(/\{[a-zA-Z0-9_]+\}/g);
  return matches ? [...new Set(matches)] : [];
};

/**
 * Helper: Normalizes base file identifier to match source & target files
 * e.g., "common_en.arb" -> "common", "common_vi.arb" -> "common"
 */
const getBaseId = (filename) => {
  return filename
    .replace(/_(en|vi)\.arb$/i, '')
    .replace(/\.(arb|json)$/i, '');
};

const getTargetFilename = (sourceFilename, existingTargetName) => {
  if (existingTargetName) return existingTargetName;
  if (sourceFilename.toLowerCase().endsWith('.arb')) {
    const replaced = sourceFilename.replace(/_en\.arb$/i, '_vi.arb');
    return replaced === sourceFilename ? sourceFilename.replace(/\.arb$/i, '_vi.arb') : replaced;
  }
  return sourceFilename.replace(/\.json$/i, '_vi.json');
};

export default function App() {
  // Map of baseId -> { baseId, sourceName, targetName, flat, meta, isArb, translations }
  const [files, setFiles] = useState({});
  const [activeFileId, setActiveFileId] = useState(null);
  const [fileSearch, setFileSearch] = useState('');
  const [keySearch, setKeySearch] = useState('');
  const [filter, setFilter] = useState('all'); // 'all', 'missing'

  const readFilesAsync = async (fileList) => {
    const validFiles = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase();
      // Ignore manifest.json or non-arb/json files when uploading a whole folder
      if (lower === 'manifest.json') return false;
      return lower.endsWith('.arb') || lower.endsWith('.json');
    });

    const parsedResults = await Promise.all(
      validFiles.map(
        (file) =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => {
              try {
                const json = JSON.parse(e.target.result);
                resolve({ name: file.name, json });
              } catch {
                resolve(null);
              }
            };
            reader.readAsText(file);
          })
      )
    );

    return parsedResults.filter(Boolean);
  };

  const handleBatchSourceUpload = async (e) => {
    const uploaded = await readFilesAsync(e.target.files);
    if (uploaded.length === 0) return;

    setFiles((prev) => {
      const next = { ...prev };
      let firstNewId = null;

      uploaded.forEach(({ name, json }) => {
        const baseId = getBaseId(name);
        if (!firstNewId) firstNewId = baseId;

        const { flat, meta } = parseLocalizationFile(json);
        const isArb = name.toLowerCase().endsWith('.arb');
        const existing = next[baseId];

        const mergedTranslations = {};
        Object.keys(flat).forEach((k) => {
          mergedTranslations[k] = existing?.translations?.[k] ?? '';
        });

        next[baseId] = {
          baseId,
          sourceName: name,
          targetName: existing?.targetName || null,
          flat,
          meta,
          isArb,
          translations: mergedTranslations
        };
      });

      if (!activeFileId || !next[activeFileId]) {
        setActiveFileId(firstNewId);
      }

      return next;
    });

    e.target.value = '';
  };

  const handleBatchTargetUpload = async (e) => {
    const uploaded = await readFilesAsync(e.target.files);
    if (uploaded.length === 0) return;

    setFiles((prev) => {
      const next = { ...prev };
      let matchedCount = 0;

      uploaded.forEach(({ name, json }) => {
        const baseId = getBaseId(name);
        if (!next[baseId]) return;

        matchedCount++;
        const { flat: targetFlat } = parseLocalizationFile(json);
        const updatedTranslations = { ...next[baseId].translations };

        Object.keys(targetFlat).forEach((k) => {
          if (Object.prototype.hasOwnProperty.call(next[baseId].flat, k)) {
            updatedTranslations[k] = targetFlat[k];
          }
        });

        next[baseId] = {
          ...next[baseId],
          targetName: name,
          translations: updatedTranslations
        };
      });

      if (matchedCount === 0) {
        alert('No matching source files found. Upload the English source files first.');
      }

      return next;
    });

    e.target.value = '';
  };

  const handleTranslationChange = (key, value) => {
    if (!activeFileId) return;
    setFiles((prev) => ({
      ...prev,
      [activeFileId]: {
        ...prev[activeFileId],
        translations: {
          ...prev[activeFileId].translations,
          [key]: value
        }
      }
    }));
  };

  const handleDownloadSingle = () => {
    const current = files[activeFileId];
    if (!current) return;

    const exportedData = buildExportObject(current.translations, current.isArb, 'vi');
    const blob = new Blob([JSON.stringify(exportedData, null, 2) + '\n'], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getTargetFilename(current.sourceName, current.targetName);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    let addedCount = 0;

    Object.values(files).forEach((fileObj) => {
      const exportedData = buildExportObject(fileObj.translations, fileObj.isArb, 'vi');
      // Only include files that have at least one translated key
      const translatedKeys = Object.keys(exportedData).filter((k) => k !== '@@locale');
      if (translatedKeys.length === 0) return;

      const outName = getTargetFilename(fileObj.sourceName, fileObj.targetName);
      zip.file(outName, JSON.stringify(exportedData, null, 2) + '\n');
      addedCount++;
    });

    if (addedCount === 0) {
      alert('No translations entered yet! Translate at least one key before exporting.');
      return;
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kiosk-satellite-vi.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const clearAll = () => {
    if (window.confirm('Clear all loaded files and unsaved progress?')) {
      setFiles({});
      setActiveFileId(null);
    }
  };

  const fileList = useMemo(() => {
    return Object.values(files)
      .map((f) => {
        const total = Object.keys(f.flat).length;
        const filled = Object.values(f.translations).filter((v) => v && v.trim() !== '').length;
        return {
          ...f,
          total,
          filled,
          missing: total - filled,
          progress: total === 0 ? 100 : Math.round((filled / total) * 100)
        };
      })
      .filter((f) => f.sourceName.toLowerCase().includes(fileSearch.toLowerCase()))
      .sort((a, b) => a.sourceName.localeCompare(b.sourceName));
  }, [files, fileSearch]);

  const globalStats = useMemo(() => {
    let totalKeys = 0;
    let filledKeys = 0;
    let completedFiles = 0;
    const totalFiles = Object.keys(files).length;

    Object.values(files).forEach((f) => {
      const keys = Object.keys(f.flat);
      const filled = keys.filter((k) => f.translations[k] && f.translations[k].trim() !== '').length;
      totalKeys += keys.length;
      filledKeys += filled;
      if (keys.length > 0 && filled === keys.length) completedFiles++;
    });

    return {
      totalFiles,
      completedFiles,
      totalKeys,
      filledKeys,
      missingKeys: totalKeys - filledKeys,
      progress: totalKeys === 0 ? 0 : Math.round((filledKeys / totalKeys) * 100)
    };
  }, [files]);

  const activeFile = activeFileId ? files[activeFileId] : null;

  const rows = useMemo(() => {
    if (!activeFile) return [];

    return Object.keys(activeFile.flat)
      .map((key) => {
        const original = activeFile.flat[key];
        const meta = activeFile.meta?.[key] || null;
        const translation = activeFile.translations[key] || '';
        const isMissing = !translation || translation.trim() === '';
        const placeholders = extractPlaceholders(original);
        const missingPlaceholders =
          translation.trim() !== ''
            ? placeholders.filter((p) => !translation.includes(p))
            : [];

        return { key, original, meta, translation, isMissing, placeholders, missingPlaceholders };
      })
      .filter((row) => {
        const q = keySearch.toLowerCase();
        const metaText = row.meta
          ? [
              row.meta.description,
              row.meta.context,
              row.meta['x-notes'],
              Array.isArray(row.meta['x-locations'])
                ? row.meta['x-locations'].join(' ')
                : row.meta['x-locations']
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
          : '';

        const matchesSearch =
          row.key.toLowerCase().includes(q) ||
          String(row.original).toLowerCase().includes(q) ||
          String(row.translation).toLowerCase().includes(q) ||
          metaText.includes(q);

        if (!matchesSearch) return false;
        if (filter === 'missing') return row.isMissing;
        return true;
      });
  }, [activeFile, keySearch, filter]);

  return (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-800 flex flex-col">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-sm">
        <div className="max-w-[1600px] mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-blue-600 text-white p-2 rounded-lg">
              <RefreshCw size={22} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Translation Mate (Batch ARB/JSON)</h1>
              <p className="text-xs text-slate-500">
                Multi-File Kiosk Satellite Localization Manager (Target: Vietnamese)
              </p>
            </div>
          </div>

          {globalStats.totalFiles > 0 && (
            <div className="flex items-center gap-4 bg-slate-50 px-4 py-1.5 rounded-full border border-slate-200 text-xs">
              <span className="font-semibold text-slate-700">
                Files: {globalStats.completedFiles}/{globalStats.totalFiles} done
              </span>
              <span className="text-slate-300">|</span>
              <span className="font-semibold text-slate-700">
                Total Keys: {globalStats.filledKeys}/{globalStats.totalKeys} ({globalStats.progress}%)
              </span>
              <div className="w-24 h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full ${
                    globalStats.progress === 100 ? 'bg-green-500' : 'bg-blue-500'
                  } transition-all duration-300`}
                  style={{ width: `${globalStats.progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            {activeFile && (
              <button
                onClick={handleDownloadSingle}
                className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
                title="Download only the currently selected file"
              >
                <Download size={16} /> Current File
              </button>
            )}
            {globalStats.totalFiles > 0 && (
              <button
                onClick={handleDownloadZip}
                className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm"
              >
                <Package size={16} /> Export All (.ZIP)
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] w-full mx-auto px-4 py-6 flex-1 flex flex-col">
        {/* Upload Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          {/* Source Multi-File / Folder Upload */}
          <div className="p-4 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-800 flex items-center gap-2 text-sm">
                <FileJson size={18} className="text-blue-600" />
                1. Load English Source Files (*_en.arb)
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Select all files in <code className="text-slate-700">source/</code> or pick the entire folder at once.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="cursor-pointer inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-2 rounded-lg shadow-sm transition-colors">
                <Upload size={14} /> Select Files
                <input
                  type="file"
                  accept=".arb,.json"
                  multiple
                  onChange={handleBatchSourceUpload}
                  className="hidden"
                />
              </label>
              <label className="cursor-pointer inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-blue-700 border border-blue-300 text-xs font-semibold px-3 py-2 rounded-lg transition-colors">
                <FolderOpen size={14} /> Folder
                <input
                  type="file"
                  webkitdirectory="true"
                  directory="true"
                  multiple
                  onChange={handleBatchSourceUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Target Multi-File / Folder Upload */}
          <div className="p-4 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-800 flex items-center gap-2 text-sm">
                <CheckCircle size={18} className="text-emerald-600" />
                2. Load Vietnamese Translations (*_vi.arb)
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Auto-matches uploaded <code className="text-slate-700">*_vi.arb</code> files to their English source files.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label
                className={`cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg shadow-sm transition-colors ${
                  globalStats.totalFiles > 0
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-200 text-slate-400 pointer-events-none'
                }`}
              >
                <Upload size={14} /> Select Files
                <input
                  type="file"
                  accept=".arb,.json"
                  multiple
                  disabled={globalStats.totalFiles === 0}
                  onChange={handleBatchTargetUpload}
                  className="hidden"
                />
              </label>
              <label
                className={`cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border transition-colors ${
                  globalStats.totalFiles > 0
                    ? 'bg-white hover:bg-slate-50 text-emerald-700 border-emerald-300'
                    : 'bg-slate-100 text-slate-400 border-slate-200 pointer-events-none'
                }`}
              >
                <FolderOpen size={14} /> Folder
                <input
                  type="file"
                  webkitdirectory="true"
                  directory="true"
                  multiple
                  disabled={globalStats.totalFiles === 0}
                  onChange={handleBatchTargetUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Main Workspace */}
        {globalStats.totalFiles > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1 items-start">
            {/* Left Sidebar: File List */}
            <aside className="lg:col-span-3 bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden sticky top-20">
              <div className="p-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-1 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                  <Search size={14} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    placeholder="Filter files..."
                    value={fileSearch}
                    onChange={(e) => setFileSearch(e.target.value)}
                    className="text-xs bg-transparent border-none outline-none w-full"
                  />
                </div>
                <button
                  onClick={clearAll}
                  className="p-1.5 text-slate-400 hover:text-red-500 transition-colors"
                  title="Clear all files"
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <div className="max-h-[calc(100vh-260px)] overflow-y-auto divide-y divide-slate-100">
                {fileList.map((f) => {
                  const isSelected = f.baseId === activeFileId;
                  return (
                    <button
                      key={f.baseId}
                      onClick={() => setActiveFileId(f.baseId)}
                      className={`w-full text-left px-3 py-2.5 transition-colors flex flex-col gap-1 ${
                        isSelected ? 'bg-blue-50/90 border-l-4 border-l-blue-600' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span
                          className={`text-xs font-mono truncate ${
                            isSelected ? 'font-bold text-blue-900' : 'font-medium text-slate-700'
                          }`}
                          title={f.sourceName}
                        >
                          {f.sourceName}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                            f.progress === 100
                              ? 'bg-green-100 text-green-700'
                              : f.filled > 0
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {f.filled}/{f.total}
                        </span>
                      </div>
                      <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${
                            f.progress === 100 ? 'bg-green-500' : 'bg-blue-500'
                          }`}
                          style={{ width: `${f.progress}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Right Pane: Key Editor for Active File */}
            {activeFile && (
              <section className="lg:col-span-9 bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                {/* Editor Toolbar */}
                <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <FileCode size={18} className="text-blue-600" />
                    <span className="font-mono text-sm font-bold text-slate-800">
                      {activeFile.sourceName}
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="font-mono text-xs bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-semibold">
                      {getTargetFilename(activeFile.sourceName, activeFile.targetName)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 flex-1 max-w-md">
                    <div className="flex items-center gap-2 flex-1 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
                      <Search size={15} className="text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search keys, text, or context..."
                        className="bg-transparent border-none outline-none text-xs w-full"
                        value={keySearch}
                        onChange={(e) => setKeySearch(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setFilter('all')}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        filter === 'all'
                          ? 'bg-blue-100 text-blue-700'
                          : 'text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      All ({Object.keys(activeFile.flat).length})
                    </button>
                    <button
                      onClick={() => setFilter('missing')}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        filter === 'missing'
                          ? 'bg-amber-100 text-amber-700'
                          : 'text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Missing
                    </button>
                  </div>
                </div>

                {/* Grid Header */}
                <div className="grid grid-cols-12 gap-0 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-500 uppercase tracking-wider">
                  <div className="col-span-4 p-3 border-r border-slate-200">Key, Context & Description</div>
                  <div className="col-span-4 p-3 border-r border-slate-200">English</div>
                  <div className="col-span-4 p-3">Vietnamese (vi)</div>
                </div>

                {/* Grid Body */}
                <div className="divide-y divide-slate-100">
                  {rows.length > 0 ? (
                    rows.map((row) => (
                      <div
                        key={row.key}
                        className={`grid grid-cols-12 gap-0 group hover:bg-slate-50 transition-colors ${
                          row.isMissing ? 'bg-amber-50/30' : ''
                        }`}
                      >
                        {/* Key & Metadata Column */}
                        <div className="col-span-4 p-3.5 border-r border-slate-100 overflow-hidden space-y-1.5">
                          <div className="text-xs font-mono text-slate-800 font-bold break-all">
                            {row.key}
                          </div>

                          {row.meta?.context && (
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-mono">
                              <Tag size={10} className="shrink-0 text-slate-500" />
                              <span>{row.meta.context}</span>
                            </div>
                          )}

                          {row.meta?.description && (
                            <div className="text-xs text-slate-600 flex items-start gap-1.5 leading-snug">
                              <Info size={13} className="shrink-0 mt-0.5 text-blue-600" />
                              <span>{row.meta.description}</span>
                            </div>
                          )}

                          {row.meta?.['x-notes'] && (
                            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200/80 rounded px-2 py-1 flex items-start gap-1.5 leading-snug">
                              <FileText size={12} className="shrink-0 mt-0.5 text-amber-600" />
                              <span>{row.meta['x-notes']}</span>
                            </div>
                          )}

                          {row.meta?.['x-locations'] && (
                            <div className="text-[11px] text-slate-500 flex items-start gap-1.5 leading-snug">
                              <MapPin size={12} className="shrink-0 mt-0.5 text-emerald-600" />
                              <span>
                                {Array.isArray(row.meta['x-locations'])
                                  ? row.meta['x-locations'].join(' • ')
                                  : String(row.meta['x-locations'])}
                              </span>
                            </div>
                          )}

                          {row.meta?.placeholders && typeof row.meta.placeholders === 'object' && (
                            <div className="pt-1 space-y-1">
                              {Object.entries(row.meta.placeholders).map(([pName, pInfo]) => (
                                <div
                                  key={pName}
                                  className="text-[11px] text-purple-900 bg-purple-50 border border-purple-100 rounded px-2 py-0.5"
                                >
                                  <span className="font-mono font-semibold">{`{${pName}}`}</span>
                                  {pInfo?.description && <span>: {pInfo.description}</span>}
                                  {pInfo?.example && (
                                    <span className="text-purple-600"> (e.g. {pInfo.example})</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Source Column */}
                        <div className="col-span-4 p-3.5 border-r border-slate-100 text-sm text-slate-700 leading-relaxed">
                          <div className="whitespace-pre-wrap">{row.original}</div>
                          {row.placeholders.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {row.placeholders.map((p) => (
                                <span
                                  key={p}
                                  className="px-1.5 py-0.5 text-[11px] font-mono bg-purple-100 text-purple-800 rounded"
                                >
                                  Keep: {p}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Translation Column */}
                        <div className="col-span-4 p-2 flex flex-col justify-center">
                          <textarea
                            value={row.translation}
                            onChange={(e) => handleTranslationChange(row.key, e.target.value)}
                            placeholder="Nhập bản dịch tiếng Việt..."
                            className={`w-full h-full min-h-[40px] p-2 text-sm rounded border focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none transition-all ${
                              row.missingPlaceholders.length > 0
                                ? 'border-red-400 bg-red-50'
                                : row.isMissing
                                ? 'border-amber-300 bg-white'
                                : 'border-slate-200 bg-slate-50 focus:bg-white'
                            }`}
                            rows={Math.max(1, Math.ceil(row.translation.length / 45))}
                          />
                          {row.missingPlaceholders.length > 0 && (
                            <div className="mt-1 text-xs text-red-600 flex items-center gap-1">
                              <AlertTriangle size={12} /> Missing variable:{' '}
                              {row.missingPlaceholders.join(', ')}
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-12 text-center text-slate-400">
                      <Search size={40} className="mx-auto mb-3 opacity-20" />
                      <p className="text-sm">No keys found matching your filter.</p>
                    </div>
                  )}
                </div>

                <div className="p-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-400 text-center">
                  Showing {rows.length} keys • Empty keys are automatically omitted on export
                </div>
              </section>
            )}
          </div>
        ) : (
          /* Empty State */
          <div className="text-center py-20 px-4">
            <div className="inline-flex justify-center items-center w-20 h-20 bg-blue-100 text-blue-600 rounded-full mb-6">
              <FolderOpen size={34} />
            </div>
            <h2 className="text-2xl font-bold text-slate-800 mb-2">
              Upload the entire <code className="text-blue-700">source/</code> folder at once
            </h2>
            <p className="text-slate-500 max-w-lg mx-auto">
              Click <strong>Folder</strong> under step 1 and select the <code className="text-slate-700">source</code> folder from your cloned <code className="text-slate-700">kiosk-satellite-localization</code> repo. All <code className="text-slate-700">*_en.arb</code> files will load into the sidebar so you can review and export them together as a <code className="text-slate-700">.zip</code>.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}