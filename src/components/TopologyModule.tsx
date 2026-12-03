import React, { useEffect, useState } from 'react';
import { CheckCircle2, Code2, Minus, Pause, Play, Plus, RotateCcw, Save, Wifi } from 'lucide-react';
import {
  CalculatedFlowMetrics,
  CalculatedPerformanceMetrics,
  DataSourceMode,
  FlowId,
  LinkConfiguration,
  MediaId,
} from '../types/network';
import { MEDIA_METADATA } from '../utils/calculations';
import { FOUR_NODES } from '../utils/defaults';

interface TopologyModuleProps {
  selectedMedia: MediaId;
  config: LinkConfiguration;
  dataSourceMode: DataSourceMode;
  activeMetrics?: CalculatedPerformanceMetrics;
  onSaveFlowPacketCounts: (counts: Record<FlowId, number>) => void;
  onDraftPacketCountsChange?: (counts: Record<FlowId, number>) => void;
  onOpenScriptModal: () => void;
}

function parsePositiveInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  return parsed;
}

const MEDIUM_TITLES: Record<MediaId, string> = {
  csma: 'Twisted Pair – CSMA',
  p2p: 'Fiber Optic – Point-to-Point',
  wifi: 'Wireless – Wi-Fi',
};

const NODE_CENTERS = [115, 358, 602, 845]; // X positions for Node 0..3 inside 960px SVG

export const TopologyModule: React.FC<TopologyModuleProps> = ({
  selectedMedia,
  config,
  dataSourceMode,
  activeMetrics,
  onSaveFlowPacketCounts,
  onDraftPacketCountsChange,
  onOpenScriptModal,
}) => {
  const meta = MEDIA_METADATA[selectedMedia];
  const hasActiveResults =
    (dataSourceMode === 'imported' || dataSourceMode === 'demo') && Boolean(activeMetrics);
  const isDemoMode = dataSourceMode === 'demo' && Boolean(activeMetrics);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackElapsedSec, setPlaybackElapsedSec] = useState(0);
  const [draftValues, setDraftValues] = useState<Record<FlowId, string>>(() => ({
    flow1: String(config.flows[0].packetCount),
    flow2: String(config.flows[1].packetCount),
    flow3: String(config.flows[2].packetCount),
  }));
  const [justSaved, setJustSaved] = useState(false);

  // Sync draft inputs whenever saved configuration changes externally (Reset, Import, Module 2)
  useEffect(() => {
    setDraftValues({
      flow1: String(config.flows[0].packetCount),
      flow2: String(config.flows[1].packetCount),
      flow3: String(config.flows[2].packetCount),
    });
  }, [
    config.flows[0].packetCount,
    config.flows[1].packetCount,
    config.flows[2].packetCount,
  ]);

  const durationSec = Math.max(1, activeMetrics?.measurementDurationSec ?? config.simulationDurationSec);

  // Automatically start simulation playback when actual or demo results are loaded
  useEffect(() => {
    if (hasActiveResults) {
      setPlaybackElapsedSec(0);
      setIsPlaying(true);
    } else {
      setIsPlaying(false);
      setPlaybackElapsedSec(0);
    }
  }, [hasActiveResults, selectedMedia, activeMetrics]);

  // Real-time playback timer during simulation playback
  useEffect(() => {
    if (!hasActiveResults || !isPlaying) return;
    let lastTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      setPlaybackElapsedSec((prev) => {
        const next = prev + dt;
        if (next >= durationSec) {
          return 0; // loop continuous playback while playing
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasActiveResults, isPlaying, durationSec]);

  const showAnimatedPackets = hasActiveResults && isPlaying;
  const playbackProgressPct = hasActiveResults
    ? Math.min(100, (playbackElapsedSec / durationSec) * 100)
    : 0;

  const flows = config.flows;
  const parsedDrafts: Record<FlowId, number | null> = {
    flow1: parsePositiveInteger(draftValues.flow1),
    flow2: parsePositiveInteger(draftValues.flow2),
    flow3: parsePositiveInteger(draftValues.flow3),
  };
  const allValid =
    parsedDrafts.flow1 !== null &&
    parsedDrafts.flow2 !== null &&
    parsedDrafts.flow3 !== null;

  const hasUnsavedChanges =
    parsedDrafts.flow1 !== flows[0].packetCount ||
    parsedDrafts.flow2 !== flows[1].packetCount ||
    parsedDrafts.flow3 !== flows[2].packetCount;

  const liveTotalPackets =
    (parsedDrafts.flow1 ?? flows[0].packetCount) +
    (parsedDrafts.flow2 ?? flows[1].packetCount) +
    (parsedDrafts.flow3 ?? flows[2].packetCount);

  const emitDraftCounts = (nextDrafts: Record<FlowId, string>) => {
    if (!onDraftPacketCountsChange) return;
    onDraftPacketCountsChange({
      flow1: parsePositiveInteger(nextDrafts.flow1) ?? flows[0].packetCount,
      flow2: parsePositiveInteger(nextDrafts.flow2) ?? flows[1].packetCount,
      flow3: parsePositiveInteger(nextDrafts.flow3) ?? flows[2].packetCount,
    });
  };

  const handleDraftChange = (flowId: FlowId, raw: string) => {
    setJustSaved(false);
    const nextDrafts = { ...draftValues, [flowId]: raw };
    setDraftValues(nextDrafts);
    emitDraftCounts(nextDrafts);
  };

  const handleStep = (flowId: FlowId, delta: number) => {
    const current = parsedDrafts[flowId] ?? flows.find((f) => f.id === flowId)?.packetCount ?? 1000;
    const next = Math.max(1, current + delta);
    setJustSaved(false);
    const nextDrafts = { ...draftValues, [flowId]: String(next) };
    setDraftValues(nextDrafts);
    emitDraftCounts(nextDrafts);
  };

  const handleSaveConfiguration = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allValid) return;
    onSaveFlowPacketCounts({
      flow1: parsedDrafts.flow1!,
      flow2: parsedDrafts.flow2!,
      flow3: parsedDrafts.flow3!,
    });
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 3000);
  };

  const flowMetricsMap = new Map<FlowId, CalculatedFlowMetrics>();
  if (activeMetrics?.flows) {
    for (const fm of activeMetrics.flows) {
      flowMetricsMap.set(fm.flowId, fm);
    }
  }

  const renderComputerNode = (nodeIdx: number) => {
    const node = FOUR_NODES[nodeIdx];
    const x = NODE_CENTERS[nodeIdx];
    const ipText =
      selectedMedia === 'p2p' ? node.p2pInterfaces : node.csmaWifiIp;

    const strokeColor =
      nodeIdx === 0
        ? '#22d3ee'
        : nodeIdx === 1
        ? '#38bdf8'
        : nodeIdx === 2
        ? '#818cf8'
        : '#a78bfa';

    const badgeText =
      nodeIdx === 0
        ? 'TX 1'
        : nodeIdx === 1
        ? 'RX 1 · TX 2'
        : nodeIdx === 2
        ? 'RX 2 · TX 3'
        : 'RX 3';

    return (
      <g key={node.index} transform={`translate(${x - 82}, 102)`} filter="url(#glow-soft)">
        {/* Ambient node halo */}
        <rect
          x="0"
          y="0"
          width="164"
          height="156"
          rx="12"
          fill="rgba(15, 23, 42, 0.56)"
          stroke={strokeColor}
          strokeWidth="1.9"
        />

        {/* Top Role Indicator */}
        <text
          x="12"
          y="20"
          fontSize="10"
          fontWeight="700"
          fill={strokeColor}
          fontFamily="IBM Plex Mono, monospace"
        >
          {node.nodeLabel.toUpperCase()}
        </text>
        <text
          x="152"
          y="20"
          textAnchor="end"
          fontSize="9"
          fontWeight="600"
          fill="#cbd5e1"
          fontFamily="IBM Plex Mono, monospace"
        >
          {badgeText}
        </text>

        {/* Detailed Computer Workstation Icon */}
        <g transform="translate(50, 31)">
          {/* Monitor bezel */}
          <rect
            x="4"
            y="0"
            width="56"
            height="36"
            rx="4"
            fill="#071936"
            stroke={strokeColor}
            strokeWidth="1.6"
          />
          {/* Monitor screen */}
          <rect x="9" y="5" width="46" height="26" rx="2" fill="#0d2a4d" />
          {/* Screen waveform / packet pulse line */}
          <path
            d="M 14 19 L 22 19 L 26 12 L 31 24 L 36 15 L 41 19 L 50 19"
            fill="none"
            stroke={strokeColor}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Stand & Base */}
          <line x1="32" y1="36" x2="32" y2="43" stroke={strokeColor} strokeWidth="2.4" />
          <rect x="14" y="43" width="36" height="5" rx="2" fill="#0f294a" stroke={strokeColor} strokeWidth="1.2" />
          {/* Small Desktop Chassis Indicator */}
          <circle cx="52" cy="45.5" r="1.4" fill="#34d399" />
        </g>

        {/* Wi-Fi Antenna Waves on Node when Wireless selected */}
        {selectedMedia === 'wifi' && (
          <g transform="translate(128, 30)" opacity="0.9">
            <path d="M 4 14 Q 10 8 16 14" fill="none" stroke="#a78bfa" strokeWidth="1.4" />
            <path d="M 1 10 Q 10 2 19 10" fill="none" stroke="#22d3ee" strokeWidth="1.3" />
            <circle cx="10" cy="18" r="2" fill="#c4b5fd" />
          </g>
        )}

        {/* Computer Name */}
        <text
          x="82"
          y="100"
          textAnchor="middle"
          fontSize="12.5"
          fontWeight="600"
          fill="#f8fafc"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {node.nodeLabel} – {node.computerName}
        </text>

        {/* IP Address */}
        <text
          x="82"
          y="119"
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="500"
          fill="#67e8f9"
          fontFamily="IBM Plex Mono, monospace"
        >
          {ipText}
        </text>

        {/* NS-3 Device Label */}
        <text
          x="82"
          y="139"
          textAnchor="middle"
          fontSize="9.5"
          fill="#94a3b8"
          fontFamily="IBM Plex Mono, monospace"
        >
          {meta.ns3DeviceClass}
        </text>
      </g>
    );
  };

  /**
   * Renders the directional flow arrow + packet count badge above each of the 3 connections:
   * Flow 1: Node 0 -> Node 1
   * Flow 2: Node 1 -> Node 2
   * Flow 3: Node 2 -> Node 3
   */
  const renderFlowCalloutAboveConnection = (flowIdx: number) => {
    const flow = flows[flowIdx];
    const xStart = NODE_CENTERS[flowIdx] + 24;
    const xEnd = NODE_CENTERS[flowIdx + 1] - 24;
    const xMid = (xStart + xEnd) / 2;
    const yLine = 82;
    const importedFlow = flowMetricsMap.get(flow.id);
    const liveCount = parsedDrafts[flow.id] ?? flow.packetCount;
    const matchesImportedTx =
      Boolean(importedFlow) && importedFlow!.transmittedPackets === liveCount;

    const arrowColor =
      flowIdx === 0 ? '#22d3ee' : flowIdx === 1 ? '#38bdf8' : '#a78bfa';
    const markerId =
      flowIdx === 0 ? 'url(#arrow-cyan)' : flowIdx === 1 ? 'url(#arrow-blue)' : 'url(#arrow-violet)';

    return (
      <g key={flow.id}>
        {/* Direction & Packet Count Pill Above Connection */}
        <rect
          x={xMid - 96}
          y="46"
          width="192"
          height="32"
          rx="8"
          fill="rgba(15, 23, 42, 0.65)"
          stroke={arrowColor}
          strokeOpacity="0.65"
          strokeWidth="1.2"
        />
        <text
          x={xMid}
          y="60"
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fill="#f8fafc"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {flow.label}: Node {flow.sourceNodeIndex} → Node {flow.destNodeIndex}
        </text>
        <text
          x={xMid}
          y="73"
          textAnchor="middle"
          fontSize="10"
          fontWeight="600"
          fill={arrowColor}
          fontFamily="IBM Plex Mono, monospace"
        >
          {matchesImportedTx && importedFlow
            ? `${importedFlow.receivedPackets.toLocaleString()} / ${importedFlow.transmittedPackets.toLocaleString()} pkts · ${importedFlow.averageDelayMs.toFixed(2)}ms`
            : `${liveCount.toLocaleString()} packets`}
        </text>

        {/* Directional Packet-Flow Arrow Between Nodes */}
        <path
          d={`M ${xStart} 102 Q ${xMid} ${yLine - 4} ${xEnd} 102`}
          fill="none"
          stroke={arrowColor}
          strokeWidth="2"
          strokeDasharray="5 3"
          markerEnd={markerId}
        />
      </g>
    );
  };

  return (
    <section id="module-topology" className="glass-panel rounded-2xl p-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
        <div>
          <p className="text-xs font-medium text-cyan-300/80">
            Module 1 · 4-Node / 3-Flow NS-3 Link Architecture
          </p>
          <h2 className="text-xl font-semibold tracking-tight mt-0.5 heading-gradient">
            Network Topology — {MEDIUM_TITLES[selectedMedia]}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] font-mono-tabular">
            <span className="text-slate-100 font-medium">{MEDIUM_TITLES[selectedMedia]}</span>
            <span aria-hidden="true" className="text-cyan-400/60">·</span>
            <span className="text-cyan-300">{meta.ns3ChannelClass}</span>
          </div>

          {hasActiveResults ? (
            <div className="flex items-center gap-2">
              <span
                className={`text-xs font-medium ${
                  isDemoMode ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {isDemoMode ? 'Demo Playback (Illustrative)' : 'NS-3 Playback'} ({playbackElapsedSec.toFixed(1)}s / {durationSec}s)
              </span>
              <button
                type="button"
                onClick={() => setIsPlaying((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-300/40 bg-cyan-400/12 backdrop-blur-md px-3 py-1.5 text-xs font-medium text-cyan-100 hover:border-cyan-200/75 hover:bg-cyan-400/20 hover:shadow-[0_0_16px_rgba(34,211,238,0.28)] transition-all whitespace-nowrap shrink-0"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    Pause Playback
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    Play Simulation
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaybackElapsedSec(0);
                  setIsPlaying(true);
                }}
                aria-label="Replay simulation playback"
                className="inline-flex items-center gap-1 rounded-lg border border-white/16 bg-white/[0.06] backdrop-blur-md px-2.5 py-1.5 text-xs text-slate-200 hover:text-white hover:border-cyan-300/50 transition-all"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Replay
              </button>
            </div>
          ) : (
            <span className="text-xs text-slate-400">
              Import actual NS-3 results or load demo data to play packet animations
            </span>
          )}
        </div>
      </div>

      {/* Simulation Playback Timeline (visible during imported or demo simulation playback) */}
      {hasActiveResults && (
        <div className="mt-3 flex items-center gap-3 text-xs">
          <span
            className={`font-mono-tabular whitespace-nowrap font-semibold ${
              isDemoMode ? 'text-amber-300' : 'text-emerald-300'
            }`}
          >
            {isDemoMode ? 'DEMO DATA – ILLUSTRATIVE ONLY' : 'ACTUAL NS-3 DATA'}
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800/90">
            <div
              className={`h-full rounded-full transition-[width] duration-75 ${
                isDemoMode
                  ? 'bg-gradient-to-r from-amber-400 via-cyan-400 to-violet-500'
                  : 'bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500'
              }`}
              style={{ width: `${playbackProgressPct}%` }}
            />
          </div>
          <span className="font-mono-tabular text-slate-300 whitespace-nowrap">
            {activeMetrics?.receivedPackets.toLocaleString()} /{' '}
            {activeMetrics?.transmittedPackets.toLocaleString()} pkts delivered
          </span>
        </div>
      )}

      {/* Large Responsive 4-Computer SVG Topology Canvas */}
      <div className="mt-4 glass-subpanel rounded-xl p-3 sm:p-5 relative overflow-hidden">
        <svg
          viewBox="0 0 960 400"
          className="w-full h-auto min-h-[290px]"
          role="img"
          aria-label={`Four-computer network topology for ${MEDIUM_TITLES[selectedMedia]}`}
        >
          <defs>
            <filter id="glow-soft" x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <filter id="glow-strong" x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="5.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <linearGradient id="copper-bus-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#d97706" />
              <stop offset="50%" stopColor="#fbbf24" />
              <stop offset="100%" stopColor="#d97706" />
            </linearGradient>

            <linearGradient id="fiber-core-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#06b6d4" />
              <stop offset="50%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#818cf8" />
            </linearGradient>

            <marker
              id="arrow-cyan"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#22d3ee" />
            </marker>

            <marker
              id="arrow-blue"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
            </marker>

            <marker
              id="arrow-violet"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#a78bfa" />
            </marker>
          </defs>

          {/* Translucent Glass Grid Background */}
          <pattern id="topo-grid-4node" width="32" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="rgba(255, 255, 255, 0.055)"
              strokeWidth="0.75"
            />
          </pattern>
          <rect x="0" y="0" width="960" height="400" fill="rgba(7, 13, 30, 0.34)" rx="10" />
          <rect x="0" y="0" width="960" height="400" fill="url(#topo-grid-4node)" rx="10" />

          {/* Top Canvas Info Bar */}
          <g transform="translate(24, 12)">
            <rect
              x="0"
              y="0"
              width="912"
              height="26"
              rx="6"
              fill="rgba(255, 255, 255, 0.06)"
              stroke="rgba(255, 255, 255, 0.16)"
              strokeWidth="1"
            />
            <text
              x="12"
              y="17"
              fontSize="11"
              fontWeight="600"
              fill="#e2e8f0"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {MEDIUM_TITLES[selectedMedia]} · 4 Computers / 3 Flows
            </text>
            <text
              x="900"
              y="17"
              textAnchor="end"
              fontSize="10.5"
              fill="#67e8f9"
              fontFamily="IBM Plex Mono, monospace"
            >
              BW: {config.bandwidthMbps} Mbps · Delay: {config.propagationDelayMs} ms · Total: {liveTotalPackets.toLocaleString()} pkts ({config.packetSizeBytes} B · {config.simulationDurationSec}s)
            </text>
          </g>

          {/* ================================================================= */}
          {/* MEDIA-SPECIFIC LINKS CONNECTING ALL 4 COMPUTERS                   */}
          {/* ================================================================= */}

          {/* 1. TWISTED PAIR – SHARED CSMA NETWORK */}
          {selectedMedia === 'csma' && (
            <g>
              {/* Shared Copper CSMA Bus Backbone */}
              <line
                x1="70"
                y1="316"
                x2="890"
                y2="316"
                stroke="#f59e0b"
                strokeWidth="11"
                strokeOpacity="0.22"
                strokeLinecap="round"
                filter="url(#glow-strong)"
              />
              <line
                x1="70"
                y1="316"
                x2="890"
                y2="316"
                stroke="url(#copper-bus-grad)"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <rect x="58" y="309" width="12" height="14" rx="2" fill="#78350f" stroke="#fbbf24" strokeWidth="1.2" />
              <rect x="890" y="309" width="12" height="14" rx="2" fill="#78350f" stroke="#fbbf24" strokeWidth="1.2" />

              {/* Vertical RJ45 Drop Cables & 3 Logical Link Spans */}
              {NODE_CENTERS.map((nx, idx) => (
                <g key={nx}>
                  <line
                    x1={nx}
                    y1="258"
                    x2={nx}
                    y2="316"
                    stroke="#f59e0b"
                    strokeWidth="2.4"
                  />
                  <rect
                    x={nx - 8}
                    y="308"
                    width="16"
                    height="16"
                    rx="3"
                    fill="#0b132b"
                    stroke="#fbbf24"
                    strokeWidth="1.5"
                  />
                  <circle cx={nx} cy="316" r="3" fill="#fbbf24" />
                  {idx < 3 && (
                    <line
                      x1={nx + 22}
                      y1="296"
                      x2={NODE_CENTERS[idx + 1] - 22}
                      y2="296"
                      stroke={idx === 0 ? '#22d3ee' : idx === 1 ? '#38bdf8' : '#a78bfa'}
                      strokeWidth="1.8"
                      markerEnd={idx === 0 ? 'url(#arrow-cyan)' : idx === 1 ? 'url(#arrow-blue)' : 'url(#arrow-violet)'}
                    />
                  )}
                </g>
              ))}

              {/* Shared CSMA Label */}
              <rect
                x="280"
                y="340"
                width="400"
                height="40"
                rx="8"
                fill="rgba(15, 23, 42, 0.62)"
                stroke="#f59e0b"
                strokeOpacity="0.6"
                strokeWidth="1.2"
              />
              <text x="480" y="357" textAnchor="middle" fontSize="11" fontWeight="600" fill="#fde68a" fontFamily="Plus Jakarta Sans, sans-serif">
                Shared Twisted Pair – CSMA Bus (ns3::CsmaChannel)
              </text>
              <text x="480" y="372" textAnchor="middle" fontSize="9.5" fill="#cbd5e1" fontFamily="IBM Plex Mono, monospace">
                All 4 Computers on 10.1.1.0/24 · CSMA/CD Contention Domain
              </text>

              {/* Animated Packets During Actual Simulation Playback */}
              {showAnimatedPackets && (
                <g filter="url(#glow-strong)">
                  {/* Flow 1: Node 0 -> Node 1 */}
                  <circle r="5" fill="#22d3ee">
                    <animateMotion
                      dur="1.6s"
                      repeatCount="indefinite"
                      path={`M ${NODE_CENTERS[0]} 258 L ${NODE_CENTERS[0]} 316 L ${NODE_CENTERS[1]} 316 L ${NODE_CENTERS[1]} 258`}
                    />
                  </circle>
                  {/* Flow 2: Node 1 -> Node 2 */}
                  <circle r="5" fill="#38bdf8">
                    <animateMotion
                      dur="1.6s"
                      begin="0.45s"
                      repeatCount="indefinite"
                      path={`M ${NODE_CENTERS[1]} 258 L ${NODE_CENTERS[1]} 316 L ${NODE_CENTERS[2]} 316 L ${NODE_CENTERS[2]} 258`}
                    />
                  </circle>
                  {/* Flow 3: Node 2 -> Node 3 */}
                  <circle r="5" fill="#a78bfa">
                    <animateMotion
                      dur="1.6s"
                      begin="0.9s"
                      repeatCount="indefinite"
                      path={`M ${NODE_CENTERS[2]} 258 L ${NODE_CENTERS[2]} 316 L ${NODE_CENTERS[3]} 316 L ${NODE_CENTERS[3]} 258`}
                    />
                  </circle>
                </g>
              )}
            </g>
          )}

          {/* 2. FIBER OPTIC – THREE POINT-TO-POINT LINKS IN A CHAIN */}
          {selectedMedia === 'p2p' && (
            <g>
              {[0, 1, 2].map((linkIdx) => {
                const x1 = NODE_CENTERS[linkIdx] + 82;
                const x2 = NODE_CENTERS[linkIdx + 1] - 82;
                const xMid = (x1 + x2) / 2;
                const subnet = `10.1.${linkIdx + 1}.0/24`;
                return (
                  <g key={linkIdx}>
                    {/* Glowing Fiber Cladding */}
                    <line
                      x1={x1}
                      y1="184"
                      x2={x2}
                      y2="184"
                      stroke="#06b6d4"
                      strokeWidth="12"
                      strokeOpacity="0.2"
                      filter="url(#glow-strong)"
                    />
                    {/* Optical Core */}
                    <line
                      x1={x1}
                      y1="184"
                      x2={x2 - 4}
                      y2="184"
                      stroke="url(#fiber-core-grad)"
                      strokeWidth="3.8"
                      markerEnd="url(#arrow-cyan)"
                    />
                    {/* TX / RX Optical Transceiver Indicators */}
                    <circle cx={x1 + 6} cy="184" r="4" fill="#22d3ee" />
                    <circle cx={x2 - 8} cy="184" r="4" fill="#a78bfa" />
                    <text x={xMid} y="204" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#67e8f9" fontFamily="IBM Plex Mono, monospace">
                      P2P Link {linkIdx + 1}
                    </text>
                    <text x={xMid} y="217" textAnchor="middle" fontSize="8.8" fill="#94a3b8" fontFamily="IBM Plex Mono, monospace">
                      {subnet}
                    </text>
                  </g>
                );
              })}

              {/* Optical Chain Architecture Banner */}
              <rect
                x="255"
                y="302"
                width="450"
                height="48"
                rx="8"
                fill="rgba(15, 23, 42, 0.62)"
                stroke="#22d3ee"
                strokeOpacity="0.55"
                strokeWidth="1.2"
              />
              <text x="480" y="322" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#67e8f9" fontFamily="Plus Jakarta Sans, sans-serif">
                Fiber Optic – 3 Point-to-Point Links in Chain (ns3::PointToPointChannel)
              </text>
              <text x="480" y="339" textAnchor="middle" fontSize="9.5" fill="#cbd5e1" fontFamily="IBM Plex Mono, monospace">
                Link 1 (N0↔N1: 10.1.1.0/24) · Link 2 (N1↔N2: 10.1.2.0/24) · Link 3 (N2↔N3: 10.1.3.0/24)
              </text>

              {/* Animated Optical Light Pulses During Actual Simulation Playback */}
              {showAnimatedPackets && (
                <g filter="url(#glow-strong)">
                  {[0, 1, 2].map((linkIdx) => {
                    const x1 = NODE_CENTERS[linkIdx] + 82;
                    const x2 = NODE_CENTERS[linkIdx + 1] - 82;
                    const color = linkIdx === 0 ? '#a5f3fc' : linkIdx === 1 ? '#38bdf8' : '#c4b5fd';
                    return (
                      <rect key={linkIdx} width="14" height="5" rx="2.5" y="-2.5" fill={color}>
                        <animateMotion
                          dur="1.05s"
                          begin={`${linkIdx * 0.25}s`}
                          repeatCount="indefinite"
                          path={`M ${x1} 184 L ${x2} 184`}
                        />
                      </rect>
                    );
                  })}
                </g>
              )}
            </g>
          )}

          {/* 3. WIRELESS – 4 WIRELESS COMPUTERS OVER NS-3 WI-FI MODEL */}
          {selectedMedia === 'wifi' && (
            <g>
              {/* Shared RF Propagation Channel Arc Below Nodes */}
              <path
                d="M 115 292 Q 480 356 845 292"
                fill="none"
                stroke="#8b5cf6"
                strokeOpacity="0.35"
                strokeWidth="2.5"
                strokeDasharray="6 4"
              />

              {/* 3 Direct Wireless Link Connections Between Adjacent Wireless Computers */}
              {[0, 1, 2].map((linkIdx) => {
                const x1 = NODE_CENTERS[linkIdx] + 82;
                const x2 = NODE_CENTERS[linkIdx + 1] - 82;
                const xMid = (x1 + x2) / 2;
                return (
                  <g key={linkIdx}>
                    <line
                      x1={x1}
                      y1="184"
                      x2={x2 - 4}
                      y2="184"
                      stroke="#a78bfa"
                      strokeWidth="2.2"
                      strokeDasharray="5 3"
                      markerEnd="url(#arrow-violet)"
                      filter="url(#glow-soft)"
                    />
                    <text x={xMid} y="204" textAnchor="middle" fontSize="9.2" fontWeight="600" fill="#ddd6fe" fontFamily="IBM Plex Mono, monospace">
                      Wi-Fi RF {linkIdx + 1}
                    </text>
                    <text x={xMid} y="217" textAnchor="middle" fontSize="8.8" fill="#94a3b8" fontFamily="IBM Plex Mono, monospace">
                      {config.wifiSettings.standard}
                    </text>
                  </g>
                );
              })}

              {/* Wireless Channel Status Box */}
              <rect
                x="230"
                y="314"
                width="500"
                height="48"
                rx="8"
                fill="rgba(15, 23, 42, 0.62)"
                stroke="#a78bfa"
                strokeOpacity="0.6"
                strokeWidth="1.2"
              />
              <text x="480" y="334" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#ddd6fe" fontFamily="Plus Jakarta Sans, sans-serif">
                Wireless – Wi-Fi (ns3::YansWifiChannel · {config.wifiSettings.standard} · {config.wifiSettings.channelConfig})
              </text>
              <text x="480" y="350" textAnchor="middle" fontSize="9.5" fill="#cbd5e1" fontFamily="IBM Plex Mono, monospace">
                {config.wifiSettings.propagationModel} · Spacing {config.wifiSettings.distanceMeters}m · Tx {config.wifiSettings.txPowerDbm} dBm · RTS/CTS {config.wifiSettings.rtsCtsEnabled ? 'On' : 'Off'}
              </text>

              {/* Animated RF Packet Pulses During Actual Simulation Playback */}
              {showAnimatedPackets && (
                <g filter="url(#glow-strong)">
                  {[0, 1, 2].map((linkIdx) => {
                    const x1 = NODE_CENTERS[linkIdx] + 82;
                    const x2 = NODE_CENTERS[linkIdx + 1] - 82;
                    const color = linkIdx === 0 ? '#67e8f9' : linkIdx === 1 ? '#38bdf8' : '#c4b5fd';
                    return (
                      <circle key={linkIdx} r="5" fill={color}>
                        <animateMotion
                          dur="1.55s"
                          begin={`${linkIdx * 0.35}s`}
                          repeatCount="indefinite"
                          path={`M ${x1} 184 L ${x2} 184`}
                        />
                      </circle>
                    );
                  })}
                </g>
              )}
            </g>
          )}

          {/* Render 3 Flow Packet Count + Direction Labels Above Connections */}
          {[0, 1, 2].map((flowIdx) => renderFlowCalloutAboveConnection(flowIdx))}

          {/* Render All 4 Computer Nodes */}
          {[0, 1, 2, 3].map((idx) => renderComputerNode(idx))}
        </svg>

        {/* Network Legend Bar */}
        <div className="mt-4 pt-3.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="font-semibold text-slate-100">Network Legend:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
              Flow 1 (N0 → N1)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
              Flow 2 (N1 → N2)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-violet-400 shadow-[0_0_8px_#a78bfa]" />
              Flow 3 (N2 → N3)
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-cyan-200">
              ──▶ Directional Packet Flow
            </span>
          </div>
          <span className="text-[11px] text-slate-400">
            {isDemoMode
              ? 'Packet animations show illustrative demo flow (not real NS-3 traffic)'
              : hasActiveResults
              ? 'Packet animations reflect imported NS-3 simulation playback'
              : 'Import actual NS-3 CSV/JSON data or load demo data to play packet animations'}
          </span>
        </div>
      </div>

      {/* Editable 3-Flow Packet Configuration Form */}
      <form onSubmit={handleSaveConfiguration} className="mt-5 pt-4 border-t border-[var(--border-hairline)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Simulation Traffic Configuration (Input Setup)
              </h3>
              <span className="text-[11px] font-medium text-cyan-300">
                · Separate from Imported NS-3 Results
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Topology labels update live as you type positive integers. Click{' '}
              <strong className="text-cyan-300">Save Configuration</strong> to save these counts into the NS-3 simulation setup before running NS-3.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="text-xs font-mono-tabular text-cyan-300">
              Configured Total: <span className="font-semibold text-white">{liveTotalPackets.toLocaleString()} packets</span>
            </div>

            {justSaved && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Saved to NS-3 config
              </span>
            )}

            <button
              type="submit"
              disabled={!allValid}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                !allValid
                  ? 'bg-white/5 text-slate-500 border border-white/10 cursor-not-allowed'
                  : hasUnsavedChanges
                  ? 'glow-btn-primary text-white'
                  : 'border border-cyan-300/40 bg-cyan-400/12 backdrop-blur-md text-cyan-100 hover:border-cyan-200/75 hover:bg-cyan-400/20 hover:shadow-[0_0_16px_rgba(34,211,238,0.24)]'
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              Save Configuration
            </button>

            <button
              type="button"
              onClick={onOpenScriptModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-violet-300/30 bg-white/[0.06] backdrop-blur-md text-violet-100 hover:border-violet-300/70 hover:bg-white/[0.1] hover:shadow-[0_0_14px_rgba(167,139,250,0.22)] transition-all whitespace-nowrap shrink-0"
            >
              <Code2 className="h-3.5 w-3.5" />
              Run / Export NS-3
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {flows.map((flow, idx) => {
            const importedFlow = flowMetricsMap.get(flow.id);
            const rawDraft = draftValues[flow.id];
            const parsedVal = parsedDrafts[flow.id];
            const isInvalid = parsedVal === null;
            const isModified = parsedVal !== null && parsedVal !== flow.packetCount;

            const borderAccent = isInvalid
              ? 'border-red-400/70'
              : idx === 0
              ? 'border-cyan-500/35'
              : idx === 1
              ? 'border-sky-500/35'
              : 'border-violet-500/35';

            return (
              <div
                key={flow.id}
                className={`glass-subpanel rounded-xl p-3.5 border ${borderAccent}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">
                    Node {flow.sourceNodeIndex} → Node {flow.destNodeIndex}
                  </span>
                  <span className="text-[11px] font-mono-tabular text-cyan-300">
                    {flow.label} {isModified ? '· Unsaved' : ''}
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor={`topo-flow-input-${flow.id}`}
                    className="text-xs text-slate-400 shrink-0"
                  >
                    Configured Packets
                  </label>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleStep(flow.id, -500)}
                      aria-label={`Decrease Node ${flow.sourceNodeIndex} to Node ${flow.destNodeIndex} packet count by 500`}
                      className="rounded-lg border border-white/16 bg-white/[0.06] backdrop-blur-md p-1.5 text-slate-200 hover:text-white hover:border-cyan-300/60 hover:bg-white/[0.12] transition-colors"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>

                    <input
                      id={`topo-flow-input-${flow.id}`}
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      value={rawDraft}
                      onChange={(e) => handleDraftChange(flow.id, e.target.value)}
                      aria-invalid={isInvalid}
                      className={`w-28 rounded-lg border bg-white/[0.06] backdrop-blur-md px-2.5 py-1.5 text-right text-xs font-mono-tabular text-slate-100 focus:outline-none transition-colors ${
                        isInvalid
                          ? 'border-red-400 text-red-200 focus:border-red-400'
                          : 'border-white/20 focus:border-cyan-300'
                      }`}
                    />

                    <button
                      type="button"
                      onClick={() => handleStep(flow.id, 500)}
                      aria-label={`Increase Node ${flow.sourceNodeIndex} to Node ${flow.destNodeIndex} packet count by 500`}
                      className="rounded-lg border border-white/16 bg-white/[0.06] backdrop-blur-md p-1.5 text-slate-200 hover:text-white hover:border-cyan-300/60 hover:bg-white/[0.12] transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isInvalid ? (
                  <p className="mt-1.5 text-[11px] text-red-300">
                    Enter a positive whole integer (1 or greater).
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] font-mono-tabular text-slate-400">
                    Saved NS-3 config: {flow.packetCount.toLocaleString()} pkts
                  </p>
                )}

                <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] font-mono-tabular">
                  {importedFlow ? (
                    <div
                      className={`flex items-center justify-between ${
                        isDemoMode ? 'text-amber-300' : 'text-emerald-300'
                      }`}
                    >
                      <span>
                        {isDemoMode ? 'Demo Rx:' : 'Actual Rx:'}{' '}
                        {importedFlow.receivedPackets.toLocaleString()}
                      </span>
                      <span>Loss: {importedFlow.packetLossPercent.toFixed(2)}%</span>
                      <span>Delay: {importedFlow.averageDelayMs.toFixed(2)} ms</span>
                    </div>
                  ) : (
                    <span className="text-slate-400">
                      Results: No Simulation Results Available
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </form>

      {/* Network Configuration Summary Grid */}
      <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-4 border-t border-[var(--border-hairline)]">
        <div>
          <p className="text-xs text-[var(--text-muted)]">Transmission Medium</p>
          <p className="text-sm font-medium text-[var(--text-primary)] mt-1">
            {MEDIUM_TITLES[selectedMedia]}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--text-muted)]">NS-3 Channel Model</p>
          <p className="text-sm font-mono-tabular font-medium text-cyan-300 mt-1">
            {meta.ns3ChannelClass}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--text-muted)]">Total Packets / Size</p>
          <p className="text-sm font-mono-tabular font-medium text-[var(--text-primary)] mt-1">
            {config.packetCount.toLocaleString()} × {config.packetSizeBytes} B
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--text-muted)]">Link Bandwidth</p>
          <p className="text-sm font-mono-tabular font-medium text-[var(--text-primary)] mt-1">
            {config.bandwidthMbps} Mbps
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--text-muted)]">Propagation Delay</p>
          <p className="text-sm font-mono-tabular font-medium text-[var(--text-primary)] mt-1">
            {config.propagationDelayMs} ms
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--text-muted)]">
            {selectedMedia === 'wifi' ? 'Wi-Fi Standard' : 'Simulation Duration'}
          </p>
          <p className="text-sm font-mono-tabular font-medium text-[var(--text-primary)] mt-1">
            {selectedMedia === 'wifi' ? (
              <span className="inline-flex items-center gap-1">
                <Wifi className="h-3.5 w-3.5 text-violet-300" />
                {config.wifiSettings.standard} · {config.simulationDurationSec}s
              </span>
            ) : (
              `${config.simulationDurationSec} s`
            )}
          </p>
        </div>
      </div>
    </section>
  );
};
