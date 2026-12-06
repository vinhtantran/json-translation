import React, { useState, useEffect, useMemo } from 'react';
import { Upload, Download, FileJson, Search, RefreshCw, Trash2, CheckCircle, Info, AlertTriangle } from 'lucide-react';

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
  const [sourceFile, setSourceFile] = useState(null); // { name: 'common_en.arb', flat: {...}, meta: {...}, isArb: true }
  const [targetFile, setTargetFile] = useState(null); // { name: 'common_vi.arb', flat: {...} }
  const [translations, setTranslations] = useState({});
  const [filter, setFilter] = useState('all'); // 'all', 'missing'
  const [search, setSearch] = useState('');

  // Initialize translations when files are loaded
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

    // Generate proper filename (e.g., common_en.arb -> common_vi.arb)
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
      const matchesSearch = row.key.toLowerCase().includes(search.toLowerCase()) ||
                            String(row.original).toLowerCase().includes(search.toLowerCase()) ||
                            String(row.translation).toLowerCase().includes(search.toLowerCase());

      if (!matchesSearch) return false;
      if (filter === 'missing') return row.isMissing;
      return true;
    });
  }, [sourceFile, translations, search, filter]);

  const stats = useMemo(() => {
    if (!sourceFile) return { total: 0, missing: 0, progress: 0 };
    const total = Object.keys(
