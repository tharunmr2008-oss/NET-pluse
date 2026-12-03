import React from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Code2,
  FlaskConical,
  Gauge,
  Send,
  Timer,
  Upload,
} from 'lucide-react';
import {
  CalculatedPerformanceMetrics,
  DataSourceMode,
  LinkConfiguration,
  MediaId,
} from '../types/network';
import { MEDIA_METADATA, MEDIA_ORDER } from '../utils/calculations';

interface PerformanceModuleProps {
  selectedMedia: MediaId;
  onSelectMedia: (media: MediaId) => void;
  config: LinkConfiguration;
  metricsMap: Partial<Record<MediaId, CalculatedPerformanceMetrics>>;
  dataSourceMode: DataSourceMode;
  onOpenImport: () => void;
  onOpenScriptModal: () => void;
  onLoadDemoData: () => void;
}

export const PerformanceModule: React.FC<PerformanceModuleProps> = ({
  selectedMedia,
  onSelectMedia,
  config,
  metricsMap,
  dataSourceMode,
  onOpenImport,
  onOpenScriptModal,
  onLoadDemoData,
}) => {
  const activeMetrics = metricsMap[selectedMedia];
  const meta = MEDIA_METADATA[selectedMedia];
  const isDemo = dataSourceMode === 'demo';
  const hasResults = (dataSourceMode === 'imported' || dataSourceMode === 'demo') && Boolean(activeMetrics);

  return (
    <section id="module-performance" className="glass-panel rounded-2xl p-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
        <div>
          <p className="text-xs font-medium text-cyan-300/80">
            {isDemo
              ? 'Module 3 · Demonstration Results (Illustrative Only · Overall & Per-Flow)'
              : 'Module 3 · Actual NS-3 Simulation Results (Overall & Per-Flow)'}
          </p>
          <h2 className="text-xl font-semibold tracking-tight mt-0.5 heading-gradient">
            Performance Measurement
          </h2>
        </div>

        {/* Segmented Media Switcher */}
        <div className="flex items-center gap-1 p-1 glass-input rounded-lg self-start md:self-auto">
          {MEDIA_ORDER.map((id) => {
            const isActive = selectedMedia === id;
            const hasData = Boolean(metricsMap[id]);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectMedia(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-cyan-400/20 text-cyan-100 border border-cyan-300/50 shadow-[0_0_12px_rgba(34,211,238,0.22)]'
                    : 'text-slate-300 hover:text-white border border-transparent'
                }`}
              >
                {MEDIA_METADATA[id].name}
                {!hasData ? ' (No results)' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {!hasResults || !activeMetrics ? (
        <div className="py-10 text-center">
          <p className="text-base font-semibold text-amber-300">
            No Simulation Results Available
          </p>
          <p className="text-xs text-slate-300 mt-1.5 max-w-xl mx-auto leading-relaxed">
            {dataSourceMode === 'empty'
              ? `No NS-3 FlowMonitor output has been imported for ${meta.shortName}. Configuration values (Flow 1: ${config.flows[0].packetCount.toLocaleString()}, Flow 2: ${config.flows[1].packetCount.toLocaleString()}, Flow 3: ${config.flows[2].packetCount.toLocaleString()} packets) are saved as input setup only. Import real NS-3 output or click Load Demo Data to preview with illustrative sample values.`
              : `The imported file did not include simulation results for ${meta.shortName}.`}
          </p>
          <p className="text-[11px] text-slate-400 mt-2 max-w-xl mx-auto">
            Direct NS-3 execution is not connected in this browser sandbox (an NS-3 backend runner API + installed ns-3 binary is required).
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenImport}
              className="glow-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg text-white whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              Import NS-3 Results (CSV / JSON)
            </button>
            <button
              type="button"
              onClick={onLoadDemoData}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-amber-300/40 bg-amber-400/10 backdrop-blur-md text-amber-100 hover:border-amber-200/70 hover:bg-amber-400/18 hover:shadow-[0_0_16px_rgba(251,191,36,0.22)] transition-all whitespace-nowrap shrink-0"
            >
              <FlaskConical className="h-3.5 w-3.5 text-amber-300" />
              Load Demo Data
            </button>
            <button
              type="button"
              onClick={onOpenScriptModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-white/16 bg-white/[0.06] backdrop-blur-md text-slate-100 hover:border-cyan-300/60 hover:bg-white/[0.11] hover:shadow-[0_0_16px_rgba(34,211,238,0.2)] transition-all whitespace-nowrap shrink-0"
            >
              <Code2 className="h-3.5 w-3.5 text-cyan-300" />
              View NS-3 Script & Integration Info
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Source Attribution Line */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <span className="font-semibold text-slate-100">{meta.shortName}</span>
              <span aria-hidden="true" className="text-cyan-400/60">·</span>
              <span className="font-mono-tabular text-cyan-300">{meta.ns3ChannelClass}</span>
              <span aria-hidden="true" className="text-cyan-400/60">·</span>
              <span className="font-mono-tabular">
                {activeMetrics.config.packetSizeBytes} B · Duration {activeMetrics.measurementDurationSec} s
              </span>
            </div>
            {isDemo ? (
              <span className="rounded-md border border-amber-400/45 bg-amber-950/45 px-2.5 py-1 font-semibold text-amber-200">
                DEMO DATA – ILLUSTRATIVE ONLY
              </span>
            ) : (
              <span className="rounded-md border border-emerald-400/45 bg-emerald-950/45 px-2.5 py-1 font-semibold text-emerald-300">
                ACTUAL NS-3 DATA
              </span>
            )}
          </div>

          {/* Overall Network Packet Counts */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="glass-subpanel rounded-xl p-4 hover:border-cyan-400/40 transition-colors">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400">Overall Transmitted Packets</p>
                <Send className="h-4 w-4 text-cyan-400 drop-shadow-[0_0_8px_rgba(34,211,238,0.65)]" />
              </div>
              <p className="text-2xl font-semibold font-mono-tabular text-slate-50 mt-2">
                {activeMetrics.transmittedPackets.toLocaleString()}
              </p>
            </div>

            <div className="glass-subpanel rounded-xl p-4 hover:border-cyan-400/40 transition-colors">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400">Overall Received Packets</p>
                <CheckCircle2 className="h-4 w-4 text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
              </div>
              <p className="text-2xl font-semibold font-mono-tabular text-slate-50 mt-2">
                {activeMetrics.receivedPackets.toLocaleString()}
              </p>
            </div>

            <div className="glass-subpanel rounded-xl p-4 hover:border-cyan-400/40 transition-colors">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400">Overall Lost Packets</p>
                <AlertOctagon className="h-4 w-4 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]" />
              </div>
              <p className="text-2xl font-semibold font-mono-tabular text-slate-50 mt-2">
                {activeMetrics.lostPackets.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Overall Primary KPI Cards */}
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-cyan-300/30 bg-gradient-to-br from-cyan-400/14 via-white/[0.05] to-slate-900/30 backdrop-blur-md p-5 shadow-[0_10px_28px_-14px_rgba(6,182,212,0.3),inset_0_1px_0_rgba(255,255,255,0.2)]">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-cyan-100">Overall Average Delay</p>
                <Timer className="h-5 w-5 text-cyan-300 drop-shadow-[0_0_10px_rgba(34,211,238,0.8)]" />
              </div>
              <p className="text-3xl font-bold font-mono-tabular text-white mt-2">
                {activeMetrics.averageDelayMs.toFixed(3)}
                <span className="text-sm font-normal text-cyan-200 ml-1.5">ms</span>
              </p>
              <p className="text-xs text-slate-300/80 mt-1">Weighted mean across active flows</p>
            </div>

            <div className="rounded-xl border border-violet-300/30 bg-gradient-to-br from-violet-400/14 via-white/[0.05] to-slate-900/30 backdrop-blur-md p-5 shadow-[0_10px_28px_-14px_rgba(139,92,246,0.3),inset_0_1px_0_rgba(255,255,255,0.2)]">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-violet-100">Overall Packet Loss</p>
                <Activity className="h-5 w-5 text-violet-300 drop-shadow-[0_0_10px_rgba(167,139,250,0.8)]" />
              </div>
              <p className="text-3xl font-bold font-mono-tabular text-white mt-2">
                {activeMetrics.packetLossPercent.toFixed(2)}
                <span className="text-sm font-normal text-violet-200 ml-1">%</span>
              </p>
              <p className="text-xs text-slate-300/80 mt-1">Total dropped over transmitted</p>
            </div>

            <div className="rounded-xl border border-sky-300/30 bg-gradient-to-br from-sky-400/14 via-white/[0.05] to-slate-900/30 backdrop-blur-md p-5 shadow-[0_10px_28px_-14px_rgba(59,130,246,0.3),inset_0_1px_0_rgba(255,255,255,0.2)]">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-sky-100">Overall Throughput</p>
                <Gauge className="h-5 w-5 text-sky-300 drop-shadow-[0_0_10px_rgba(96,165,250,0.8)]" />
              </div>
              <p className="text-3xl font-bold font-mono-tabular text-white mt-2">
                {activeMetrics.throughputMbps.toFixed(3)}
                <span className="text-sm font-normal text-sky-200 ml-1.5">Mbps</span>
              </p>
              <p className="text-xs text-slate-300/80 mt-1">Aggregate received bit rate</p>
            </div>
          </div>

          {/* Individual Flow Statistics */}
          <div className="mt-5 pt-4 border-t border-[var(--border-hairline)]">
            <h3 className="text-sm font-semibold text-slate-100 mb-3">
              Individual Flow Simulation Results ({meta.shortName})
            </h3>
            {activeMetrics.flows.length === 0 ? (
              <div className="glass-subpanel rounded-xl p-4 text-xs text-amber-300">
                No per-flow simulation results available in this file (aggregate media-level totals only). Include{' '}
                <code className="text-cyan-300">flow_id</code> (<code className="text-cyan-300">flow1</code>, <code className="text-cyan-300">flow2</code>, <code className="text-cyan-300">flow3</code>) rows to view individual flow statistics.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {config.flows.map((cfgFlow) => {
                  const flow = activeMetrics.flows.find((f) => f.flowId === cfgFlow.id);
                  if (!flow) {
                    return (
                      <div
                        key={cfgFlow.id}
                        className="glass-subpanel rounded-xl p-4 border border-slate-800"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                          <span className="text-xs font-semibold text-slate-200">
                            {cfgFlow.label} (Node {cfgFlow.sourceNodeIndex} → Node {cfgFlow.destNodeIndex})
                          </span>
                        </div>
                        <p className="text-xs font-medium text-amber-300 mt-3">
                          No Simulation Results Available
                        </p>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={flow.flowId}
                      className="glass-subpanel rounded-xl p-4 border border-cyan-500/20"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                        <span className="text-xs font-semibold text-cyan-200">
                          {flow.label}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-slate-300">
                          {flow.sourceIp} → {flow.destIp}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-2">
                        {flow.sourceNodeName} → {flow.destNodeName}
                      </p>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-400 block">Tx / Rx</span>
                          <span className="font-mono-tabular font-semibold text-slate-100">
                            {flow.transmittedPackets.toLocaleString()} / {flow.receivedPackets.toLocaleString()}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-400 block">Avg Delay</span>
                          <span className="font-mono-tabular font-semibold text-cyan-300">
                            {flow.averageDelayMs.toFixed(3)} ms
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-400 block">Loss</span>
                          <span className="font-mono-tabular font-semibold text-violet-300">
                            {flow.packetLossPercent.toFixed(2)}%
                          </span>
                        </div>
                      </div>
                      <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
                        <span className="text-slate-400">
                          Lost: <span className="font-mono-tabular text-amber-300">{flow.lostPackets.toLocaleString()}</span>
                        </span>
                        <span className="font-mono-tabular font-semibold text-white">
                          {flow.throughputMbps.toFixed(3)} Mbps
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Transparent Formula Verification */}
          <div className="mt-5 pt-4 border-t border-[var(--border-hairline)] grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="glass-subpanel rounded-xl px-4 py-3">
              <p className="font-medium text-cyan-200">Packet Loss (%) Formula</p>
              <p className="font-mono-tabular text-slate-300 mt-1">
                ((Transmitted − Received) / Transmitted) × 100
              </p>
              <p className="font-mono-tabular text-slate-400 mt-1">
                = (({activeMetrics.transmittedPackets.toLocaleString()} −{' '}
                {activeMetrics.receivedPackets.toLocaleString()}) /{' '}
                {activeMetrics.transmittedPackets.toLocaleString()}) × 100 ={' '}
                <span className="font-semibold text-white">
                  {activeMetrics.packetLossPercent.toFixed(2)}%
                </span>
              </p>
            </div>

            <div className="glass-subpanel rounded-xl px-4 py-3">
              <p className="font-medium text-cyan-200">Throughput (Mbps) Formula</p>
              <p className="font-mono-tabular text-slate-300 mt-1">
                (Received Bytes × 8) / (Measurement Duration × 1,000,000)
              </p>
              <p className="font-mono-tabular text-slate-400 mt-1">
                = ({activeMetrics.receivedBytes.toLocaleString()} × 8) / (
                {activeMetrics.measurementDurationSec} × 1,000,000) ={' '}
                <span className="font-semibold text-white">
                  {activeMetrics.throughputMbps.toFixed(3)} Mbps
                </span>
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
