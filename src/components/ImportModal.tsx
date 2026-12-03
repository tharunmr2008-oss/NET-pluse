import React, { useRef, useState } from 'react';
import {
  Upload,
  X,
  FileSpreadsheet,
  FileJson,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Info,
} from 'lucide-react';
import { ImportValidationResult, LinkConfiguration, MediaId } from '../types/network';
import {
  downloadNs3CsvTemplate,
  downloadNs3JsonTemplate,
  NS3_CSV_FORMAT_EXAMPLE,
  NS3_JSON_FORMAT_EXAMPLE,
  parseAndValidateNs3File,
} from '../utils/fileHandlers';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportSuccess: (result: ImportValidationResult) => void;
  configs: Record<MediaId, LinkConfiguration>;
}

type GuideTab = 'schema' | 'csv' | 'json';

const REQUIRED_FIELD_SPECS = [
  {
    field: 'media',
    type: 'string (required)',
    rule: '"csma" | "p2p" | "wifi"',
  },
  {
    field: 'flow_id',
    type: 'string (required)',
    rule: '"flow1" (N0→N1) | "flow2" (N1→N2) | "flow3" (N2→N3)',
  },
  {
    field: 'transmitted_packets',
    type: 'integer > 0 (required)',
    rule: 'Positive integer packet count sent (e.g. 5000)',
  },
  {
    field: 'received_packets',
    type: 'integer ≥ 0 (required)',
    rule: 'Non-negative integer ≤ transmitted_packets',
  },
  {
    field: 'average_delay_ms',
    type: 'float ≥ 0 (required)',
    rule: 'Mean end-to-end delay in ms (or delay_sum_ns / ms / s)',
  },
  {
    field: 'measurement_duration_sec',
    type: 'float > 0 (required)',
    rule: 'Measurement window duration in seconds (e.g. 10)',
  },
  {
    field: 'packet_size_bytes',
    type: 'integer > 0 (optional)',
    rule: 'Payload size in bytes (defaults to configured 1024)',
  },
  {
    field: 'received_bytes',
    type: 'integer ≥ 0 (optional)',
    rule: 'Total received bytes (defaults to received_packets × packet_size_bytes)',
  },
];

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  onImportSuccess,
  configs,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [validationResult, setValidationResult] = useState<ImportValidationResult | null>(null);
  const [activeGuideTab, setActiveGuideTab] = useState<GuideTab>('schema');
  const [copiedExample, setCopiedExample] = useState<GuideTab | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  if (!isOpen) return null;

  const processFile = async (file: File) => {
    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.csv') && !ext.endsWith('.json')) {
      setValidationResult({
        ok: false,
        records: {},
        errors: ['Unsupported file extension. Please upload a .csv or .json file.'],
        warnings: [],
        fileName: file.name,
        format: 'csv',
      });
      return;
    }

    const text = await file.text();
    const result = parseAndValidateNs3File(file.name, text);
    setValidationResult(result);

    if (result.ok) {
      onImportSuccess(result);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleCopyExample = async (tab: 'csv' | 'json') => {
    const text = tab === 'csv' ? NS3_CSV_FORMAT_EXAMPLE : NS3_JSON_FORMAT_EXAMPLE;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedExample(tab);
      setTimeout(() => setCopiedExample(null), 2000);
    } catch {
      // Clipboard API may be blocked in some contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl glass-panel p-6">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
          <div>
            <h2
              id="import-modal-title"
              className="text-lg font-semibold heading-gradient"
            >
              Import Actual NS-3 Simulation Results
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Upload 4-node, 3-flow FlowMonitor CSV or JSON results exported from your NS-3 CSMA, Point-to-Point, and Wi-Fi simulations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setValidationResult(null);
              setDownloadNotice(null);
              onClose();
            }}
            aria-label="Close import dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800/80 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`mt-5 rounded-xl border-2 border-dashed p-6 text-center backdrop-blur-md transition-all ${
            dragActive
              ? 'border-cyan-300 bg-cyan-400/12 shadow-[0_0_24px_rgba(34,211,238,0.18)]'
              : 'border-white/22 bg-white/[0.04]'
          }`}
        >
          <Upload className="mx-auto h-7 w-7 text-cyan-400 drop-shadow-[0_0_10px_rgba(34,211,238,0.6)]" />
          <p className="mt-2.5 text-sm font-medium text-slate-100">
            Drop your NS-3 CSV or JSON file here, or browse from disk
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Supports <span className="font-mono-tabular text-cyan-300">csma</span>,{' '}
            <span className="font-mono-tabular text-cyan-300">p2p</span>, and{' '}
            <span className="font-mono-tabular text-cyan-300">wifi</span> across{' '}
            <span className="font-mono-tabular text-cyan-300">flow1</span>,{' '}
            <span className="font-mono-tabular text-cyan-300">flow2</span>, and{' '}
            <span className="font-mono-tabular text-cyan-300">flow3</span>.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="glow-btn-primary mt-4 px-4 py-2 text-xs font-semibold rounded-lg text-white"
          >
            Select CSV or JSON File
          </button>
        </div>

        {/* Validation Feedback */}
        {validationResult && !validationResult.ok && (
          <div className="mt-4 rounded-xl border border-red-400/45 bg-red-950/45 p-4 text-xs text-red-200">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                <span>Validation failed for {validationResult.fileName}</span>
              </div>
              <span className="text-[11px] font-normal text-red-300/80">
                {validationResult.errors.length}{' '}
                {validationResult.errors.length === 1 ? 'issue' : 'issues'} found
              </span>
            </div>
            <ul className="mt-2.5 max-h-40 overflow-y-auto list-disc pl-5 space-y-1.5 pr-1">
              {validationResult.errors.map((err, i) => (
                <li key={i} className="leading-relaxed">
                  {err}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Expected File Format & Field Types Guide */}
        <div className="mt-5 rounded-xl glass-subpanel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-cyan-300 shrink-0" />
              <span className="text-xs font-semibold text-slate-100">
                Expected Format &amp; Field Data Types
              </span>
            </div>
            <div className="flex items-center gap-1 rounded-lg glass-input p-1">
              <button
                type="button"
                onClick={() => setActiveGuideTab('schema')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  activeGuideTab === 'schema'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Field Types
              </button>
              <button
                type="button"
                onClick={() => setActiveGuideTab('csv')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  activeGuideTab === 'csv'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                CSV Example
              </button>
              <button
                type="button"
                onClick={() => setActiveGuideTab('json')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  activeGuideTab === 'json'
                    ? 'bg-violet-500/20 text-violet-200 border border-violet-400/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                JSON Example
              </button>
            </div>
          </div>

          {activeGuideTab === 'schema' && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-1.5 pr-3 font-medium">Field Name</th>
                    <th className="py-1.5 pr-3 font-medium">Expected Type</th>
                    <th className="py-1.5 font-medium">Allowed Values / Validation Rule</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {REQUIRED_FIELD_SPECS.map((spec) => (
                    <tr key={spec.field}>
                      <td className="py-1.5 pr-3 font-mono-tabular text-cyan-300 whitespace-nowrap">
                        {spec.field}
                      </td>
                      <td className="py-1.5 pr-3 text-slate-200 whitespace-nowrap">
                        {spec.type}
                      </td>
                      <td className="py-1.5 text-slate-400">{spec.rule}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2.5 text-[11px] text-amber-300/90">
                Note: The CSV Template and JSON Template buttons below download populated 9-record DEMO DATA example files ready for import testing.
              </p>
            </div>
          )}

          {(activeGuideTab === 'csv' || activeGuideTab === 'json') && (
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] text-slate-400">
                  Format example reference — replace measurements with your actual NS-3 FlowMonitor output:
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyExample(activeGuideTab)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-400/50 transition-colors shrink-0"
                >
                  {copiedExample === activeGuideTab ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 text-cyan-300" />
                      Copy Format
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-44 overflow-auto rounded-lg border border-white/15 bg-slate-950/55 backdrop-blur-md p-3 text-[11px] font-mono-tabular text-cyan-100/95 leading-relaxed">
                {activeGuideTab === 'csv' ? NS3_CSV_FORMAT_EXAMPLE : NS3_JSON_FORMAT_EXAMPLE}
              </pre>
            </div>
          )}
        </div>

        {/* Download Success Notification */}
        {downloadNotice && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-400/45 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{downloadNotice}</span>
          </div>
        )}

        {/* Schema Templates */}
        <div className="mt-5 pt-4 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-slate-300">
            Download 9-record demo template files (<span className="text-amber-300 font-medium">DEMO DATA</span> · ready to import):
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const filename = downloadNs3CsvTemplate(configs);
                setDownloadNotice(
                  `Downloaded ${filename} (9 DEMO DATA records covering csma, p2p, and wifi across flow1, flow2, and flow3).`
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/18 bg-white/[0.06] backdrop-blur-md text-slate-100 hover:border-cyan-300/70 hover:bg-white/[0.11] hover:shadow-[0_0_12px_rgba(34,211,238,0.2)] transition-all whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-cyan-300" />
              CSV Template
            </button>
            <button
              type="button"
              onClick={() => {
                const filename = downloadNs3JsonTemplate(configs);
                setDownloadNotice(
                  `Downloaded ${filename} (9 DEMO DATA records covering csma, p2p, and wifi across flow1, flow2, and flow3).`
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/18 bg-white/[0.06] backdrop-blur-md text-slate-100 hover:border-violet-300/70 hover:bg-white/[0.11] hover:shadow-[0_0_12px_rgba(167,139,250,0.2)] transition-all whitespace-nowrap shrink-0"
            >
              <FileJson className="h-3.5 w-3.5 text-violet-300" />
              JSON Template
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
