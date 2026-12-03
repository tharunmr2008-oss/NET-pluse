import {
  FlowId,
  LinkConfiguration,
  MediaId,
  RawFlowRecord,
  RawSimulationRecord,
} from '../types/network';
import { cloneFlows, DEFAULT_FLOWS, sumFlowPackets } from './defaults';

export const DEMO_PACKET_SIZE_BYTES = 1024;
export const DEMO_MEASUREMENT_DURATION_SEC = 10;

interface DemoMediaAssumption {
  deliveryRate: number;
  flowDelaysMs: [number, number, number];
}

/**
 * Deterministic illustrative assumptions only (NOT actual NS-3 measurements).
 */
export const DEMO_MEDIA_ASSUMPTIONS: Record<MediaId, DemoMediaAssumption> = {
  csma: {
    deliveryRate: 0.997,
    flowDelaysMs: [2.4, 2.7, 3.0],
  },
  p2p: {
    deliveryRate: 0.9995,
    flowDelaysMs: [0.8, 0.9, 1.0],
  },
  wifi: {
    deliveryRate: 0.977,
    flowDelaysMs: [5.5, 6.0, 7.0],
  },
};

export function generateDemoSimulationRecords(
  savedConfigs: Record<MediaId, LinkConfiguration>,
  topologyPacketCounts: Record<FlowId, number>
): Partial<Record<MediaId, RawSimulationRecord>> {
  const result: Partial<Record<MediaId, RawSimulationRecord>> = {};
  const mediaList: MediaId[] = ['csma', 'p2p', 'wifi'];

  for (const mediaId of mediaList) {
    const assumption = DEMO_MEDIA_ASSUMPTIONS[mediaId];
    const baseCfg = savedConfigs[mediaId];

    const demoFlowsConfig = cloneFlows(baseCfg.flows);
    for (const f of demoFlowsConfig) {
      f.packetCount = Math.max(1, Math.round(topologyPacketCounts[f.id] ?? f.packetCount));
    }

    const flowRecords: RawFlowRecord[] = DEFAULT_FLOWS.map((tpl, idx) => {
      const tx = Math.max(1, Math.round(topologyPacketCounts[tpl.id] ?? tpl.packetCount));
      const computedRx = Math.round(tx * assumption.deliveryRate);
      const rx = Math.min(tx, Math.max(0, computedRx));
      const rxBytes = rx * DEMO_PACKET_SIZE_BYTES;

      return {
        flowId: tpl.id,
        sourceNodeIndex: tpl.sourceNodeIndex,
        destNodeIndex: tpl.destNodeIndex,
        transmittedPackets: tx,
        receivedPackets: rx,
        receivedBytes: rxBytes,
        averageDelayMs: assumption.flowDelaysMs[idx],
        measurementDurationSec: DEMO_MEASUREMENT_DURATION_SEC,
      };
    });

    const totalTx = flowRecords.reduce((acc, f) => acc + f.transmittedPackets, 0);
    const totalRx = flowRecords.reduce((acc, f) => acc + f.receivedPackets, 0);
    const totalRxBytes = flowRecords.reduce((acc, f) => acc + (f.receivedBytes ?? 0), 0);
    const weightedDelay =
      totalRx > 0
        ? flowRecords.reduce((acc, f) => acc + f.averageDelayMs * f.receivedPackets, 0) / totalRx
        : flowRecords.reduce((acc, f) => acc + f.averageDelayMs, 0) / flowRecords.length;

    result[mediaId] = {
      mediaId,
      transmittedPackets: totalTx,
      receivedPackets: totalRx,
      receivedBytes: totalRxBytes,
      averageDelayMs: weightedDelay,
      measurementDurationSec: DEMO_MEASUREMENT_DURATION_SEC,
      flows: flowRecords,
      // Isolated snapshot for demo metric calculation; does not alter saved NS-3 configuration
      config: {
        ...baseCfg,
        flows: demoFlowsConfig,
        packetCount: sumFlowPackets(demoFlowsConfig),
        packetSizeBytes: DEMO_PACKET_SIZE_BYTES,
        simulationDurationSec: DEMO_MEASUREMENT_DURATION_SEC,
        wifiSettings: { ...baseCfg.wifiSettings },
      },
    };
  }

  return result;
}
