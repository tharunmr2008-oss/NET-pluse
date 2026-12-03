import {
  CalculatedPerformanceMetrics,
  FlowId,
  ImportValidationResult,
  LinkConfiguration,
  MediaId,
  RawFlowRecord,
  RawSimulationRecord,
  TrafficFlowConfig,
  WifiChannelConfig,
  WifiPropagationModel,
  WifiStandard,
} from '../types/network';
import { MEDIA_METADATA, MEDIA_ORDER, getBestPerformers } from './calculations';
import {
  DEFAULT_CONFIGS,
  DEFAULT_FLOWS,
  DEFAULT_WIFI_SETTINGS,
  FLOW_ORDER,
  cloneFlows,
  sumFlowPackets,
} from './defaults';
import {
  DEMO_MEASUREMENT_DURATION_SEC,
  DEMO_MEDIA_ASSUMPTIONS,
} from './demoGenerator';

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s\-]+/g, '_');
}

function parseMediaId(rawValue: unknown): MediaId | null {
  if (typeof rawValue !== 'string') return null;
  const v = rawValue.trim().toLowerCase();
  if (
    v === 'csma' ||
    v === 'twisted_pair' ||
    v === 'twisted pair' ||
    v === 'twisted pair (csma)' ||
    v === 'ns3::csmachannel'
  ) {
    return 'csma';
  }
  if (
    v === 'p2p' ||
    v === 'point-to-point' ||
    v === 'point_to_point' ||
    v === 'fiber' ||
    v === 'fiber optic' ||
    v === 'fiber optic (point-to-point)' ||
    v === 'ns3::pointtopointchannel'
  ) {
    return 'p2p';
  }
  if (
    v === 'wifi' ||
    v === 'wi-fi' ||
    v === 'wireless' ||
    v === 'wireless (wi-fi)' ||
    v === 'ns3::yanswifichannel'
  ) {
    return 'wifi';
  }
  return null;
}

function parseFlowId(rawValue: unknown): FlowId | null {
  if (typeof rawValue !== 'string' && typeof rawValue !== 'number') return null;
  const v = String(rawValue).trim().toLowerCase().replace(/[\s\-_]+/g, '');
  if (v === 'flow1' || v === '1' || v === 'f1' || v === 'node0->node1') return 'flow1';
  if (v === 'flow2' || v === '2' || v === 'f2' || v === 'node1->node2') return 'flow2';
  if (v === 'flow3' || v === '3' || v === 'f3' || v === 'node2->node3') return 'flow3';
  return null;
}

type NumericFieldInspection =
  | { status: 'missing' }
  | { status: 'invalid'; raw: string }
  | { status: 'ok'; value: number };

function inspectNumericField(val: unknown): NumericFieldInspection {
  if (val === undefined || val === null) {
    return { status: 'missing' };
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? { status: 'ok', value: val } : { status: 'invalid', raw: String(val) };
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'na' || trimmed.toLowerCase() === 'n/a') {
      return { status: 'missing' };
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? { status: 'ok', value: parsed } : { status: 'invalid', raw: trimmed };
  }
  return { status: 'invalid', raw: String(val) };
}

function toFiniteNumber(val: unknown): number | null {
  const res = inspectNumericField(val);
  return res.status === 'ok' ? res.value : null;
}

function pickFirstDefined(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (key in obj && obj[key] !== undefined) {
      return obj[key];
    }
  }
  return undefined;
}

function parseWifiStandard(val: unknown): WifiStandard {
  const valid: WifiStandard[] = ['802.11a', '802.11b', '802.11g', '802.11n', '802.11ac', '802.11ax'];
  if (typeof val === 'string' && valid.includes(val.trim() as WifiStandard)) {
    return val.trim() as WifiStandard;
  }
  return DEFAULT_WIFI_SETTINGS.standard;
}

function parseWifiChannel(val: unknown): WifiChannelConfig {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.includes('2.4')) return '2.4 GHz · 20 MHz';
    if (trimmed.includes('80')) return '5 GHz · 80 MHz';
    if (trimmed.includes('40') || trimmed.includes('5')) return '5 GHz · 40 MHz';
  }
  return DEFAULT_WIFI_SETTINGS.channelConfig;
}

function parseWifiPropModel(val: unknown): WifiPropagationModel {
  const valid: WifiPropagationModel[] = [
    'LogDistancePropagationLossModel',
    'FriisPropagationLossModel',
    'NakagamiPropagationLossModel',
  ];
  if (typeof val === 'string') {
    const found = valid.find((m) => m.toLowerCase() === val.trim().toLowerCase());
    if (found) return found;
  }
  return DEFAULT_WIFI_SETTINGS.propagationModel;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

interface ParsedRowIntermediate {
  mediaId: MediaId;
  flowId: FlowId | null;
  sourceNodeIndex: number | null;
  destNodeIndex: number | null;
  transmittedPackets: number;
  receivedPackets: number;
  receivedBytes?: number;
  averageDelayMs: number;
  measurementDurationSec: number;
  packetSizeBytes: number;
  bandwidthMbps: number;
  propagationDelayMs: number;
  wifiSettings: LinkConfiguration['wifiSettings'];
  nestedFlows?: RawFlowRecord[];
}

interface FlowMetricsValidationResult {
  valid: boolean;
  transmittedPackets: number;
  receivedPackets: number;
  receivedBytes?: number;
  averageDelayMs: number;
  measurementDurationSec: number;
  fieldIssues: string[];
}

function validateFlowMetricsFields(
  obj: Record<string, unknown>,
  fallbackDuration: NumericFieldInspection
): FlowMetricsValidationResult {
  const fieldIssues: string[] = [];

  // 1. transmitted_packets (required positive integer > 0)
  const txRaw = pickFirstDefined(obj, [
    'transmitted_packets',
    'tx_packets',
    'txpackets',
    'transmitted',
    'packet_count',
  ]);
  const txCheck = inspectNumericField(txRaw);
  let txVal = 0;
  if (txCheck.status === 'missing') {
    fieldIssues.push('transmitted_packets is missing (expected positive integer > 0)');
  } else if (txCheck.status === 'invalid' || !Number.isInteger(txCheck.value) || txCheck.value <= 0) {
    fieldIssues.push(
      `transmitted_packets (${txCheck.status === 'invalid' ? txCheck.raw : txCheck.value}) is invalid (expected positive integer > 0)`
    );
  } else {
    txVal = txCheck.value;
  }

  // 2. received_packets (required non-negative integer >= 0 and <= transmitted_packets)
  const rxRaw = pickFirstDefined(obj, [
    'received_packets',
    'rx_packets',
    'rxpackets',
    'received',
  ]);
  const rxCheck = inspectNumericField(rxRaw);
  let rxVal = 0;
  let rxValid = false;
  if (rxCheck.status === 'missing') {
    fieldIssues.push('received_packets is missing (expected integer >= 0)');
  } else if (rxCheck.status === 'invalid' || !Number.isInteger(rxCheck.value) || rxCheck.value < 0) {
    fieldIssues.push(
      `received_packets (${rxCheck.status === 'invalid' ? rxCheck.raw : rxCheck.value}) is invalid (expected non-negative integer >= 0)`
    );
  } else if (txCheck.status === 'ok' && txVal > 0 && rxCheck.value > txVal) {
    fieldIssues.push(
      `received_packets (${rxCheck.value}) cannot exceed transmitted_packets (${txVal})`
    );
  } else {
    rxVal = rxCheck.value;
    rxValid = true;
  }

  // 3. average_delay_ms (required finite number >= 0, or derived from delay_sum_*)
  const delayRaw = pickFirstDefined(obj, [
    'average_delay_ms',
    'avg_delay_ms',
    'delay_ms',
    'mean_delay_ms',
    'meandelayms',
  ]);
  const delayCheck = inspectNumericField(delayRaw);
  let delayVal = 0;
  if (delayCheck.status === 'ok') {
    if (delayCheck.value < 0) {
      fieldIssues.push(`average_delay_ms (${delayCheck.value}) is invalid (expected number >= 0 in ms)`);
    } else {
      delayVal = delayCheck.value;
    }
  } else if (delayCheck.status === 'invalid') {
    fieldIssues.push(`average_delay_ms (${delayCheck.raw}) is invalid (expected number >= 0 in ms)`);
  } else {
    // Missing direct average_delay_ms: try FlowMonitor delay_sum_*
    const delaySumNs = inspectNumericField(pickFirstDefined(obj, ['delay_sum_ns', 'delaysum_ns']));
    const delaySumMs = inspectNumericField(pickFirstDefined(obj, ['delay_sum_ms', 'delaysum_ms']));
    const delaySumS = inspectNumericField(pickFirstDefined(obj, ['delay_sum_s', 'delaysum_s']));

    let derived = false;
    if (rxValid) {
      if (delaySumNs.status === 'ok' && delaySumNs.value >= 0) {
        delayVal = rxVal > 0 ? delaySumNs.value / rxVal / 1_000_000 : 0;
        derived = true;
      } else if (delaySumMs.status === 'ok' && delaySumMs.value >= 0) {
        delayVal = rxVal > 0 ? delaySumMs.value / rxVal : 0;
        derived = true;
      } else if (delaySumS.status === 'ok' && delaySumS.value >= 0) {
        delayVal = rxVal > 0 ? (delaySumS.value / rxVal) * 1000 : 0;
        derived = true;
      }
    }

    if (!derived) {
      fieldIssues.push('average_delay_ms is missing (expected number >= 0 in ms)');
    }
  }

  // 4. measurement_duration_sec (required positive finite number > 0)
  const flowDurationRaw = pickFirstDefined(obj, [
    'measurement_duration_sec',
    'simulation_duration_sec',
    'duration_sec',
    'duration',
  ]);
  const flowDurationCheck = inspectNumericField(flowDurationRaw);
  const effectiveDurationCheck =
    flowDurationCheck.status !== 'missing' ? flowDurationCheck : fallbackDuration;

  let durationVal = 0;
  if (effectiveDurationCheck.status === 'missing') {
    fieldIssues.push('measurement_duration_sec is missing (expected positive number > 0 in seconds)');
  } else if (effectiveDurationCheck.status === 'invalid' || effectiveDurationCheck.value <= 0) {
    fieldIssues.push(
      `measurement_duration_sec (${
        effectiveDurationCheck.status === 'invalid'
          ? effectiveDurationCheck.raw
          : effectiveDurationCheck.value
      }) is invalid (expected positive number > 0 in seconds)`
    );
  } else {
    durationVal = effectiveDurationCheck.value;
  }

  // 5. received_bytes (optional, but if provided must be non-negative number >= 0)
  const rxBytesRaw = pickFirstDefined(obj, ['received_bytes', 'rx_bytes', 'rxbytes']);
  const rxBytesCheck = inspectNumericField(rxBytesRaw);
  let rxBytesVal: number | undefined;
  if (rxBytesCheck.status === 'invalid' || (rxBytesCheck.status === 'ok' && rxBytesCheck.value < 0)) {
    fieldIssues.push(
      `received_bytes (${rxBytesCheck.status === 'invalid' ? rxBytesCheck.raw : rxBytesCheck.value}) is invalid (expected integer >= 0)`
    );
  } else if (rxBytesCheck.status === 'ok') {
    rxBytesVal = Math.round(rxBytesCheck.value);
  }

  return {
    valid: fieldIssues.length === 0,
    transmittedPackets: txVal,
    receivedPackets: rxVal,
    receivedBytes: rxBytesVal,
    averageDelayMs: delayVal,
    measurementDurationSec: durationVal,
    fieldIssues,
  };
}

function parseNormalizedRow(
  obj: Record<string, unknown>,
  rowLabel: string,
  errors: string[],
  warnings: string[]
): ParsedRowIntermediate | null {
  const normalized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    normalized[normalizeKey(k)] = v;
  }

  const rawMedia =
    normalized.media ??
    normalized.media_id ??
    normalized.model ??
    normalized.link_model ??
    normalized.transmission_media;

  const mediaId = parseMediaId(rawMedia);
  if (!mediaId) {
    errors.push(
      `${rowLabel}: Unrecognized or missing media "${String(rawMedia ?? '')}". Expected "csma", "p2p", or "wifi".`
    );
    return null;
  }

  const defaults = DEFAULT_CONFIGS[mediaId];
  const pktSizeRaw = pickFirstDefined(normalized, ['packet_size_bytes', 'packet_size', 'packetsize']);
  const pktSizeCheck = inspectNumericField(pktSizeRaw);
  let packetSizeBytes = defaults.packetSizeBytes;
  if (pktSizeCheck.status === 'invalid' || (pktSizeCheck.status === 'ok' && (!Number.isInteger(pktSizeCheck.value) || pktSizeCheck.value <= 0))) {
    errors.push(
      `${rowLabel} (${MEDIA_METADATA[mediaId].shortName}): packet_size_bytes (${pktSizeCheck.status === 'invalid' ? pktSizeCheck.raw : pktSizeCheck.value}) is invalid (expected positive integer > 0).`
    );
    return null;
  } else if (pktSizeCheck.status === 'ok') {
    packetSizeBytes = pktSizeCheck.value;
  }

  const parentDurationCheck = inspectNumericField(
    pickFirstDefined(normalized, [
      'measurement_duration_sec',
      'simulation_duration_sec',
      'duration_sec',
      'duration',
    ])
  );

  const bwCheck = inspectNumericField(
    pickFirstDefined(normalized, ['bandwidth_mbps', 'data_rate_mbps'])
  );
  const bandwidthMbps =
    bwCheck.status === 'ok' && bwCheck.value > 0 ? bwCheck.value : defaults.bandwidthMbps;

  const propDelayCheck = inspectNumericField(
    pickFirstDefined(normalized, ['propagation_delay_ms', 'prop_delay_ms'])
  );
  const propagationDelayMs =
    propDelayCheck.status === 'ok' && propDelayCheck.value >= 0
      ? propDelayCheck.value
      : defaults.propagationDelayMs;

  const wifiSettings = {
    standard: parseWifiStandard(normalized.wifi_standard),
    channelConfig: parseWifiChannel(normalized.wifi_channel),
    propagationModel: parseWifiPropModel(normalized.wifi_propagation_model),
    distanceMeters: toFiniteNumber(normalized.wifi_distance_m) ?? DEFAULT_WIFI_SETTINGS.distanceMeters,
    txPowerDbm: toFiniteNumber(normalized.wifi_tx_power_dbm) ?? DEFAULT_WIFI_SETTINGS.txPowerDbm,
    rtsCtsEnabled:
      typeof normalized.wifi_rts_cts === 'boolean'
        ? normalized.wifi_rts_cts
        : String(normalized.wifi_rts_cts ?? '').toLowerCase() === 'true',
  };

  // Support nested "flows" array in JSON object
  const nestedFlowsRaw = Array.isArray(normalized.flows) ? normalized.flows : null;
  if (nestedFlowsRaw) {
    if (nestedFlowsRaw.length === 0) {
      errors.push(
        `${rowLabel} (${MEDIA_METADATA[mediaId].shortName}): "flows" array is empty; expected flow1, flow2, and flow3 records.`
      );
      return null;
    }

    const parsedFlows: RawFlowRecord[] = [];
    let nestedHasErrors = false;

    for (let i = 0; i < nestedFlowsRaw.length; i += 1) {
      const fItem = nestedFlowsRaw[i];
      if (!fItem || typeof fItem !== 'object' || Array.isArray(fItem)) {
        errors.push(
          `${rowLabel} (${MEDIA_METADATA[mediaId].shortName} · flow[${i}]): Each flow item must be a JSON object.`
        );
        nestedHasErrors = true;
        continue;
      }

      const fn: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fItem as Record<string, unknown>)) {
        fn[normalizeKey(k)] = v;
      }

      const rawFlowId = pickFirstDefined(fn, ['flow_id', 'flowid', 'flow', 'id']);
      const fid = parseFlowId(rawFlowId);
      const flowIssues: string[] = [];

      if (rawFlowId === undefined || rawFlowId === null || String(rawFlowId).trim() === '') {
        flowIssues.push('flow_id is missing (expected "flow1", "flow2", or "flow3")');
      } else if (!fid) {
        flowIssues.push(
          `flow_id "${String(rawFlowId)}" is invalid (expected "flow1", "flow2", or "flow3")`
        );
      }

      const metricsValidation = validateFlowMetricsFields(fn, parentDurationCheck);
      flowIssues.push(...metricsValidation.fieldIssues);

      if (flowIssues.length > 0 || !fid) {
        const flowDisplay = fid ?? (rawFlowId ? String(rawFlowId) : `flows[${i}]`);
        errors.push(
          `${rowLabel} (${MEDIA_METADATA[mediaId].shortName} · ${flowDisplay}): ${flowIssues.join('; ')}.`
        );
        nestedHasErrors = true;
        continue;
      }

      const flowIndex = FLOW_ORDER.indexOf(fid);
      const template = DEFAULT_FLOWS[flowIndex >= 0 ? flowIndex : 0];
      parsedFlows.push({
        flowId: fid,
        sourceNodeIndex: Math.round(toFiniteNumber(fn.source_node) ?? template.sourceNodeIndex),
        destNodeIndex: Math.round(toFiniteNumber(fn.dest_node) ?? template.destNodeIndex),
        transmittedPackets: metricsValidation.transmittedPackets,
        receivedPackets: metricsValidation.receivedPackets,
        receivedBytes: metricsValidation.receivedBytes,
        averageDelayMs: metricsValidation.averageDelayMs,
        measurementDurationSec: metricsValidation.measurementDurationSec,
      });
    }

    if (nestedHasErrors || parsedFlows.length === 0) {
      return null;
    }

    const totalTx = parsedFlows.reduce((s, f) => s + f.transmittedPackets, 0);
    const totalRx = parsedFlows.reduce((s, f) => s + f.receivedPackets, 0);
    const totalRxBytes = parsedFlows.reduce(
      (s, f) => s + (f.receivedBytes ?? f.receivedPackets * Math.round(packetSizeBytes)),
      0
    );
    const weightedDelay =
      totalRx > 0
        ? parsedFlows.reduce((s, f) => s + f.averageDelayMs * f.receivedPackets, 0) / totalRx
        : parsedFlows.reduce((s, f) => s + f.averageDelayMs, 0) / parsedFlows.length;
    const resolvedDuration =
      parentDurationCheck.status === 'ok' && parentDurationCheck.value > 0
        ? parentDurationCheck.value
        : (parsedFlows[0].measurementDurationSec ?? defaults.simulationDurationSec);

    return {
      mediaId,
      flowId: null,
      sourceNodeIndex: null,
      destNodeIndex: null,
      transmittedPackets: totalTx,
      receivedPackets: totalRx,
      receivedBytes: totalRxBytes,
      averageDelayMs: weightedDelay,
      measurementDurationSec: resolvedDuration,
      packetSizeBytes: Math.round(packetSizeBytes),
      bandwidthMbps,
      propagationDelayMs,
      wifiSettings,
      nestedFlows: parsedFlows,
    };
  }

  // Flat CSV or JSON row
  const hasFlowKey =
    'flow_id' in normalized || 'flowid' in normalized || 'flow' in normalized;
  const rawFlowId = pickFirstDefined(normalized, ['flow_id', 'flowid', 'flow']);
  const flowId = parseFlowId(rawFlowId);
  const rowIssues: string[] = [];

  if (hasFlowKey) {
    if (rawFlowId === undefined || rawFlowId === null || String(rawFlowId).trim() === '') {
      rowIssues.push('flow_id is missing (expected "flow1", "flow2", or "flow3")');
    } else if (!flowId) {
      rowIssues.push(
        `flow_id "${String(rawFlowId)}" is invalid (expected "flow1", "flow2", or "flow3")`
      );
    }
  }

  const metricsValidation = validateFlowMetricsFields(normalized, parentDurationCheck);
  rowIssues.push(...metricsValidation.fieldIssues);

  if (rowIssues.length > 0) {
    const flowTag = flowId ? ` · ${flowId}` : '';
    errors.push(
      `${rowLabel} (${MEDIA_METADATA[mediaId].shortName}${flowTag}): ${rowIssues.join('; ')}.`
    );
    return null;
  }

  const sourceNodeIndex = toFiniteNumber(normalized.source_node);
  const destNodeIndex = toFiniteNumber(normalized.dest_node);

  return {
    mediaId,
    flowId,
    sourceNodeIndex: sourceNodeIndex !== null ? Math.round(sourceNodeIndex) : null,
    destNodeIndex: destNodeIndex !== null ? Math.round(destNodeIndex) : null,
    transmittedPackets: metricsValidation.transmittedPackets,
    receivedPackets: metricsValidation.receivedPackets,
    receivedBytes: metricsValidation.receivedBytes,
    averageDelayMs: metricsValidation.averageDelayMs,
    measurementDurationSec: metricsValidation.measurementDurationSec,
    packetSizeBytes: Math.round(packetSizeBytes),
    bandwidthMbps,
    propagationDelayMs,
    wifiSettings,
  };
}

function finalizeGroupedRecords(
  rows: ParsedRowIntermediate[],
  warnings: string[]
): Partial<Record<MediaId, RawSimulationRecord>> {
  const byMedia: Partial<Record<MediaId, ParsedRowIntermediate[]>> = {};
  for (const row of rows) {
    const arr = byMedia[row.mediaId] ?? [];
    arr.push(row);
    byMedia[row.mediaId] = arr;
  }

  const records: Partial<Record<MediaId, RawSimulationRecord>> = {};

  for (const mediaId of MEDIA_ORDER) {
    const group = byMedia[mediaId];
    if (!group || group.length === 0) continue;

    // Check if nested flows exist
    const nestedHolder = group.find((g) => g.nestedFlows && g.nestedFlows.length > 0);
    if (nestedHolder && nestedHolder.nestedFlows) {
      const flowsConfig = cloneFlows();
      for (const nf of nestedHolder.nestedFlows) {
        const idx = FLOW_ORDER.indexOf(nf.flowId);
        if (idx >= 0) {
          flowsConfig[idx].packetCount = nf.transmittedPackets;
        }
      }
      if (nestedHolder.nestedFlows.length < 3) {
        const present = new Set(nestedHolder.nestedFlows.map((f) => f.flowId));
        const missing = FLOW_ORDER.filter((id) => !present.has(id));
        warnings.push(
          `${MEDIA_METADATA[mediaId].shortName}: missing ${missing.join(', ')} (imported ${nestedHolder.nestedFlows.length} of 3 flows).`
        );
      }
      records[mediaId] = {
        mediaId,
        transmittedPackets: nestedHolder.transmittedPackets,
        receivedPackets: nestedHolder.receivedPackets,
        receivedBytes: nestedHolder.receivedBytes,
        averageDelayMs: nestedHolder.averageDelayMs,
        measurementDurationSec: nestedHolder.measurementDurationSec,
        flows: nestedHolder.nestedFlows,
        config: {
          flows: flowsConfig,
          packetCount: sumFlowPackets(flowsConfig),
          packetSizeBytes: nestedHolder.packetSizeBytes,
          bandwidthMbps: nestedHolder.bandwidthMbps,
          propagationDelayMs: nestedHolder.propagationDelayMs,
          simulationDurationSec: nestedHolder.measurementDurationSec,
          wifiSettings: nestedHolder.wifiSettings,
        },
      };
      continue;
    }

    // Check if per-flow flat rows exist (e.g., CSV with flow_id = flow1, flow2, flow3)
    const flowRows = group.filter((r) => r.flowId !== null);
    if (flowRows.length > 0) {
      const flowMap = new Map<FlowId, RawFlowRecord>();
      for (const fr of flowRows) {
        const fid = fr.flowId!;
        const idx = FLOW_ORDER.indexOf(fid);
        const template = DEFAULT_FLOWS[idx >= 0 ? idx : 0];
        if (flowMap.has(fid)) {
          warnings.push(
            `Duplicate entry for ${MEDIA_METADATA[mediaId].shortName} ${template.label}; kept latest row.`
          );
        }
        flowMap.set(fid, {
          flowId: fid,
          sourceNodeIndex: fr.sourceNodeIndex ?? template.sourceNodeIndex,
          destNodeIndex: fr.destNodeIndex ?? template.destNodeIndex,
          transmittedPackets: fr.transmittedPackets,
          receivedPackets: fr.receivedPackets,
          receivedBytes: fr.receivedBytes,
          averageDelayMs: fr.averageDelayMs,
          measurementDurationSec: fr.measurementDurationSec,
        });
      }

      const orderedFlows: RawFlowRecord[] = FLOW_ORDER.map((fid) => flowMap.get(fid)).filter(
        (item): item is RawFlowRecord => Boolean(item)
      );

      if (orderedFlows.length < 3) {
        const present = new Set(orderedFlows.map((f) => f.flowId));
        const missing = FLOW_ORDER.filter((id) => !present.has(id));
        warnings.push(
          `${MEDIA_METADATA[mediaId].shortName}: missing ${missing.join(', ')} (imported ${orderedFlows.length} of 3 flows).`
        );
      }

      const refRow = flowRows[flowRows.length - 1];
      const totalTx = orderedFlows.reduce((s, f) => s + f.transmittedPackets, 0);
      const totalRx = orderedFlows.reduce((s, f) => s + f.receivedPackets, 0);
      const totalRxBytes = orderedFlows.reduce(
        (s, f) => s + (f.receivedBytes ?? f.receivedPackets * refRow.packetSizeBytes),
        0
      );
      const weightedDelay =
        totalRx > 0
          ? orderedFlows.reduce((s, f) => s + f.averageDelayMs * f.receivedPackets, 0) / totalRx
          : orderedFlows.reduce((s, f) => s + f.averageDelayMs, 0) / orderedFlows.length;

      const flowsConfig: [TrafficFlowConfig, TrafficFlowConfig, TrafficFlowConfig] = cloneFlows();
      for (const oflow of orderedFlows) {
        const idx = FLOW_ORDER.indexOf(oflow.flowId);
        if (idx >= 0) {
          flowsConfig[idx].packetCount = oflow.transmittedPackets;
        }
      }

      records[mediaId] = {
        mediaId,
        transmittedPackets: totalTx,
        receivedPackets: totalRx,
        receivedBytes: totalRxBytes,
        averageDelayMs: weightedDelay,
        measurementDurationSec: refRow.measurementDurationSec,
        flows: orderedFlows,
        config: {
          flows: flowsConfig,
          packetCount: sumFlowPackets(flowsConfig),
          packetSizeBytes: refRow.packetSizeBytes,
          bandwidthMbps: refRow.bandwidthMbps,
          propagationDelayMs: refRow.propagationDelayMs,
          simulationDurationSec: refRow.measurementDurationSec,
          wifiSettings: refRow.wifiSettings,
        },
      };
      continue;
    }

    // Aggregate-only single row fallback
    if (group.length > 1) {
      warnings.push(`Duplicate entry for ${MEDIA_METADATA[mediaId].shortName}; kept latest row.`);
    }
    const latest = group[group.length - 1];
    const flowsConfig = cloneFlows();
    records[mediaId] = {
      mediaId,
      transmittedPackets: latest.transmittedPackets,
      receivedPackets: latest.receivedPackets,
      receivedBytes: latest.receivedBytes,
      averageDelayMs: latest.averageDelayMs,
      measurementDurationSec: latest.measurementDurationSec,
      flows: [],
      config: {
        flows: flowsConfig,
        packetCount: latest.transmittedPackets,
        packetSizeBytes: latest.packetSizeBytes,
        bandwidthMbps: latest.bandwidthMbps,
        propagationDelayMs: latest.propagationDelayMs,
        simulationDurationSec: latest.measurementDurationSec,
        wifiSettings: latest.wifiSettings,
      },
    };
  }

  return records;
}

function collectMeasurementCandidates(
  items: Array<{ rowLabel: string; obj: Record<string, unknown> }>
): Array<{ rxRaw: unknown; delayRaw: unknown }> {
  const candidates: Array<{ rxRaw: unknown; delayRaw: unknown }> = [];
  for (const item of items) {
    const normalized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(item.obj)) {
      normalized[normalizeKey(k)] = v;
    }
    if (Array.isArray(normalized.flows) && normalized.flows.length > 0) {
      for (const fItem of normalized.flows) {
        if (!fItem || typeof fItem !== 'object' || Array.isArray(fItem)) continue;
        const fn: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(fItem as Record<string, unknown>)) {
          fn[normalizeKey(k)] = v;
        }
        candidates.push({
          rxRaw: pickFirstDefined(fn, ['received_packets', 'rx_packets', 'rxpackets', 'received']),
          delayRaw: pickFirstDefined(fn, [
            'average_delay_ms',
            'avg_delay_ms',
            'delay_ms',
            'mean_delay_ms',
            'meandelayms',
            'delay_sum_ns',
            'delay_sum_ms',
            'delay_sum_s',
          ]),
        });
      }
    } else {
      candidates.push({
        rxRaw: pickFirstDefined(normalized, ['received_packets', 'rx_packets', 'rxpackets', 'received']),
        delayRaw: pickFirstDefined(normalized, [
          'average_delay_ms',
          'avg_delay_ms',
          'delay_ms',
          'mean_delay_ms',
          'meandelayms',
          'delay_sum_ns',
          'delay_sum_ms',
          'delay_sum_s',
        ]),
      });
    }
  }
  return candidates;
}

function isUnpopulatedTemplate(
  items: Array<{ rowLabel: string; obj: Record<string, unknown> }>,
  hasTemplateMarker: boolean
): boolean {
  const candidates = collectMeasurementCandidates(items);
  if (candidates.length === 0) return false;
  const allMeasurementsMissing = candidates.every(
    (c) =>
      inspectNumericField(c.rxRaw).status === 'missing' &&
      inspectNumericField(c.delayRaw).status === 'missing'
  );
  if (allMeasurementsMissing) return true;
  if (hasTemplateMarker) {
    const nonePopulated = candidates.every(
      (c) =>
        inspectNumericField(c.rxRaw).status === 'missing' ||
        inspectNumericField(c.delayRaw).status === 'missing'
    );
    return nonePopulated;
  }
  return false;
}

export function parseAndValidateNs3File(
  fileName: string,
  content: string
): ImportValidationResult {
  const lower = fileName.toLowerCase();
  const format: 'csv' | 'json' = lower.endsWith('.json') ? 'json' : 'csv';
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsedRows: ParsedRowIntermediate[] = [];

  if (!content.trim()) {
    return {
      ok: false,
      records: {},
      errors: ['The uploaded file is empty.'],
      warnings: [],
      fileName,
      format,
    };
  }

  let rawItems: Array<{ rowLabel: string; obj: Record<string, unknown> }> = [];
  let hasTemplateMarker = false;
  let isDemoData = false;

  if (format === 'json') {
    try {
      const parsed = JSON.parse(content) as unknown;

      if (Array.isArray(parsed)) {
        rawItems = parsed
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
          .map((obj, idx) => ({ rowLabel: `Entry #${idx + 1}`, obj }));
      } else if (parsed && typeof parsed === 'object') {
        const container = parsed as Record<string, unknown>;
        if (container._template_status === 'UNPOPULATED_TEMPLATE') {
          hasTemplateMarker = true;
        }
        const classificationText = [
          container.data_classification,
          container.data_type,
          container.source,
          container.note,
        ]
          .filter((v): v is string => typeof v === 'string')
          .join(' ')
          .toUpperCase();
        if (classificationText.includes('DEMO DATA') || classificationText.includes('DEMO_DATA')) {
          isDemoData = true;
        }
        const listCandidate = container.results ?? container.models ?? container.simulations;
        if (Array.isArray(listCandidate)) {
          rawItems = listCandidate
            .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
            .map((obj, idx) => ({ rowLabel: `Entry #${idx + 1}`, obj }));
        } else {
          const ignoredMetadataKeys = new Set([
            'schema_guide',
            'field_types',
            'metadata',
            'instructions',
            'example',
          ]);
          for (const [k, v] of Object.entries(container)) {
            if (ignoredMetadataKeys.has(normalizeKey(k))) continue;
            if (v && typeof v === 'object' && !Array.isArray(v)) {
              const obj = { media: k, ...(v as Record<string, unknown>) };
              rawItems.push({ rowLabel: `Key "${k}"`, obj });
            }
          }
        }
      }

      if (rawItems.length === 0) {
        errors.push('JSON must contain an array of simulation objects or a "results" array.');
      }
    } catch {
      errors.push('Invalid JSON syntax. Please check commas, quotes, and brackets.');
    }
  } else {
    const rawLines = content.split(/\r?\n/).map((line) => line.trim());
    if (
      rawLines.some(
        (line) =>
          line.startsWith('#') &&
          (line.toUpperCase().includes('DEMO DATA') || line.toUpperCase().includes('DEMO_DATA'))
      )
    ) {
      isDemoData = true;
    }
    const lines = rawLines.filter((line) => line.length > 0 && !line.startsWith('#'));

    if (lines.length < 2) {
      errors.push('CSV file must include a header row and at least one data row.');
    } else {
      const headers = parseCsvLine(lines[0]);
      for (let rowIdx = 1; rowIdx < lines.length; rowIdx += 1) {
        const values = parseCsvLine(lines[rowIdx]);
        if (values.length !== headers.length) {
          errors.push(
            `Row ${rowIdx + 1}: Expected ${headers.length} columns but found ${values.length}.`
          );
          continue;
        }
        const rowObj: Record<string, unknown> = {};
        headers.forEach((h, i) => {
          rowObj[h] = values[i];
        });
        rawItems.push({ rowLabel: `Row ${rowIdx + 1}`, obj: rowObj });
      }
    }
  }

  if (errors.length === 0 && rawItems.length > 0) {
    if (isUnpopulatedTemplate(rawItems, hasTemplateMarker)) {
      errors.push(
        'Empty schema template detected: received_packets and average_delay_ms are still blank/null. This template only defines the expected schema — run your NS-3 simulation and fill in actual FlowMonitor measurements before importing.'
      );
    } else {
      for (const item of rawItems) {
        const row = parseNormalizedRow(item.obj, item.rowLabel, errors, warnings);
        if (row) parsedRows.push(row);
      }
    }
  }

  const records = finalizeGroupedRecords(parsedRows, warnings);
  const importedList = Object.values(records).filter((r): r is RawSimulationRecord => Boolean(r));
  const importedCount = importedList.length;
  if (importedCount === 0 && errors.length === 0) {
    errors.push('No valid CSMA, Point-to-Point, or Wi-Fi simulation records were found.');
  } else if (
    errors.length === 0 &&
    importedCount > 0 &&
    importedList.every(
      (rec) =>
        rec.receivedPackets === 0 &&
        (rec.receivedBytes ?? 0) === 0 &&
        rec.averageDelayMs === 0
    )
  ) {
    errors.push(
      'No Simulation Results Available in this file: all received_packets, received_bytes, and average_delay_ms values are 0. Populate the file with actual NS-3 FlowMonitor output before importing.'
    );
  }

  return {
    ok: errors.length === 0 && importedCount > 0,
    records,
    errors,
    warnings,
    fileName,
    format,
    isDemoData,
  };
}

export function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

interface DemoTemplateRow {
  media: MediaId;
  flow_id: FlowId;
  transmitted_packets: number;
  received_packets: number;
  average_delay_ms: number;
  measurement_duration_sec: number;
}

function buildDemoTemplateRows(
  configs: Record<MediaId, LinkConfiguration> = DEFAULT_CONFIGS
): DemoTemplateRow[] {
  const rows: DemoTemplateRow[] = [];
  for (const mediaId of MEDIA_ORDER) {
    const cfg = configs[mediaId] ?? DEFAULT_CONFIGS[mediaId];
    const assumption = DEMO_MEDIA_ASSUMPTIONS[mediaId];
    for (let idx = 0; idx < cfg.flows.length; idx += 1) {
      const flow = cfg.flows[idx];
      const tx = Math.max(1, Math.round(flow.packetCount));
      const rx = Math.min(tx, Math.max(0, Math.round(tx * assumption.deliveryRate)));
      rows.push({
        media: mediaId,
        flow_id: flow.id,
        transmitted_packets: tx,
        received_packets: rx,
        average_delay_ms: assumption.flowDelaysMs[idx],
        measurement_duration_sec: DEMO_MEASUREMENT_DURATION_SEC,
      });
    }
  }
  return rows;
}

/**
 * Downloads netpulse_demo_results.csv containing 9 populated DEMO DATA example records
 * covering csma, p2p, and wifi across flow1, flow2, and flow3.
 */
export function downloadNs3CsvTemplate(
  configs: Record<MediaId, LinkConfiguration> = DEFAULT_CONFIGS
): string {
  const rows = buildDemoTemplateRows(configs);
  const filename = 'netpulse_demo_results.csv';

  const csv = [
    '# DEMO DATA - ILLUSTRATIVE EXAMPLE ONLY (NOT ACTUAL NS-3 SIMULATION RESULTS)',
    '# Replace these sample numbers with actual NS-3 FlowMonitor measurements for real evaluation.',
    'media,flow_id,transmitted_packets,received_packets,average_delay_ms,measurement_duration_sec',
    ...rows.map(
      (r) =>
        `${r.media},${r.flow_id},${r.transmitted_packets},${r.received_packets},${r.average_delay_ms},${r.measurement_duration_sec}`
    ),
  ].join('\n');

  triggerDownload(filename, csv, 'text/csv;charset=utf-8;');
  return filename;
}

/**
 * Downloads netpulse_demo_results.json containing 9 populated DEMO DATA example records
 * covering csma, p2p, and wifi across flow1, flow2, and flow3.
 */
export function downloadNs3JsonTemplate(
  configs: Record<MediaId, LinkConfiguration> = DEFAULT_CONFIGS
): string {
  const rows = buildDemoTemplateRows(configs);
  const filename = 'netpulse_demo_results.json';

  const payload = {
    data_classification: 'DEMO_DATA',
    note: 'DEMO DATA - ILLUSTRATIVE EXAMPLE ONLY (NOT ACTUAL NS-3 SIMULATION RESULTS). Replace with actual NS-3 FlowMonitor measurements for real evaluation.',
    results: rows,
  };

  triggerDownload(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8;');
  return filename;
}

export const NS3_CSV_FORMAT_EXAMPLE = `media,flow_id,source_node,dest_node,transmitted_packets,received_packets,packet_size_bytes,received_bytes,average_delay_ms,measurement_duration_sec
csma,flow1,0,1,5000,4980,1024,5099520,2.415,10
csma,flow2,1,2,6000,5964,1024,6107136,2.890,10
csma,flow3,2,3,7000,6944,1024,7110656,3.310,10
p2p,flow1,0,1,5000,5000,1024,5120000,0.412,10
p2p,flow2,1,2,6000,6000,1024,6144000,0.445,10
p2p,flow3,2,3,7000,7000,1024,7168000,0.481,10
wifi,flow1,0,1,5000,4790,1024,4904960,6.840,10
wifi,flow2,1,2,6000,5670,1024,5806080,8.120,10
wifi,flow3,2,3,7000,6510,1024,6666240,9.450,10`;

export const NS3_JSON_FORMAT_EXAMPLE = `{
  "source": "NS-3 4-Node 3-Flow FlowMonitor Output",
  "results": [
    {
      "media": "csma",
      "packet_size_bytes": 1024,
      "measurement_duration_sec": 10,
      "flows": [
        { "flow_id": "flow1", "transmitted_packets": 5000, "received_packets": 4980, "received_bytes": 5099520, "average_delay_ms": 2.415 },
        { "flow_id": "flow2", "transmitted_packets": 6000, "received_packets": 5964, "received_bytes": 6107136, "average_delay_ms": 2.890 },
        { "flow_id": "flow3", "transmitted_packets": 7000, "received_packets": 6944, "received_bytes": 7110656, "average_delay_ms": 3.310 }
      ]
    },
    {
      "media": "p2p",
      "packet_size_bytes": 1024,
      "measurement_duration_sec": 10,
      "flows": [
        { "flow_id": "flow1", "transmitted_packets": 5000, "received_packets": 5000, "average_delay_ms": 0.412 },
        { "flow_id": "flow2", "transmitted_packets": 6000, "received_packets": 6000, "average_delay_ms": 0.445 },
        { "flow_id": "flow3", "transmitted_packets": 7000, "received_packets": 7000, "average_delay_ms": 0.481 }
      ]
    },
    {
      "media": "wifi",
      "packet_size_bytes": 1024,
      "measurement_duration_sec": 10,
      "flows": [
        { "flow_id": "flow1", "transmitted_packets": 5000, "received_packets": 4790, "average_delay_ms": 6.840 },
        { "flow_id": "flow2", "transmitted_packets": 6000, "received_packets": 5670, "average_delay_ms": 8.120 },
        { "flow_id": "flow3", "transmitted_packets": 7000, "received_packets": 6510, "average_delay_ms": 9.450 }
      ]
    }
  ]
}`;

export function exportComparisonCsv(
  metricsMap: Partial<Record<MediaId, CalculatedPerformanceMetrics>>,
  dataSourceLabel: string
): void {
  const rows: string[] = [];
  rows.push(`# Provenance,${dataSourceLabel}`);
  rows.push(
    [
      'Scope',
      'Transmission Media',
      'Link Model',
      'NS-3 Channel Class',
      'Flow',
      'Transmitted Packets',
      'Received Packets',
      'Lost Packets',
      'Packet Size (Bytes)',
      'Received Bytes',
      'Bandwidth (Mbps)',
      'Propagation Delay (ms)',
      'Measurement Duration (s)',
      'Average Delay (ms)',
      'Packet Loss (%)',
      'Throughput (Mbps)',
    ].join(',')
  );

  for (const id of MEDIA_ORDER) {
    const m = metricsMap[id];
    if (!m) continue;
    rows.push(
      [
        'Overall Network',
        `"${m.mediaLabel}"`,
        `"${m.linkModelLabel}"`,
        `"${m.ns3ChannelClass}"`,
        'All 3 Flows',
        m.transmittedPackets,
        m.receivedPackets,
        m.lostPackets,
        m.config.packetSizeBytes,
        m.receivedBytes,
        m.config.bandwidthMbps,
        m.config.propagationDelayMs,
        m.measurementDurationSec,
        m.averageDelayMs.toFixed(3),
        m.packetLossPercent.toFixed(2),
        m.throughputMbps.toFixed(4),
      ].join(',')
    );

    for (const f of m.flows) {
      rows.push(
        [
          'Individual Flow',
          `"${m.mediaLabel}"`,
          `"${m.linkModelLabel}"`,
          `"${m.ns3ChannelClass}"`,
          `"${f.label}: ${f.sourceNodeName} -> ${f.destNodeName}"`,
          f.transmittedPackets,
          f.receivedPackets,
          f.lostPackets,
          m.config.packetSizeBytes,
          f.receivedBytes,
          m.config.bandwidthMbps,
          m.config.propagationDelayMs,
          f.measurementDurationSec,
          f.averageDelayMs.toFixed(3),
          f.packetLossPercent.toFixed(2),
          f.throughputMbps.toFixed(4),
        ].join(',')
      );
    }
  }

  const best = getBestPerformers(metricsMap);
  if (best.length > 0) {
    rows.push('');
    rows.push('Best Performer Summary,Winner(s),Value,Criterion');
    for (const entry of best) {
      rows.push(
        `"${entry.metricLabel}","${entry.winnerNames.join(' & ')}","${entry.formattedValue}","${entry.ruleLabel}"`
      );
    }
  }

  triggerDownload('ns3_4node_comparison_results.csv', rows.join('\n'), 'text/csv;charset=utf-8;');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadPerformanceReport(
  metricsMap: Partial<Record<MediaId, CalculatedPerformanceMetrics>>,
  dataSourceLabel: string
): void {
  const rows = MEDIA_ORDER.map((id) => metricsMap[id]).filter(
    (item): item is CalculatedPerformanceMetrics => Boolean(item)
  );
  if (rows.length === 0) return;

  const best = getBestPerformers(metricsMap);
  const generatedAt = new Date().toLocaleString();

  const buildSvgBars = (
    title: string,
    unit: string,
    getter: (m: CalculatedPerformanceMetrics) => number,
    decimals: number,
    criterion: string
  ) => {
    const maxVal = Math.max(...rows.map(getter), 0.001);
    const barRows = rows
      .map((m, idx) => {
        const val = getter(m);
        const widthPct = Math.max(4, Math.round((val / maxVal) * 260));
        const y = 18 + idx * 38;
        const color = MEDIA_METADATA[m.mediaId].accentHex;
        return `
          <text x="0" y="${y + 15}" font-size="12" fill="#1e293b" font-family="sans-serif">${escapeHtml(m.mediaLabel)}</text>
          <rect x="115" y="${y}" width="${widthPct}" height="20" rx="4" fill="${color}" />
          <text x="${123 + widthPct}" y="${y + 15}" font-size="12" font-weight="600" fill="#0f172a" font-family="monospace">${val.toFixed(decimals)} ${escapeHtml(unit)}</text>
        `;
      })
      .join('');

    return `
      <div class="chart-box">
        <div class="chart-head">
          <strong>${escapeHtml(title)}</strong>
          <span>${escapeHtml(criterion)}</span>
        </div>
        <svg viewBox="0 0 470 ${28 + rows.length * 38}" width="100%" role="img" aria-label="${escapeHtml(title)}">
          ${barRows}
        </svg>
      </div>
    `;
  };

  const flowRowsHtml = rows
    .flatMap((r) =>
      r.flows.map(
        (f) => `
          <tr>
            <td><strong>${escapeHtml(r.mediaLabel)}</strong></td>
            <td>${escapeHtml(f.label)} (${escapeHtml(f.sourceIp)} → ${escapeHtml(f.destIp)})</td>
            <td class="num">${f.transmittedPackets.toLocaleString()}</td>
            <td class="num">${f.receivedPackets.toLocaleString()}</td>
            <td class="num">${f.lostPackets.toLocaleString()}</td>
            <td class="num">${f.averageDelayMs.toFixed(3)} ms</td>
            <td class="num">${f.packetLossPercent.toFixed(2)}%</td>
            <td class="num"><strong>${f.throughputMbps.toFixed(3)} Mbps</strong></td>
          </tr>`
      )
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>NetPulse 4-Node NS-3 Performance Comparison Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #f8fafc; line-height: 1.5; }
    .container { max-width: 980px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e2e8f0; padding-bottom: 18px; gap: 16px; }
    .brand { font-size: 13px; font-weight: 700; color: #0369a1; letter-spacing: 0.04em; text-transform: uppercase; }
    h1 { font-size: 22px; margin: 6px 0 4px; color: #0f172a; }
    .meta { font-size: 12px; color: #475569; }
    .provenance { margin: 18px 0; padding: 12px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; ${
      dataSourceLabel.startsWith('DEMO DATA')
        ? 'background: #fffbeb; border: 1px solid #fcd34d; color: #92400e;'
        : 'background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46;'
    } }
    h2 { font-size: 16px; margin: 26px 0 12px; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #f8fafc; }
    .kpi-label { font-size: 12px; color: #475569; }
    .kpi-winner { font-size: 15px; font-weight: 700; margin-top: 6px; color: #0f172a; }
    .kpi-val { font-family: monospace; font-size: 14px; font-weight: 600; color: #0369a1; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12.5px; }
    th, td { border: 1px solid #e2e8f0; padding: 9px 10px; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    td.num, th.num { text-align: right; font-family: monospace; }
    .charts-grid { display: grid; grid-template-columns: 1fr; gap: 14px; margin-top: 12px; }
    .chart-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #ffffff; }
    .chart-head { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 8px; color: #334155; }
    .formulas { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; font-size: 12.5px; }
    .formula-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #f8fafc; font-family: monospace; }
    .print-note { margin-top: 24px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    @media print { body { background: #fff; padding: 0; } .container { border: none; padding: 12px; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">NetPulse · Computer Networks Capstone Report (4-Node · 3-Flow)</div>
        <h1>Impact of Transmission Media on Delay, Loss and Throughput Using Different Link Models (NS-3)</h1>
        <div class="meta">Twisted Pair (CSMA) · Fiber Optic (Point-to-Point Chain) · Wireless (Wi-Fi)</div>
      </div>
      <div class="meta" style="text-align:right; white-space:nowrap;">
        Generated:<br /><strong>${escapeHtml(generatedAt)}</strong>
      </div>
    </div>

    <div class="provenance">
      Data Source: ${escapeHtml(dataSourceLabel)}
    </div>

    <h2>1. Metric-Wise Best Performers (Overall 4-Node Network)</h2>
    <div class="kpi-grid">
      ${best
        .map(
          (b) => `
        <div class="kpi">
          <div class="kpi-label">${escapeHtml(b.metricLabel)} (${escapeHtml(b.ruleLabel)})</div>
          <div class="kpi-winner">${escapeHtml(b.winnerNames.join(' & '))}</div>
          <div class="kpi-val">${escapeHtml(b.formattedValue)}</div>
        </div>`
        )
        .join('')}
    </div>

    <h2>2. Overall Performance Comparison Table</h2>
    <table>
      <thead>
        <tr>
          <th>Transmission Media</th>
          <th>NS-3 Link Model</th>
          <th class="num">Tx Pkts</th>
          <th class="num">Rx Pkts</th>
          <th class="num">Lost</th>
          <th class="num">Bandwidth</th>
          <th class="num">Duration</th>
          <th class="num">Avg Delay</th>
          <th class="num">Packet Loss</th>
          <th class="num">Throughput</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r) => `
          <tr>
            <td><strong>${escapeHtml(r.mediaLabel)}</strong></td>
            <td>${escapeHtml(r.linkModelLabel)} (${escapeHtml(r.ns3ChannelClass)})</td>
            <td class="num">${r.transmittedPackets.toLocaleString()}</td>
            <td class="num">${r.receivedPackets.toLocaleString()}</td>
            <td class="num">${r.lostPackets.toLocaleString()}</td>
            <td class="num">${r.config.bandwidthMbps} Mbps</td>
            <td class="num">${r.measurementDurationSec} s</td>
            <td class="num">${r.averageDelayMs.toFixed(3)} ms</td>
            <td class="num">${r.packetLossPercent.toFixed(2)}%</td>
            <td class="num"><strong>${r.throughputMbps.toFixed(3)} Mbps</strong></td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>

    ${
      flowRowsHtml
        ? `<h2>3. Individual Flow Statistics (Flow 1, Flow 2, Flow 3)</h2>
    <table>
      <thead>
        <tr>
          <th>Media</th>
          <th>Flow Path</th>
          <th class="num">Tx Pkts</th>
          <th class="num">Rx Pkts</th>
          <th class="num">Lost</th>
          <th class="num">Avg Delay</th>
          <th class="num">Packet Loss</th>
          <th class="num">Throughput</th>
        </tr>
      </thead>
      <tbody>
        ${flowRowsHtml}
      </tbody>
    </table>`
        : ''
    }

    <h2>${flowRowsHtml ? '4' : '3'}. Visual Comparison Charts</h2>
    <div class="charts-grid">
      ${buildSvgBars('End-to-End Average Delay', 'ms', (m) => m.averageDelayMs, 3, 'Lower is better')}
      ${buildSvgBars('Packet Loss Percentage', '%', (m) => m.packetLossPercent, 2, 'Lower is better')}
      ${buildSvgBars('Measured Throughput', 'Mbps', (m) => m.throughputMbps, 3, 'Higher is better')}
    </div>

    <h2>${flowRowsHtml ? '5' : '4'}. Calculation Formulas</h2>
    <div class="formulas">
      <div class="formula-card">
        <strong>Packet Loss (%)</strong><br />
        ((Transmitted Packets - Received Packets) / Transmitted Packets) × 100
      </div>
      <div class="formula-card">
        <strong>Throughput (Mbps)</strong><br />
        (Received Bytes × 8) / (Measurement Duration × 1,000,000)
      </div>
    </div>

    <div class="print-note">
      <span>Generated by NetPulse NS-3 Link Performance Analyzer</span>
      <span>Tip: Open in any browser and use Print → Save as PDF for submission.</span>
    </div>
  </div>
</body>
</html>`;

  triggerDownload('netpulse_4node_performance_report.html', html, 'text/html;charset=utf-8;');
}
