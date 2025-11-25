import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Upload, Download, FileJson, Save, Search, RefreshCw, Trash2, AlertCircle, CheckCircle } from 'lucide-react';

/**
 * Utility: Flattens a nested JSON object into dot notation keys.
 * e.g., { "home": { "title": "Hello" } } -> { "home.title": "Hello" }
 */
const flattenObject = (obj, prefix = '') => {
  return Object.keys(obj).reduce((acc, k) => {
    const pre = prefix.length ? prefix + '.' : '';
    if (typeof obj[k] === 'object' && obj[k] !== null && !Array.isArray(obj[k])) {
      Object.assign(acc, flattenObject(obj[k], pre + k));
    } else {
      acc[pre + k] = obj[k];
    }
    return acc;
  }, {});
};

/**
 * Utility: Unflattens a dot-notation object back to nested JSON.
 * e.g., { "home.title": "Hello" } -> { "home": { "title": "Hello" } }
 */
const unflattenObject = (data) => {
  const result = {};
  for (const i in data) {
    const keys = i.split('.');
    keys.reduce((acc, key, index) => {
      return acc[key] || (acc[key] = isNaN(Number(keys[index + 1])) ? (keys.length - 1 === index ? data[i] : {}) : []);
    }, result);
  }
  return result;
};

const FileUpload = ({ label, onUpload, fileData, colorClass }) => {
  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target.result);
        onUpload(json, file.name);
      } catch (err) {
        alert("Invalid JSON file");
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
          accept=".json" 
          onChange={handleFile}
          className="block w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
        />
      </div>
      {fileData && (
        <div className="mt-2 text-xs text-green-700 font-mono flex items-center gap-1">
          <CheckCircle size={12} /> Loaded: {fileData.name} ({Object.keys(fileData.flat).length} keys)
        </div>
      )}
    </div>
  );
};

export default function App() {
  const [sourceFile, setSourceFile] = useState(null); // { name: 'en.json', flat: {...} }
  const [targetFile, setTargetFile] = useState(null); // { name: 'fr.json', flat: {...} }
  const [translations, setTranslations] = useState({}); // Current working state of translations
  const [filter, setFilter] = useState('all'); // 'all', 'missing', 'new'
  const [search, setSearch] = useState('');
  
  // Initialize translations when files are loaded
  useEffect(() => {
    if (sourceFile && !targetFile) {
      // If only source is loaded, initialize translations as empty
      const initial = {};
      Object.keys(sourceFile.flat).forEach(k => initial[k] = '');
      setTranslations(prev => ({ ...initial, ...prev }));
    } else if (sourceFile && targetFile) {
      // Merge: Keep existing translations, fill new ones from target file
      const merged = { ...translations };
      
      // Populate from target file
      Object.keys(targetFile.flat).forEach(k => {
        if (sourceFile.flat.hasOwnProperty(k)) {
          merged[k] = targetFile.flat[k];
        }
      });
      
      // Ensure all source keys exist
      Object.keys(sourceFile.flat).forEach(k => {
        if (merged[k] === undefined) merged[k] = '';
      });

      setTranslations(merged);
    }
  }, [sourceFile, targetFile]);

  const handleSourceUpload = (json, name) => {
    setSourceFile({ name, flat: flattenObject(json) });
  };

  const handleTargetUpload = (json, name) => {
    setTargetFile({ name, flat: flattenObject(json) });
  };

  const handleUpdateSource = (json, name) => {
    // Logic for "Update Source" feature:
    // 1. Replace source structure.
    // 2. Keep existing translations if the key still exists in new source.
    // 3. Add new keys.
    const newSourceFlat = flattenObject(json);
    setSourceFile({ name, flat: newSourceFlat });

    setTranslations(prev => {
      const next = {};
      Object.keys(newSourceFlat).forEach(key => {
        // Preserve translation if it existed, else blank
        next[key] = prev[key] !== undefined ? prev[key] : '';
      });
      return next;
    });
  };

  const handleTranslationChange = (key, value) => {
    setTranslations(prev => ({ ...prev, [key]: value }));
  };

  const handleDownload = () => {
    const unflattened = unflattenObject(translations);
    const blob = new Blob([JSON.stringify(unflattened, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = targetFile ? `updated-${targetFile.name}` : 'translation.json';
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

  // Compute displayed rows
  const rows = useMemo(() => {
    if (!sourceFile) return [];
    
    return Object.keys(sourceFile.flat).map(key => {
      const original = sourceFile.flat[key];
      const translation = translations[key] || '';
      const isMissing = !translation || translation.trim() === '';
      
      // Determine if "new" (present in source, not present in original target upload)
      // This is a bit complex to track without history, so we simplify to:
      // If it's empty, it needs attention.
      
      return { key, original, translation, isMissing };
    }).filter(row => {
      const matchesSearch = row.key.toLowerCase().includes(search.toLowerCase()) || 
                            String(row.original).toLowerCase().includes(search.toLowerCase()) ||
                            String(row.translation).toLowerCase().includes(search.toLowerCase());
      
      if (!matchesSearch) return false;

      if (filter === 'missing') return row.isMissing;
      // 'new' logic could be implemented if we stored "initial keys", 
      // but 'missing' usually covers the "newly added from source" use case.
      
      return true;
    });
  }, [sourceFile, translations, search, filter]);

  const stats = useMemo(() => {
    if (!sourceFile) return { total: 0, missing: 0, progress: 0 };
    const total = Object.keys(sourceFile.flat).length;
    const filled = Object.values(translations).filter(v => v && v !== '').length;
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
              <p className="text-xs text-slate-500">Simple i18next JSON Manager</p>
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
                <Download size={18} /> Export JSON
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        
        {/* Setup Section */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <FileUpload 
            label={sourceFile ? "Update Source File (Original)" : "Upload Source File (Original)"} 
            onUpload={sourceFile ? handleUpdateSource : handleSourceUpload} 
            fileData={sourceFile}
            colorClass="blue"
          />
          <FileUpload 
            label="Upload Target File (Translation)" 
            onUpload={handleTargetUpload} 
            fileData={targetFile}
            colorClass="green"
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
                  placeholder="Search keys or text..." 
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
              <div className="col-span-3 p-4 border-r border-slate-200">Key</div>
              <div className="col-span-4 p-4 border-r border-slate-200">Original ({sourceFile.name})</div>
              <div className="col-span-5 p-4">Translation {targetFile ? `(${targetFile.name})` : '(New)'}</div>
            </div>

            {/* Grid Body */}
            <div className="divide-y divide-slate-100">
              {rows.length > 0 ? (
                rows.map((row) => (
                  <div key={row.key} className={`grid grid-cols-12 gap-0 group hover:bg-slate-50 transition-colors ${row.isMissing ? 'bg-amber-50/30' : ''}`}>
                    
                    {/* Key Column */}
                    <div className="col-span-3 p-4 border-r border-slate-100 overflow-hidden">
                      <div className="text-xs font-mono text-slate-500 break-all" title={row.key}>
                        {row.key.split('.').map((part, i, arr) => (
                          <span key={i}>
                            <span className={i === arr.length - 1 ? "text-slate-700 font-semibold" : ""}>{part}</span>
                            {i < arr.length - 1 && <span className="text-slate-300">.</span>}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Source Column */}
                    <div className="col-span-4 p-4 border-r border-slate-100 text-sm text-slate-700 leading-relaxed">
                      {row.original}
                    </div>

                    {/* Translation Input Column */}
                    <div className="col-span-5 p-2">
                      <textarea
                        value={row.translation}
                        onChange={(e) => handleTranslationChange(row.key, e.target.value)}
                        placeholder="Enter translation..."
                        className={`w-full h-full min-h-[40px] p-2 text-sm rounded border focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none transition-all ${
                          row.isMissing ? 'border-amber-300 bg-white' : 'border-slate-200 bg-slate-50 focus:bg-white'
                        }`}
                        rows={Math.max(1, Math.ceil(row.translation.length / 50))} // Auto-grow somewhat
                      />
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
              Showing {rows.length} keys
            </div>

          </div>
        ) : (
          /* Empty State */
          <div className="text-center py-20 px-4">
            <div className="inline-flex justify-center items-center w-20 h-20 bg-blue-100 text-blue-600 rounded-full mb-6">
              <Upload size={32} />
            </div>
            <h2 className="text-2xl font-bold text-slate-800 mb-2">Start by uploading your Source File</h2>
            <p className="text-slate-500 max-w-md mx-auto">
              Upload the JSON file that contains your original language (e.g., en.json). 
              Then you can optionally upload a target file to resume work.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}