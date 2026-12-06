import React, { useState, useEffect, useMemo } from 'react';
import { Upload, Download, FileJson, Search, RefreshCw, Trash2, CheckCircle, Info, AlertTriangle, MapPin, FileText, Tag } from 'lucide-react';

/**
 * Utility: Parses JSON or ARB files.
 * Separates translatable strings from @metadata blocks and @@locale.
 */
const parseLocalizationFile = (obj) => {
  const flat = {};
  const meta = {};

  const traverse = (current, prefix = '') => {
    Object.keys(current).forEach((k) => {
      // Skip @@locale from editable rows
      if (k === '@@locale') return;

      // Store @metadata blocks separately so they aren't translated or exported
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
    // Kiosk Satellite requires omitting untranslated keys rather than leaving empty strings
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

const FileUpload = ({ label, onUpload, fileData }) => {
  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target.result);
        onUpload(json, file.name);
      } catch (err) {
        alert("Invalid JSON / ARB file");
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className={`flex flex-col p-4 rounded-lg border-2 border-dashed ${fileData ? 'border-green-500 bg-green-50' : 'border-slate-300 bg-slate-50'} transition-all`}>
      <label className="font-semibold text-slate-700 mb-2 flex items-center gap-2">
        <FileJson size={18} /> {label}
      </label>
      <div className="flex items-center gap-2">
        <input 
          type="file" 
          accept=".json,.arb" 
          onChange={handleFile}
          className="block w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
        />
      </div>
      {fileData && (
        <div className="mt-2 text-xs text-green-700 font-mono flex items-center gap-1">
          <CheckCircle size={12} /> Loaded: {fileData.name} ({Object.keys(fileData.flat).length} translatable keys)
        </div>
      )}
    </div>
  );
};

export default function App() {
  const [sourceFile, setSourceFile] = useState(null);
  const [targetFile, setTargetFile] = useState(null);
  const [translations, setTranslations] = useState({});
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (sourceFile && !targetFile) {
      const initial = {};
      Object.keys(sourceFile.flat).forEach(k => initial[k] = '');
      setTranslations(prev => ({ ...initial, ...prev }));
    } else if (sourceFile && targetFile) {
      const merged = { ...translations };
      Object.keys(targetFile.flat).forEach(k => {
        if (Object.prototype.hasOwnProperty.call(sourceFile.flat, k)) {
          merged[k] = targetFile.flat[k];
        }
      });
      Object.keys(sourceFile.flat).forEach(k => {
        if (merged[k] === undefined) merged[k] = '';
      });
      setTranslations(merged);
    }
  }, [sourceFile, targetFile]);

  const handleSourceUpload = (json, name) => {
    const { flat, meta } = parseLocalizationFile(json);
    const isArb = name.toLowerCase().endsWith('.arb');
    setSourceFile({ name, flat, meta, isArb });
  };

  const handleTargetUpload = (json, name) => {
    const { flat } = parseLocalizationFile(json);
    setTargetFile({ name, flat });
  };

  const handleUpdateSource = (json, name) => {
    const { flat: newSourceFlat, meta } = parseLocalizationFile(json);
    const isArb = name.toLowerCase().endsWith('.arb');
    setSourceFile({ name, flat: newSourceFlat, meta, isArb });

    setTranslations(prev => {
      const next = {};
      Object.keys(newSourceFlat).forEach(key => {
        next[key] = prev[key] !== undefined ? prev[key] : '';
      });
      return next;
    });
  };

  const handleTranslationChange = (key, value) => {
    setTranslations(prev => ({ ...prev, [key]: value }));
  };

  const handleDownload = () => {
    if (!sourceFile) return;

    const isArb = sourceFile.isArb;
    const exportedData = buildExportObject(translations, isArb, 'vi');
    const blob = new Blob([JSON.stringify(exportedData, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;

    let downloadName = 'translation_vi.arb';
    if (targetFile) {
      downloadName = targetFile.name;
    } else if (isArb) {
      downloadName = sourceFile.name.replace(/_en\.arb$/i, '_vi.arb');
      if (downloadName === sourceFile.name) {
        downloadName = sourceFile.name.replace(/\.arb$/i, '_vi.arb');
      }
    } else {
      downloadName = 'vi.json';
    }

    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const clearAll = () => {
    if (window.confirm("Are you sure? This will lose all current progress.")) {
      setSourceFile(null);
      setTargetFile(null);
      setTranslations({});
    }
  };

  const rows = useMemo(() => {
    if (!sourceFile) return [];

    return Object.keys(sourceFile.flat).map(key => {
      const original = sourceFile.flat[key];
      const meta = sourceFile.meta?.[key] || null;
      const translation = translations[key] || '';
      const isMissing = !translation || translation.trim() === '';
      const placeholders = extractPlaceholders(original);
      const missingPlaceholders = translation.trim() !== ''
        ? placeholders.filter(p => !translation.includes(p))
        : [];

      return { key, original, meta, translation, isMissing, placeholders, missingPlaceholders };
    }).filter(row => {
      const q = search.toLowerCase();
      const metaText = row.meta
        ? [
            row.meta.description,
            row.meta.context,
            row.meta['x-notes'],
            Array.isArray(row.meta['x-locations']) ? row.meta['x-locations'].join(' ') : row.meta['x-locations']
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
  }, [sourceFile, translations, search, filter]);

  const stats = useMemo(() => {
    if (!sourceFile) return { total: 0, missing: 0, progress: 0 };
    const total = Object.keys(sourceFile.flat).length;
    const filled = Object.values(translations).filter(v => v && v.trim() !== '').length;
    return {
      total,
      missing: total - filled,
      progress: total === 0 ? 0 : Math.round((filled / total) * 100)
    };
  }, [sourceFile, translations]);

  return (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-800">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-blue-600 text-white p-2 rounded-lg">
              <RefreshCw size={24} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Translation Mate</h1>
              <p className="text-xs text-slate-500">ARB & JSON Localization Manager (Target: Vietnamese)</p>
            </div>
          </div>

          {sourceFile && (
            <div className="flex items-center gap-4 bg-slate-50 px-4 py-2 rounded-full border border-slate-200">
              <div className="text-sm font-medium">Progress: {stats.progress}%</div>
              <div className="w-24 h-2 bg-slate-200 rounded-full overflow-hidden">
                <div 
                  className={`h-full ${stats.progress === 100 ? 'bg-green-500' : 'bg-blue-500'} transition-all duration-500`} 
                  style={{ width: `${stats.progress}%` }}
                />
              </div>
              <div className="text-xs text-slate-500">{stats.missing} missing</div>
            </div>
          )}

          <div className="flex items-center gap-2">
            {sourceFile && (
              <button 
                onClick={handleDownload}
                className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg font-medium transition-colors shadow-sm"
              >
                <Download size={18} /> {sourceFile.isArb ? 'Export Vietnamese .ARB' : 'Export JSON'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {/* Setup Section */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <FileUpload 
            label={sourceFile ? "Update Source File (*_en.arb / .json)" : "Upload Source File (*_en.arb / .json)"} 
            onUpload={sourceFile ? handleUpdateSource : handleSourceUpload} 
            fileData={sourceFile}
          />
          <FileUpload 
            label="Upload Existing Vietnamese File (*_vi.arb - Optional)" 
            onUpload={handleTargetUpload} 
            fileData={targetFile}
          />
        </div>

        {/* Editor Section */}
        {sourceFile ? (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            {/* Toolbar */}
            <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <Search size={18} className="text-slate-400" />
                <input 
                  type="text" 
                  placeholder="Search keys, text, context, or description..." 
                  className="bg-transparent border-none outline-none text-sm w-full"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => setFilter('all')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${filter === 'all' ? 'bg-blue-100 text-blue-700' : 'text-slate-600 hover:bg-slate-200'}`}
                >
                  All Keys
                </button>
                <button 
                  onClick={() => setFilter('missing')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${filter === 'missing' ? 'bg-amber-100 text-amber-700' : 'text-slate-600 hover:bg-slate-200'}`}
                >
                  Missing Only ({stats.missing})
                </button>
                <div className="h-4 w-px bg-slate-300 mx-2"></div>
                <button onClick={clearAll} className="text-slate-400 hover:text-red-500 transition-colors" title="Reset">
                  <Trash2 size={16} />
                </button>
              </div>
            </div>

            {/* Grid Header */}
            <div className="grid grid-cols-12 gap-0 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-500 uppercase tracking-wider">
              <div className="col-span-4 p-4 border-r border-slate-200">Key, Context & Description</div>
              <div className="col-span-4 p-4 border-r border-slate-200">English ({sourceFile.name})</div>
              <div className="col-span-4 p-4">Vietnamese ({targetFile ? targetFile.name : 'vi'})</div>
            </div>

            {/* Grid Body */}
            <div className="divide-y divide-slate-100">
              {rows.length > 0 ? (
                rows.map((row) => (
                  <div key={row.key} className={`grid grid-cols-12 gap-0 group hover:bg-slate-50 transition-colors ${row.isMissing ? 'bg-amber-50/30' : ''}`}>
                    {/* Key & ARB Metadata Column */}
                    <div className="col-span-4 p-4 border-r border-slate-100 overflow-hidden space-y-1.5">
                      <div className="text-xs font-mono text-slate-800 font-bold break-all" title={row.key}>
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
                            <div key={pName} className="text-[11px] text-purple-900 bg-purple-50 border border-purple-100 rounded px-2 py-0.5">
                              <span className="font-mono font-semibold">{`{${pName}}`}</span>
                              {pInfo?.description && <span>: {pInfo.description}</span>}
                              {pInfo?.example && <span className="text-purple-600"> (e.g. {pInfo.example})</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Source Column */}
                    <div className="col-span-4 p-4 border-r border-slate-100 text-sm text-slate-700 leading-relaxed">
                      <div className="whitespace-pre-wrap">{row.original}</div>
                      {row.placeholders.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {row.placeholders.map(p => (
                            <span key={p} className="px-1.5 py-0.5 text-[11px] font-mono bg-purple-100 text-purple-800 rounded">
                              Keep: {p}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Translation Input Column */}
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
                          <AlertTriangle size={12} /> Missing variable: {row.missingPlaceholders.join(', ')}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-12 text-center text-slate-400">
                  <Search size={48} className="mx-auto mb-4 opacity-20" />
                  <p>No keys found matching your filter.</p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 text-xs text-slate-400 text-center">
              Showing {rows.length} keys • Untranslated keys are automatically omitted on export
            </div>
          </div>
        ) : (
          /* Empty State */
          <div className="text-center py-20 px-4">
            <div className="inline-flex justify-center items-center w-20 h-20 bg-blue-100 text-blue-600 rounded-full mb-6">
              <Upload size={32} />
            </div>
            <h2 className="text-2xl font-bold text-slate-800 mb-2">Start by uploading an English .ARB file</h2>
            <p className="text-slate-500 max-w-md mx-auto">
              Upload a source file (e.g., <code className="text-slate-700">common_en.arb</code>). 
              Metadata blocks (<code className="text-slate-700">@key</code>) will be displayed as translator notes and stripped when exporting <code className="text-slate-700">*_vi.arb</code>.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}