import {
  BestPerformerEntry,
  CalculatedFlowMetrics,
  CalculatedPerformanceMetrics,
  FlowId,
  MediaId,
  MediaMetadata,
  RawFlowRecord,
  RawSimulationRecord,
} from '../types/network';
import { DEFAULT_FLOWS, FLOW_ORDER, FOUR_NODES } from './defaults';

export const MEDIA_METADATA: Record<MediaId, MediaMetadata> = {
  csma: {
    id: 'csma',
    name: 'Twisted Pair',
    shortName: 'Twisted Pair (CSMA)',
    linkModel: 'CSMA',
    ns3ChannelClass: 'ns3::CsmaChannel',
    ns3DeviceClass: 'ns3::CsmaNetDevice',
    mediumDescription:
      'Shared copper CSMA network connecting all 4 nodes with carrier-sense backoff contention.',
    accentHex: '#f59e0b',
  },
  p2p: {
    id: 'p2p',
    name: 'Fiber Optic',
    shortName: 'Fiber Optic (Point-to-Point)',
    linkModel: 'Point-to-Point',
    ns3ChannelClass: 'ns3::PointToPointChannel',
    ns3DeviceClass: 'ns3::PointToPointNetDevice',
    mediumDescription:
      'Three dedicated full-duplex Point-to-Point optical links chaining Nodes 0 → 1 → 2 → 3.',
    accentHex: '#22d3ee',
  },
  wifi: {
    id: 'wifi',
    name: 'Wireless',
    shortName: 'Wireless (Wi-Fi)',
    linkModel: 'Wi-Fi',
    ns3ChannelClass: 'ns3::YansWifiChannel',
    ns3DeviceClass: 'ns3::WifiNetDevice',
    mediumDescription:
      'IEEE 802.11 RF network connecting 4 wireless computers with path loss and CSMA/CA DCF.',
    accentHex: '#a78bfa',
  },
};

export const MEDIA_ORDER: MediaId[] = ['csma', 'p2p', 'wifi'];

export function calculateLostPackets(transmittedPackets: number, receivedPackets: number): number {
  return Math.max(0, transmittedPackets - receivedPackets);
}

/**
 * Packet Loss (%) = ((Transmitted Packets - Received Packets) / Transmitted Packets) * 100
 */
export function calculatePacketLossPercent(transmittedPackets: number, receivedPackets: number): number {
  if (transmittedPackets <= 0) {
    return 0;
  }
  const lost = transmittedPackets - receivedPackets;
  const pct = (lost / transmittedPackets) * 100;
  return Math.max(0, Math.min(100, pct));
}

/**
 * Throughput (Mbps) = (Received Bytes * 8) / (Measurement Duration * 1,000,000)
 */
export function calculateThroughputMbps(receivedBytes: number, measurementDurationSec: number): number {
  if (measurementDurationSec <= 0 || receivedBytes <= 0) {
    return 0;
  }
  return (receivedBytes * 8) / (measurementDurationSec * 1_000_000);
}

function resolveFlowIps(
  mediaId: MediaId,
  flowId: FlowId,
  srcIdx: number,
  dstIdx: number
): { sourceIp: string; destIp: string } {
  if (mediaId === 'p2p') {
    if (flowId === 'flow1') return { sourceIp: '10.1.1.1', destIp: '10.1.1.2' };
    if (flowId === 'flow2') return { sourceIp: '10.1.2.1', destIp: '10.1.2.2' };
    return { sourceIp: '10.1.3.1', destIp: '10.1.3.2' };
  }
  const srcNode = FOUR_NODES[srcIdx] ?? FOUR_NODES[0];
  const dstNode = FOUR_NODES[dstIdx] ?? FOUR_NODES[1];
  return { sourceIp: srcNode.csmaWifiIp, destIp: dstNode.csmaWifiIp };
}

function computeSingleFlowMetrics(
  rawFlow: RawFlowRecord,
  mediaId: MediaId,
  packetSizeBytes: number,
  fallbackDurationSec: number
): CalculatedFlowMetrics {
  const flowIndex = FLOW_ORDER.indexOf(rawFlow.flowId);
  const flowTemplate = DEFAULT_FLOWS[flowIndex >= 0 ? flowIndex : 0];
  const srcIdx = rawFlow.sourceNodeIndex ?? flowTemplate.sourceNodeIndex;
  const dstIdx = rawFlow.destNodeIndex ?? flowTemplate.destNodeIndex;
  const srcDesc = FOUR_NODES[srcIdx] ?? FOUR_NODES[flowTemplate.sourceNodeIndex];
  const dstDesc = FOUR_NODES[dstIdx] ?? FOUR_NODES[flowTemplate.destNodeIndex];
  const ips = resolveFlowIps(mediaId, rawFlow.flowId, srcIdx, dstIdx);

  const transmitted = Math.max(0, Math.round(rawFlow.transmittedPackets));
  const received = Math.max(0, Math.min(transmitted, Math.round(rawFlow.receivedPackets)));
  const lost = calculateLostPackets(transmitted, received);
  const receivedBytes =
    typeof rawFlow.receivedBytes === 'number' && rawFlow.receivedBytes >= 0
      ? rawFlow.receivedBytes
      : received * packetSizeBytes;
  const duration =
    rawFlow.measurementDurationSec && rawFlow.measurementDurationSec > 0
      ? rawFlow.measurementDurationSec
      : fallbackDurationSec;

  return {
    flowId: rawFlow.flowId,
    label: flowTemplate.label,
    sourceNodeName: `${srcDesc.nodeLabel} – ${srcDesc.computerName}`,
    destNodeName: `${dstDesc.nodeLabel} – ${dstDesc.computerName}`,
    sourceIp: ips.sourceIp,
    destIp: ips.destIp,
    transmittedPackets: transmitted,
    receivedPackets: received,
    lostPackets: lost,
    receivedBytes,
    averageDelayMs: Math.max(0, rawFlow.averageDelayMs),
    packetLossPercent: calculatePacketLossPercent(transmitted, received),
    throughputMbps: calculateThroughputMbps(receivedBytes, duration),
    measurementDurationSec: duration,
  };
}

export function computePerformanceMetrics(
  record: RawSimulationRecord,
  dataSource: 'demo' | 'imported' = 'imported'
): CalculatedPerformanceMetrics {
  const meta = MEDIA_METADATA[record.mediaId];
  const duration =
    record.measurementDurationSec > 0
      ? record.measurementDurationSec
      : record.config.simulationDurationSec;

  const calculatedFlows: CalculatedFlowMetrics[] = (record.flows ?? []).map((f) =>
    computeSingleFlowMetrics(f, record.mediaId, record.config.packetSizeBytes, duration)
  );

  // If per-flow records exist, compute overall network metrics consistently from them;
  // otherwise fall back to aggregate totals on the record.
  const hasFlows = calculatedFlows.length > 0;
  const transmitted = hasFlows
    ? calculatedFlows.reduce((acc, f) => acc + f.transmittedPackets, 0)
    : Math.max(0, Math.round(record.transmittedPackets));
  const received = hasFlows
    ? calculatedFlows.reduce((acc, f) => acc + f.receivedPackets, 0)
    : Math.max(0, Math.min(transmitted, Math.round(record.receivedPackets)));
  const lost = calculateLostPackets(transmitted, received);

  const receivedBytes = hasFlows
    ? calculatedFlows.reduce((acc, f) => acc + f.receivedBytes, 0)
    : typeof record.receivedBytes === 'number' && record.receivedBytes >= 0
    ? record.receivedBytes
    : received * record.config.packetSizeBytes;

  let averageDelayMs = Math.max(0, record.averageDelayMs);
  if (hasFlows) {
    const weightedDelaySum = calculatedFlows.reduce(
      (acc, f) => acc + f.averageDelayMs * f.receivedPackets,
      0
    );
    averageDelayMs =
      received > 0
        ? weightedDelaySum / received
        : calculatedFlows.reduce((acc, f) => acc + f.averageDelayMs, 0) /
          calculatedFlows.length;
  }

  const packetLossPercent = calculatePacketLossPercent(transmitted, received);
  const throughputMbps = calculateThroughputMbps(receivedBytes, duration);

  return {
    mediaId: record.mediaId,
    mediaLabel: meta.name,
    linkModelLabel: meta.linkModel,
    ns3ChannelClass: meta.ns3ChannelClass,
    transmittedPackets: transmitted,
    receivedPackets: received,
    lostPackets: lost,
    receivedBytes,
    averageDelayMs,
    packetLossPercent,
    throughputMbps,
    measurementDurationSec: duration,
    flows: calculatedFlows,
    config: record.config,
    dataSource,
  };
}

export function getBestPerformers(
  metricsMap: Partial<Record<MediaId, CalculatedPerformanceMetrics>>
): BestPerformerEntry[] {
  const available = MEDIA_ORDER
    .map((id) => metricsMap[id])
    .filter((item): item is CalculatedPerformanceMetrics => Boolean(item));

  if (available.length === 0) {
    return [];
  }

  const EPSILON = 1e-6;

  // 1. Delay: Lower is better
  const minDelay = Math.min(...available.map((m) => m.averageDelayMs));
  const delayWinners = available.filter((m) => Math.abs(m.averageDelayMs - minDelay) <= EPSILON);

  // 2. Packet Loss: Lower is better
  const minLoss = Math.min(...available.map((m) => m.packetLossPercent));
  const lossWinners = available.filter((m) => Math.abs(m.packetLossPercent - minLoss) <= EPSILON);

  // 3. Throughput: Higher is better
  const maxThroughput = Math.max(...available.map((m) => m.throughputMbps));
  const throughputWinners = available.filter(
    (m) => Math.abs(m.throughputMbps - maxThroughput) <= EPSILON
  );

  return [
    {
      metric: 'delay',
      metricLabel: 'End-to-End Delay',
      ruleLabel: 'Lower delay is better',
      winnerIds: delayWinners.map((w) => w.mediaId),
      winnerNames: delayWinners.map((w) => MEDIA_METADATA[w.mediaId].shortName),
      formattedValue: `${minDelay.toFixed(3)} ms`,
    },
    {
      metric: 'loss',
      metricLabel: 'Packet Loss',
      ruleLabel: 'Lower packet loss is better',
      winnerIds: lossWinners.map((w) => w.mediaId),
      winnerNames: lossWinners.map((w) => MEDIA_METADATA[w.mediaId].shortName),
      formattedValue: `${minLoss.toFixed(2)}%`,
    },
    {
      metric: 'throughput',
      metricLabel: 'Throughput',
      ruleLabel: 'Higher throughput is better',
      winnerIds: throughputWinners.map((w) => w.mediaId),
      winnerNames: throughputWinners.map((w) => MEDIA_METADATA[w.mediaId].shortName),
      formattedValue: `${maxThroughput.toFixed(3)} Mbps`,
    },
  ];
}
