import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Code2, Copy, Download, Upload, X } from 'lucide-react';
import { LinkConfiguration, MediaId } from '../types/network';
import { generateNs3FourNodeScript } from '../utils/ns3ScriptGenerator';
import { triggerDownload } from '../utils/fileHandlers';

interface Ns3ScriptModalProps {
  isOpen: boolean;
  onClose: () => void;
  configs: Record<MediaId, LinkConfiguration>;
  onOpenImport: () => void;
}

export const Ns3ScriptModal: React.FC<Ns3ScriptModalProps> = ({
  isOpen,
  onClose,
  configs,
  onOpenImport,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const scriptText = useMemo(() => generateNs3FourNodeScript(configs), [configs]);

  if (!isOpen) return null;

  const shared = configs.csma;
  const f1 = shared.flows[0].packetCount;
  const f2 = shared.flows[1].packetCount;
  const f3 = shared.flows[2].packetCount;
  const runCommand = `./ns3 run "scratch/netpulse_4node_3flow --flow1Packets=${f1} --flow2Packets=${f2} --flow3Packets=${f3} --packetSize=${shared.packetSizeBytes} --duration=${shared.simulationDurationSec}"`;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard blocked fallback
    }
  };

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText(runCommand);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard blocked fallback
    }
  };

  const handleDownload = () => {
    triggerDownload('netpulse_4node_3flow.cc', scriptText, 'text/plain;charset=utf-8;');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ns3-script-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl glass-panel p-6">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-cyan-300">
              <Code2 className="h-4 w-4" />
              <span>Synchronized NS-3 Simulation Configuration & C++ Runner Script</span>
            </div>
            <h2
              id="ns3-script-modal-title"
              className="text-lg font-semibold heading-gradient mt-0.5"
            >
              netpulse_4node_3flow.cc — 4 Computers & 3 Traffic Flows
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Saved packet counts: Flow 1 (<strong className="text-cyan-300">{f1.toLocaleString()}</strong> pkts), Flow 2 (
              <strong className="text-sky-300">{f2.toLocaleString()}</strong> pkts), Flow 3 (
              <strong className="text-violet-300">{f3.toLocaleString()}</strong> pkts) ·{' '}
              {shared.packetSizeBytes} B · {shared.simulationDurationSec}s across CSMA, 3-link P2P chain, and Wi-Fi.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close NS-3 script dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800/80 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Honest NS-3 Execution Connection Status */}
        <div className="mt-4 rounded-xl border border-amber-400/35 bg-amber-950/35 px-4 py-3 text-xs text-amber-100 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <div>
            <p className="font-semibold text-amber-200">
              NS-3 Direct Execution Status: Not Connected in This Web Container
            </p>
            <p className="mt-0.5 text-amber-100/90 leading-relaxed">
              The <code className="text-amber-200">ns-3</code> C++ simulator is not installed on this preview host, and a backend execution service (e.g. an Express <code className="text-amber-200">POST /api/ns3/run</code> route invoking <code className="text-amber-200">./ns3 run</code> on a machine with ns-3 compiled) is not connected. To run with your saved packet counts, download <code className="text-cyan-300">netpulse_4node_3flow.cc</code>, run the command below in your NS-3 workspace, and import the generated <code className="text-emerald-300">ns3_4node_results.csv</code>.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex-1 rounded-lg glass-input px-3 py-2 font-mono-tabular text-slate-200 overflow-x-auto flex items-center justify-between gap-2">
            <code className="text-cyan-200 whitespace-nowrap">{runCommand}</code>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="shrink-0 rounded px-2 py-1 text-[11px] border border-white/18 bg-white/10 text-cyan-100 hover:border-cyan-300"
            >
              {copiedCmd ? 'Copied Cmd' : 'Copy Cmd'}
            </button>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/18 bg-white/[0.06] backdrop-blur-md text-slate-100 hover:border-cyan-300/70 hover:bg-white/[0.11] transition-all"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-cyan-300" />}
              {copiedCode ? 'Copied' : 'Copy Code'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="glow-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg text-white"
            >
              <Download className="h-3.5 w-3.5" />
              Download .cc
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImport();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-300/40 bg-emerald-400/12 backdrop-blur-md text-emerald-100 hover:border-emerald-200 transition-all"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Results
            </button>
          </div>
        </div>

        <pre className="mt-4 flex-1 overflow-auto rounded-xl border border-white/15 bg-slate-950/55 backdrop-blur-md p-4 text-[11.5px] leading-relaxed font-mono-tabular text-slate-100">
          <code>{scriptText}</code>
        </pre>
      </div>
    </div>
  );
};
