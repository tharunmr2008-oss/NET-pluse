import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Download,
  FileText,
  FlaskConical,
  Info,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CalculatedPerformanceMetrics,
  DataSourceMode,
  FlowId,
  ImportValidationResult,
  LinkConfiguration,
  MediaId,
  RawSimulationRecord,
} from './types/network';
import { computePerformanceMetrics, MEDIA_ORDER } from './utils/calculations';
import { cloneDefaultConfigs, sumFlowPackets } from './utils/defaults';
import { generateDemoSimulationRecords } from './utils/demoGenerator';
import {
  downloadPerformanceReport,
  exportComparisonCsv,
} from './utils/fileHandlers';
import { LandingIntro } from './components/LandingIntro';
import { TopologyModule } from './components/TopologyModule';
import { TransmissionMediaModule } from './components/TransmissionMediaModule';
import { PerformanceModule } from './components/PerformanceModule';
import { ComparisonModule } from './components/ComparisonModule';
import { ImportModal } from './components/ImportModal';
import { Ns3ScriptModal } from './components/Ns3ScriptModal';

const SAVED_CONFIG_STORAGE_KEY = 'netpulse_saved_ns3_config_v1';

function loadPersistedConfigs(): Record<MediaId, LinkConfiguration> {
  try {
    const raw = window.localStorage.getItem(SAVED_CONFIG_STORAGE_KEY);
    if (!raw) return cloneDefaultConfigs();
    const parsed = JSON.parse(raw) as Partial<Record<MediaId, LinkConfiguration>>;
    const base = cloneDefaultConfigs();
    for (const id of MEDIA_ORDER) {
      const candidate = parsed[id];
      if (candidate && Array.isArray(candidate.flows) && candidate.flows.length === 3) {
        base[id] = candidate;
      }
    }
    return base;
  } catch {
    return cloneDefaultConfigs();
  }
}

export default function App() {
  const [showIntro, setShowIntro] = useState(true);
  const [selectedMedia, setSelectedMedia] = useState<MediaId>('csma');
  const [configs, setConfigs] = useState<Record<MediaId, LinkConfiguration>>(() =>
    loadPersistedConfigs()
  );
  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>('empty');
  const [demoRecords, setDemoRecords] = useState<
    Partial<Record<MediaId, RawSimulationRecord>>
  >({});
  const [importedRecords, setImportedRecords] = useState<
    Partial<Record<MediaId, RawSimulationRecord>>
  >({});
  const [importedMeta, setImportedMeta] = useState<{
    fileName: string;
    warnings: string[];
  } | null>(null);
  const [liveTopologyCounts, setLiveTopologyCounts] = useState<Record<FlowId, number>>(() => ({
    flow1: configs.csma.flows[0].packetCount,
    flow2: configs.csma.flows[1].packetCount,
    flow3: configs.csma.flows[2].packetCount,
  }));
  const [configChangeNotice, setConfigChangeNotice] = useState<string | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isScriptModalOpen, setIsScriptModalOpen] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_CONFIG_STORAGE_KEY, JSON.stringify(configs));
    } catch {
      // Ignore storage quota errors
    }
  }, [configs]);

  const activeConfig = configs[selectedMedia];

  const calculatedMetrics = useMemo<
    Partial<Record<MediaId, CalculatedPerformanceMetrics>>
  >(() => {
    if (dataSourceMode === 'demo') {
      const result: Partial<Record<MediaId, CalculatedPerformanceMetrics>> = {};
      for (const id of MEDIA_ORDER) {
        const rec = demoRecords[id];
        if (rec) {
          result[id] = computePerformanceMetrics(rec, 'demo');
        }
      }
      return result;
    }

    if (dataSourceMode === 'imported') {
      const result: Partial<Record<MediaId, CalculatedPerformanceMetrics>> = {};
      for (const id of MEDIA_ORDER) {
        const rec = importedRecords[id];
        if (rec) {
          result[id] = computePerformanceMetrics(rec, 'imported');
        }
      }
      return result;
    }

    return {};
  }, [dataSourceMode, demoRecords, importedRecords]);

  const handleUpdateConfig = (nextConfig: LinkConfiguration) => {
    setConfigs((prev) => ({
      ...prev,
      [selectedMedia]: nextConfig,
    }));
  };

  /**
   * Keeps Flow 1, Flow 2, and Flow 3 packet counts identical across all 3 transmission media
   * for fair cross-medium comparison.
   */
  const handleUpdateFlowPacketCount = (flowId: FlowId, packetCount: number) => {
    setLiveTopologyCounts((prev) => ({
      ...prev,
      [flowId]: packetCount,
    }));
    setConfigs((prev) => {
      const updated = { ...prev };
      for (const id of MEDIA_ORDER) {
        const nextFlows = prev[id].flows.map((f) =>
          f.id === flowId ? { ...f, packetCount } : f
        ) as LinkConfiguration['flows'];
        updated[id] = {
          ...prev[id],
          flows: nextFlows,
          packetCount: sumFlowPackets(nextFlows),
        };
      }
      return updated;
    });
  };

  /**
   * Commits all three flow packet counts from Module 1 Save Configuration
   * to the shared NS-3 simulation configuration across CSMA, P2P, and Wi-Fi.
   */
  const handleSaveFlowPacketCounts = (counts: Record<FlowId, number>) => {
    const prevCounts = configs.csma.flows;
    const changed =
      prevCounts[0].packetCount !== counts.flow1 ||
      prevCounts[1].packetCount !== counts.flow2 ||
      prevCounts[2].packetCount !== counts.flow3;

    setLiveTopologyCounts(counts);

    const updatedConfigs: Record<MediaId, LinkConfiguration> = { ...configs };
    for (const id of MEDIA_ORDER) {
      const nextFlows = configs[id].flows.map((f) => ({
        ...f,
        packetCount: counts[f.id],
      })) as LinkConfiguration['flows'];
      updatedConfigs[id] = {
        ...configs[id],
        flows: nextFlows,
        packetCount: sumFlowPackets(nextFlows),
      };
    }
    setConfigs(updatedConfigs);

    if (changed && dataSourceMode === 'imported') {
      // Do not show stale results from a previous packet count configuration
      setImportedRecords({});
      setImportedMeta(null);
      setDataSourceMode('empty');
      setConfigChangeNotice(
        `Saved updated NS-3 packet configuration (Flow 1: ${counts.flow1.toLocaleString()}, Flow 2: ${counts.flow2.toLocaleString()}, Flow 3: ${counts.flow3.toLocaleString()}). Previous simulation results were cleared — run the updated NS-3 script and import the new FlowMonitor CSV/JSON output.`
      );
    } else if (changed && dataSourceMode === 'demo') {
      // Keep active demo preview aligned with newly saved counts
      setDemoRecords(generateDemoSimulationRecords(updatedConfigs, counts));
      setConfigChangeNotice(null);
    } else {
      setConfigChangeNotice(
        `Saved NS-3 configuration (Flow 1: ${counts.flow1.toLocaleString()}, Flow 2: ${counts.flow2.toLocaleString()}, Flow 3: ${counts.flow3.toLocaleString()} packets). Export/run the updated NS-3 C++ script and import FlowMonitor results to populate graphs, or load demo data to preview.`
      );
    }
  };

  /**
   * Synchronizes shared packet size or measurement duration across all 3 transmission media.
   */
  const handleUpdateSharedTrafficParam = (
    field: 'packetSizeBytes' | 'simulationDurationSec',
    value: number
  ) => {
    setConfigs((prev) => ({
      csma: { ...prev.csma, [field]: value },
      p2p: { ...prev.p2p, [field]: value },
      wifi: { ...prev.wifi, [field]: value },
    }));
  };

  /**
   * Loads deterministic illustrative demo results using current editable topology packet counts
   * without altering the saved NS-3 simulation configuration.
   */
  const handleLoadDemoData = () => {
    const generated = generateDemoSimulationRecords(configs, liveTopologyCounts);
    setImportedRecords({});
    setImportedMeta(null);
    setConfigChangeNotice(null);
    setDemoRecords(generated);
    setDataSourceMode('demo');
  };

  const handleClearResults = () => {
    setDemoRecords({});
    setImportedRecords({});
    setImportedMeta(null);
    setConfigChangeNotice(null);
    setDataSourceMode('empty');
  };

  const handleImportSuccess = (result: ImportValidationResult) => {
    let firstImportedMedia: MediaId | null = null;
    for (const id of MEDIA_ORDER) {
      if (result.records[id]) {
        firstImportedMedia = id;
        break;
      }
    }

    if (result.isDemoData) {
      setImportedRecords({});
      setImportedMeta(null);
      setDemoRecords(result.records);
      setConfigChangeNotice(null);
      setDataSourceMode('demo');
      if (firstImportedMedia && !result.records[selectedMedia]) {
        setSelectedMedia(firstImportedMedia);
      }
      setIsImportModalOpen(false);
      return;
    }

    const nextConfigs = cloneDefaultConfigs();
    for (const id of MEDIA_ORDER) {
      const rec = result.records[id];
      if (rec) {
        nextConfigs[id] = rec.config;
      }
    }

    setConfigs(nextConfigs);
    setLiveTopologyCounts({
      flow1: nextConfigs.csma.flows[0].packetCount,
      flow2: nextConfigs.csma.flows[1].packetCount,
      flow3: nextConfigs.csma.flows[2].packetCount,
    });
    setDemoRecords({});
    setImportedRecords(result.records);
    setImportedMeta({
      fileName: result.fileName,
      warnings: result.warnings,
    });
    setConfigChangeNotice(null);
    setDataSourceMode('imported');
    if (firstImportedMedia && !result.records[selectedMedia]) {
      setSelectedMedia(firstImportedMedia);
    }
    setIsImportModalOpen(false);
  };

  const getProvenanceLabel = () => {
    if (dataSourceMode === 'demo') {
      return 'DEMO DATA – ILLUSTRATIVE ONLY (Deterministic sample values, not actual NS-3 measurements)';
    }
    return `ACTUAL NS-3 DATA (${importedMeta?.fileName ?? 'imported file'})`;
  };

  const handleExportCsv = () => {
    exportComparisonCsv(calculatedMetrics, getProvenanceLabel());
  };

  const handleDownloadReport = () => {
    downloadPerformanceReport(calculatedMetrics, getProvenanceLabel());
  };

  const handleReset = () => {
    const defaults = cloneDefaultConfigs();
    setConfigs(defaults);
    setLiveTopologyCounts({
      flow1: defaults.csma.flows[0].packetCount,
      flow2: defaults.csma.flows[1].packetCount,
      flow3: defaults.csma.flows[2].packetCount,
    });
    try {
      window.localStorage.removeItem(SAVED_CONFIG_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setDemoRecords({});
    setImportedRecords({});
    setImportedMeta(null);
    setConfigChangeNotice(null);
    setDataSourceMode('empty');
    setSelectedMedia('csma');
  };

  const hasComparisonData = Object.keys(calculatedMetrics).length > 0;

  return (
    <div className="relative min-h-screen bg-transparent text-[var(--text-primary)]">
      {/* Premium Glass Atmospheric Backdrop Stage */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-36 left-[8%] h-[540px] w-[540px] rounded-full bg-sky-400/20 blur-[150px] animate-glass-orb" />
        <div className="absolute top-[18%] -right-28 h-[520px] w-[520px] rounded-full bg-violet-500/20 blur-[160px] animate-glass-orb-reverse" />
        <div className="absolute -bottom-32 left-[34%] h-[500px] w-[580px] rounded-full bg-cyan-400/16 blur-[155px] animate-glass-orb" />
        <div className="absolute top-[55%] -left-24 h-[380px] w-[380px] rounded-full bg-indigo-500/18 blur-[135px]" />
        <div className="absolute inset-0 glass-backdrop-grid opacity-80" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      </div>

      {showIntro ? (
        <LandingIntro
          onComplete={() => setShowIntro(false)}
          previewMedia={selectedMedia}
          onSelectPreviewMedia={setSelectedMedia}
        />
      ) : (
        <>
          {/* Top Navigation Bar (3-zone contract) */}
          <header className="sticky top-0 z-20 glass-header">
            <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
              <a
                href="#top"
                className="font-display text-lg font-bold tracking-tight heading-gradient whitespace-nowrap shrink-0"
              >
                NetPulse
              </a>

              <nav
                aria-label="Dashboard Modules"
                className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-200/90"
              >
                <a
                  href="#module-topology"
                  className="hover:text-cyan-200 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Topology
                </a>
                <a
                  href="#module-media"
                  className="hover:text-cyan-200 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Transmission Media
                </a>
                <a
                  href="#module-performance"
                  className="hover:text-cyan-200 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Performance
                </a>
                <a
                  href="#module-comparison"
                  className="hover:text-cyan-200 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Comparison
                </a>
              </nav>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleLoadDemoData}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-300/40 bg-amber-400/10 backdrop-blur-md text-amber-100 hover:border-amber-200/70 hover:bg-amber-400/15 hover:shadow-[0_0_16px_rgba(251,191,36,0.22)] transition-all whitespace-nowrap shrink-0"
                >
                  <FlaskConical className="h-3.5 w-3.5 text-amber-300" />
                  Load Demo Data
                </button>
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  className="glow-btn-primary px-4 py-2 text-xs font-semibold rounded-lg text-white whitespace-nowrap shrink-0"
                >
                  Import NS-3 Results
                </button>
              </div>
            </div>
          </header>

          <main
            id="top"
            className="relative z-10 max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6"
          >
            {/* Project Title & Workspace Action Toolbar */}
            <div className="glass-panel rounded-2xl p-6">
              <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5">
                <div className="max-w-3xl">
                  <p className="text-xs font-medium text-cyan-200/90">
                    Computer Networks Capstone Project · 4-Node / 3-Flow NS-3 Link Analysis
                  </p>
                  <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mt-1 heading-gradient">
                    NetPulse
                  </h1>
                  <p className="text-sm text-slate-200/90 mt-1.5">
                    Twisted Pair (CSMA) · Fiber Optic (Point-to-Point) · Wireless (Wi-Fi)
                  </p>
                </div>

                {/* Functional Controls */}
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsScriptModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-white/18 bg-white/[0.06] backdrop-blur-md text-cyan-100 hover:border-cyan-300/60 hover:bg-white/[0.11] hover:shadow-[0_0_16px_rgba(34,211,238,0.22)] transition-all whitespace-nowrap shrink-0"
                  >
                    <Code2 className="h-4 w-4 text-cyan-300" />
                    NS-3 C++ Script
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsImportModalOpen(true)}
                    className="glow-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg text-white whitespace-nowrap shrink-0"
                  >
                    <Upload className="h-4 w-4" />
                    Import CSV / JSON
                  </button>

                  <button
                    type="button"
                    onClick={handleLoadDemoData}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-amber-300/40 bg-amber-400/10 backdrop-blur-md text-amber-100 hover:border-amber-200/70 hover:bg-amber-400/16 hover:shadow-[0_0_16px_rgba(251,191,36,0.24)] transition-all whitespace-nowrap shrink-0"
                  >
                    <FlaskConical className="h-4 w-4 text-amber-300" />
                    Load Demo Data
                  </button>

                  <button
                    type="button"
                    disabled={!hasComparisonData}
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-white/16 bg-white/[0.06] backdrop-blur-md text-slate-100 hover:border-violet-300/60 hover:bg-white/[0.1] hover:shadow-[0_0_16px_rgba(167,139,250,0.24)] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:shadow-none transition-all whitespace-nowrap shrink-0"
                  >
                    <Download className="h-4 w-4 text-violet-300" />
                    Export CSV
                  </button>

                  <button
                    type="button"
                    disabled={!hasComparisonData}
                    onClick={handleDownloadReport}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-cyan-300/35 bg-cyan-400/10 backdrop-blur-md text-cyan-100 hover:border-cyan-200/70 hover:bg-cyan-400/18 hover:shadow-[0_0_18px_rgba(34,211,238,0.28)] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:shadow-none transition-all whitespace-nowrap shrink-0"
                  >
                    <FileText className="h-4 w-4 text-cyan-300" />
                    Download Report
                  </button>

                  <button
                    type="button"
                    disabled={dataSourceMode === 'empty'}
                    onClick={handleClearResults}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-400/35 bg-rose-500/10 backdrop-blur-md text-rose-100 hover:border-rose-300/65 hover:bg-rose-500/18 hover:shadow-[0_0_14px_rgba(244,63,94,0.2)] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:shadow-none transition-all whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-4 w-4 text-rose-300" />
                    Clear Results
                  </button>

                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-white/15 bg-white/[0.05] backdrop-blur-md text-slate-200 hover:text-white hover:border-white/35 hover:bg-white/[0.1] transition-all whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reset
                  </button>
                </div>
              </div>

              {/* Data Provenance Banner */}
              {dataSourceMode === 'imported' && importedMeta ? (
                <div
                  role="status"
                  className="mt-5 rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] backdrop-blur-md px-4 py-3 text-xs text-[var(--color-success-text)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                      <span>
                        <span className="font-bold">ACTUAL NS-3 DATA</span> · File:{' '}
                        <span className="font-mono-tabular text-white">{importedMeta.fileName}</span> · Models loaded:{' '}
                        <span className="font-semibold text-white">
                          {Object.keys(importedRecords).length} of 3
                        </span>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearResults}
                      className="px-2.5 py-1 rounded-md border border-emerald-300/35 bg-white/10 text-emerald-100 hover:text-white text-[11px] font-medium whitespace-nowrap shrink-0"
                    >
                      Clear Results
                    </button>
                  </div>
                  {importedMeta.warnings.length > 0 && (
                    <ul className="mt-1.5 list-disc pl-6 space-y-0.5 text-amber-200">
                      {importedMeta.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : dataSourceMode === 'empty' ? (
                <div
                  role="status"
                  className="mt-5 rounded-xl glass-subpanel px-4 py-3 flex items-start sm:items-center gap-2.5 text-xs text-slate-200"
                >
                  <Info className="h-4 w-4 shrink-0 text-cyan-300 mt-0.5 sm:mt-0" />
                  <span>
                    {configChangeNotice ? (
                      <span className="text-cyan-200">{configChangeNotice}</span>
                    ) : (
                      <>
                        <strong className="text-amber-300">No Simulation Results Available.</strong> Direct <code className="text-cyan-300">ns-3</code> execution is not connected in this browser sandbox. Import FlowMonitor CSV/JSON output for actual NS-3 results, or click <strong className="text-amber-300">Load Demo Data</strong> to preview the dashboard with illustrative sample values.
                      </>
                    )}
                  </span>
                </div>
              ) : null}
            </div>

            {/* MODULE 1: NETWORK TOPOLOGY */}
            <TopologyModule
              selectedMedia={selectedMedia}
              config={activeConfig}
              dataSourceMode={dataSourceMode}
              activeMetrics={calculatedMetrics[selectedMedia]}
              onSaveFlowPacketCounts={handleSaveFlowPacketCounts}
              onDraftPacketCountsChange={setLiveTopologyCounts}
              onOpenScriptModal={() => setIsScriptModalOpen(true)}
            />

            {/* MODULE 2: TRANSMISSION MEDIA */}
            <TransmissionMediaModule
              selectedMedia={selectedMedia}
              onSelectMedia={setSelectedMedia}
              config={activeConfig}
              onUpdateConfig={handleUpdateConfig}
              onUpdateFlowPacketCount={handleUpdateFlowPacketCount}
              onUpdateSharedTrafficParam={handleUpdateSharedTrafficParam}
              dataSourceMode={dataSourceMode}
            />

            {/* MODULE 3: PERFORMANCE MEASUREMENT */}
            <PerformanceModule
              selectedMedia={selectedMedia}
              onSelectMedia={setSelectedMedia}
              config={activeConfig}
              metricsMap={calculatedMetrics}
              dataSourceMode={dataSourceMode}
              onOpenImport={() => setIsImportModalOpen(true)}
              onOpenScriptModal={() => setIsScriptModalOpen(true)}
              onLoadDemoData={handleLoadDemoData}
            />

            {/* MODULE 4: RESULT COMPARISON */}
            <ComparisonModule
              metricsMap={calculatedMetrics}
              dataSourceMode={dataSourceMode}
              selectedMedia={selectedMedia}
              onSelectMedia={setSelectedMedia}
            />
          </main>

          <footer className="relative z-10 max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 border-t border-cyan-500/15 text-xs text-slate-400 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>
              NS-3 4-Node Link Models: Twisted Pair (ns3::CsmaChannel) · Fiber Optic (ns3::PointToPointChannel) · Wireless (ns3::YansWifiChannel)
            </span>
            <button
              type="button"
              onClick={() => setShowIntro(true)}
              className="text-cyan-300/80 hover:text-cyan-200 hover:underline self-start sm:self-auto"
            >
              Replay Intro Screen
            </button>
          </footer>

          <ImportModal
            isOpen={isImportModalOpen}
            onClose={() => setIsImportModalOpen(false)}
            onImportSuccess={handleImportSuccess}
            configs={configs}
          />

          <Ns3ScriptModal
            isOpen={isScriptModalOpen}
            onClose={() => setIsScriptModalOpen(false)}
            configs={configs}
            onOpenImport={() => setIsImportModalOpen(true)}
          />
        </>
      )}
    </div>
  );
}
