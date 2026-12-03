import {
  FlowId,
  LinkConfiguration,
  MediaId,
  TrafficFlowConfig,
  WifiSettings,
} from '../types/network';

export interface FourNodeDescriptor {
  index: number;
  nodeLabel: string;
  computerName: string;
  csmaWifiIp: string;
  p2pInterfaces: string;
}

export const FOUR_NODES: FourNodeDescriptor[] = [
  {
    index: 0,
    nodeLabel: 'Node 0',
    computerName: 'Computer 1',
    csmaWifiIp: '10.1.1.1',
    p2pInterfaces: '10.1.1.1',
  },
  {
    index: 1,
    nodeLabel: 'Node 1',
    computerName: 'Computer 2',
    csmaWifiIp: '10.1.1.2',
    p2pInterfaces: '10.1.1.2 · 10.1.2.1',
  },
  {
    index: 2,
    nodeLabel: 'Node 2',
    computerName: 'Computer 3',
    csmaWifiIp: '10.1.1.3',
    p2pInterfaces: '10.1.2.2 · 10.1.3.1',
  },
  {
    index: 3,
    nodeLabel: 'Node 3',
    computerName: 'Computer 4',
    csmaWifiIp: '10.1.1.4',
    p2pInterfaces: '10.1.3.2',
  },
];

export const FLOW_ORDER: FlowId[] = ['flow1', 'flow2', 'flow3'];

export const DEFAULT_FLOWS: [TrafficFlowConfig, TrafficFlowConfig, TrafficFlowConfig] = [
  {
    id: 'flow1',
    label: 'Flow 1',
    sourceNodeIndex: 0,
    destNodeIndex: 1,
    sourceNodeName: 'Node 0 – Computer 1',
    destNodeName: 'Node 1 – Computer 2',
    sourceIp: '10.1.1.1',
    destIp: '10.1.1.2',
    packetCount: 5000,
  },
  {
    id: 'flow2',
    label: 'Flow 2',
    sourceNodeIndex: 1,
    destNodeIndex: 2,
    sourceNodeName: 'Node 1 – Computer 2',
    destNodeName: 'Node 2 – Computer 3',
    sourceIp: '10.1.1.2',
    destIp: '10.1.1.3',
    packetCount: 6000,
  },
  {
    id: 'flow3',
    label: 'Flow 3',
    sourceNodeIndex: 2,
    destNodeIndex: 3,
    sourceNodeName: 'Node 2 – Computer 3',
    destNodeName: 'Node 3 – Computer 4',
    sourceIp: '10.1.1.3',
    destIp: '10.1.1.4',
    packetCount: 7000,
  },
];

export function cloneFlows(
  flows: [TrafficFlowConfig, TrafficFlowConfig, TrafficFlowConfig] = DEFAULT_FLOWS
): [TrafficFlowConfig, TrafficFlowConfig, TrafficFlowConfig] {
  return [
    { ...flows[0] },
    { ...flows[1] },
    { ...flows[2] },
  ];
}

export function sumFlowPackets(flows: TrafficFlowConfig[]): number {
  return flows.reduce((acc, f) => acc + Math.max(0, Math.round(f.packetCount)), 0);
}

export const DEFAULT_WIFI_SETTINGS: WifiSettings = {
  standard: '802.11n',
  channelConfig: '5 GHz · 40 MHz',
  propagationModel: 'LogDistancePropagationLossModel',
  distanceMeters: 35,
  txPowerDbm: 16,
  rtsCtsEnabled: false,
};

export const DEFAULT_CONFIGS: Record<MediaId, LinkConfiguration> = {
  csma: {
    flows: cloneFlows(),
    packetCount: sumFlowPackets(DEFAULT_FLOWS),
    packetSizeBytes: 1024,
    bandwidthMbps: 100,
    propagationDelayMs: 1.5,
    simulationDurationSec: 10,
    wifiSettings: { ...DEFAULT_WIFI_SETTINGS },
  },
  p2p: {
    flows: cloneFlows(),
    packetCount: sumFlowPackets(DEFAULT_FLOWS),
    packetSizeBytes: 1024,
    bandwidthMbps: 1000,
    propagationDelayMs: 0.4,
    simulationDurationSec: 10,
    wifiSettings: { ...DEFAULT_WIFI_SETTINGS },
  },
  wifi: {
    flows: cloneFlows(),
    packetCount: sumFlowPackets(DEFAULT_FLOWS),
    packetSizeBytes: 1024,
    bandwidthMbps: 65,
    propagationDelayMs: 2.2,
    simulationDurationSec: 10,
    wifiSettings: { ...DEFAULT_WIFI_SETTINGS },
  },
};

export function cloneDefaultConfigs(): Record<MediaId, LinkConfiguration> {
  return {
    csma: {
      ...DEFAULT_CONFIGS.csma,
      flows: cloneFlows(DEFAULT_CONFIGS.csma.flows),
      wifiSettings: { ...DEFAULT_WIFI_SETTINGS },
    },
    p2p: {
      ...DEFAULT_CONFIGS.p2p,
      flows: cloneFlows(DEFAULT_CONFIGS.p2p.flows),
      wifiSettings: { ...DEFAULT_WIFI_SETTINGS },
    },
    wifi: {
      ...DEFAULT_CONFIGS.wifi,
      flows: cloneFlows(DEFAULT_CONFIGS.wifi.flows),
      wifiSettings: { ...DEFAULT_WIFI_SETTINGS },
    },
  };
}
