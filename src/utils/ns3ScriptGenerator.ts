import { LinkConfiguration, MediaId } from '../types/network';

function mapWifiStandardToNs3Enum(standard: LinkConfiguration['wifiSettings']['standard']): string {
  switch (standard) {
    case '802.11a':
      return 'WIFI_STANDARD_80211a';
    case '802.11b':
      return 'WIFI_STANDARD_80211b';
    case '802.11g':
      return 'WIFI_STANDARD_80211g';
    case '802.11n':
      return 'WIFI_STANDARD_80211n';
    case '802.11ac':
      return 'WIFI_STANDARD_80211ac';
    case '802.11ax':
      return 'WIFI_STANDARD_80211ax';
  }
}

export function generateNs3FourNodeScript(
  configs: Record<MediaId, LinkConfiguration>
): string {
  const shared = configs.csma;
  const f1 = shared.flows[0].packetCount;
  const f2 = shared.flows[1].packetCount;
  const f3 = shared.flows[2].packetCount;
  const pktSize = shared.packetSizeBytes;
  const duration = shared.simulationDurationSec;
  const wifi = configs.wifi.wifiSettings;
  const wifiStdEnum = mapWifiStandardToNs3Enum(wifi.standard);

  return `/* -*- Mode:C++; c-file-style:"gnu"; indent-tabs-mode:nil; -*- */
/*
 * NetPulse Capstone Simulation: 4-Node, 3-Flow Comparison Across Link Models
 * Nodes:
 *   Node 0 (Computer 1) -> Node 1 (Computer 2) : Flow 1 (${f1} packets)
 *   Node 1 (Computer 2) -> Node 2 (Computer 3) : Flow 2 (${f2} packets)
 *   Node 2 (Computer 3) -> Node 3 (Computer 4) : Flow 3 (${f3} packets)
 *
 * Models Evaluated:
 *   1. Twisted Pair (CSMA)         : ns3::CsmaChannel (4 nodes on shared bus)
 *   2. Fiber Optic (PointToPoint)  : 3 ns3::PointToPointChannel links in a chain
 *   3. Wireless (Wi-Fi)            : ns3::YansWifiChannel (4 wireless nodes)
 *
 * Build & Run inside ns-3 scratch/:
 *   ./ns3 run "scratch/netpulse_4node_3flow"
 * Output:
 *   Writes ns3_4node_results.csv ready for import into NetPulse.
 */

#include "ns3/applications-module.h"
#include "ns3/core-module.h"
#include "ns3/csma-module.h"
#include "ns3/flow-monitor-module.h"
#include "ns3/internet-module.h"
#include "ns3/mobility-module.h"
#include "ns3/point-to-point-module.h"
#include "ns3/wifi-module.h"

#include <fstream>
#include <iomanip>
#include <string>
#include <vector>

using namespace ns3;

NS_LOG_COMPONENT_DEFINE("NetPulseFourNodeThreeFlow");

struct FlowSpec
{
  std::string flowId;
  uint32_t srcNode;
  uint32_t dstNode;
  uint32_t packets;
  uint16_t port;
};

struct FlowResultRow
{
  std::string media;
  std::string flowId;
  uint32_t srcNode;
  uint32_t dstNode;
  uint32_t txPackets;
  uint32_t rxPackets;
  uint32_t packetSizeBytes;
  uint64_t rxBytes;
  double avgDelayMs;
  double durationSec;
  double bandwidthMbps;
  double propDelayMs;
};

static std::vector<FlowResultRow>
RunModelSimulation(const std::string& media,
                   double bandwidthMbps,
                   double propDelayMs,
                   uint32_t packetSizeBytes,
                   double durationSec,
                   const std::vector<FlowSpec>& flows)
{
  NodeContainer nodes;
  nodes.Create(4); // Node 0..3 (Computer 1..4)

  InternetStackHelper stack;
  stack.Install(nodes);

  Ipv4AddressHelper address;
  std::vector<Ipv4Address> destAddrs(3);

  if (media == "csma")
  {
    CsmaHelper csma;
    csma.SetChannelAttribute("DataRate",
                             DataRateValue(DataRate(std::to_string(bandwidthMbps) + "Mbps")));
    csma.SetChannelAttribute("Delay", TimeValue(MilliSeconds(propDelayMs)));

    NetDeviceContainer devices = csma.Install(nodes);
    address.SetBase("10.1.1.0", "255.255.255.0");
    Ipv4InterfaceContainer ifaces = address.Assign(devices);

    // Flow 1: 0->1, Flow 2: 1->2, Flow 3: 2->3
    destAddrs[0] = ifaces.GetAddress(1);
    destAddrs[1] = ifaces.GetAddress(2);
    destAddrs[2] = ifaces.GetAddress(3);
  }
  else if (media == "p2p")
  {
    PointToPointHelper p2p;
    p2p.SetDeviceAttribute("DataRate",
                           DataRateValue(DataRate(std::to_string(bandwidthMbps) + "Mbps")));
    p2p.SetChannelAttribute("Delay", TimeValue(MilliSeconds(propDelayMs)));

    // 3 Point-to-Point links in a chain: (0-1), (1-2), (2-3)
    NetDeviceContainer d01 = p2p.Install(NodeContainer(nodes.Get(0), nodes.Get(1)));
    NetDeviceContainer d12 = p2p.Install(NodeContainer(nodes.Get(1), nodes.Get(2)));
    NetDeviceContainer d23 = p2p.Install(NodeContainer(nodes.Get(2), nodes.Get(3)));

    address.SetBase("10.1.1.0", "255.255.255.0");
    Ipv4InterfaceContainer i01 = address.Assign(d01);
    address.SetBase("10.1.2.0", "255.255.255.0");
    Ipv4InterfaceContainer i12 = address.Assign(d12);
    address.SetBase("10.1.3.0", "255.255.255.0");
    Ipv4InterfaceContainer i23 = address.Assign(d23);

    Ipv4GlobalRoutingHelper::PopulateRoutingTables();

    destAddrs[0] = i01.GetAddress(1); // Node 1 on Link 1
    destAddrs[1] = i12.GetAddress(1); // Node 2 on Link 2
    destAddrs[2] = i23.GetAddress(1); // Node 3 on Link 3
  }
  else
  {
    // Wireless (Wi-Fi): 4 nodes over YansWifiChannel
    YansWifiChannelHelper channel = YansWifiChannelHelper::Default();
    channel.SetPropagationDelay("ns3::ConstantSpeedPropagationDelayModel");
    channel.AddPropagationLoss("ns3::${wifi.propagationModel}");

    YansWifiPhyHelper phy;
    phy.SetChannel(channel.Create());
    phy.Set("TxPowerStart", DoubleValue(${wifi.txPowerDbm}.0));
    phy.Set("TxPowerEnd", DoubleValue(${wifi.txPowerDbm}.0));

    WifiHelper wifiHelper;
    wifiHelper.SetStandard(${wifiStdEnum});

    WifiMacHelper mac;
    mac.SetType("ns3::AdhocWifiMac");

    ${wifi.rtsCtsEnabled ? 'Config::SetDefault("ns3::WifiRemoteStationManager::RtsCtsThreshold", UintegerValue(0));' : '// RTS/CTS disabled'}

    NetDeviceContainer devices = wifiHelper.Install(phy, mac, nodes);

    MobilityHelper mobility;
    Ptr<ListPositionAllocator> pos = CreateObject<ListPositionAllocator>();
    double spacing = ${wifi.distanceMeters}.0;
    for (uint32_t i = 0; i < 4; ++i)
    {
      pos->Add(Vector(i * spacing, 0.0, 0.0));
    }
    mobility.SetPositionAllocator(pos);
    mobility.SetMobilityModel("ns3::ConstantPositionMobilityModel");
    mobility.Install(nodes);

    address.SetBase("10.1.1.0", "255.255.255.0");
    Ipv4InterfaceContainer ifaces = address.Assign(devices);

    destAddrs[0] = ifaces.GetAddress(1);
    destAddrs[1] = ifaces.GetAddress(2);
    destAddrs[2] = ifaces.GetAddress(3);
  }

  // Install 3 independent UDP flows (Node 0->1, Node 1->2, Node 2->3)
  double txWindow = std::max(0.5, durationSec - 0.5);
  for (size_t i = 0; i < flows.size(); ++i)
  {
    const FlowSpec& f = flows[i];
    PacketSinkHelper sinkHelper("ns3::UdpSocketFactory",
                                InetSocketAddress(Ipv4Address::GetAny(), f.port));
    ApplicationContainer sinkApp = sinkHelper.Install(nodes.Get(f.dstNode));
    sinkApp.Start(Seconds(0.0));
    sinkApp.Stop(Seconds(durationSec));

    double intervalSec = txWindow / std::max<uint32_t>(1, f.packets);
    UdpClientHelper client(destAddrs[i], f.port);
    client.SetAttribute("MaxPackets", UintegerValue(f.packets));
    client.SetAttribute("Interval", TimeValue(Seconds(intervalSec)));
    client.SetAttribute("PacketSize", UintegerValue(packetSizeBytes));

    ApplicationContainer clientApp = client.Install(nodes.Get(f.srcNode));
    clientApp.Start(Seconds(0.2));
    clientApp.Stop(Seconds(durationSec - 0.2));
  }

  FlowMonitorHelper flowmon;
  Ptr<FlowMonitor> monitor = flowmon.InstallAll();

  Simulator::Stop(Seconds(durationSec));
  Simulator::Run();

  monitor->CheckForLostPackets();
  Ptr<Ipv4FlowClassifier> classifier =
      DynamicCast<Ipv4FlowClassifier>(flowmon.GetClassifier());
  FlowMonitor::FlowStatsContainer stats = monitor->GetFlowStats();

  std::vector<FlowResultRow> rows;
  for (const auto& f : flows)
  {
    FlowResultRow row{media, f.flowId, f.srcNode, f.dstNode, f.packets, 0,
                      packetSizeBytes, 0, 0.0, durationSec, bandwidthMbps, propDelayMs};

    for (const auto& kv : stats)
    {
      Ipv4FlowClassifier::FiveTuple t = classifier->FindFlow(kv.first);
      if (t.destinationPort == f.port)
      {
        row.txPackets = kv.second.txPackets;
        row.rxPackets = kv.second.rxPackets;
        row.rxBytes = kv.second.rxBytes;
        row.avgDelayMs = kv.second.rxPackets > 0
                             ? (kv.second.delaySum.GetSeconds() * 1000.0) / kv.second.rxPackets
                             : 0.0;
        break;
      }
    }
    rows.push_back(row);
  }

  Simulator::Destroy();
  return rows;
}

int
main(int argc, char* argv[])
{
  uint32_t flow1Packets = ${f1};
  uint32_t flow2Packets = ${f2};
  uint32_t flow3Packets = ${f3};
  uint32_t packetSize = ${pktSize};
  double durationSec = ${duration};

  CommandLine cmd(__FILE__);
  cmd.AddValue("flow1Packets", "Node 0 -> Node 1 packet count", flow1Packets);
  cmd.AddValue("flow2Packets", "Node 1 -> Node 2 packet count", flow2Packets);
  cmd.AddValue("flow3Packets", "Node 2 -> Node 3 packet count", flow3Packets);
  cmd.AddValue("packetSize", "Packet payload size in bytes", packetSize);
  cmd.AddValue("duration", "Simulation duration in seconds", durationSec);
  cmd.Parse(argc, argv);

  std::vector<FlowSpec> flows = {
      {"flow1", 0, 1, flow1Packets, 5001},
      {"flow2", 1, 2, flow2Packets, 5002},
      {"flow3", 2, 3, flow3Packets, 5003},
  };

  std::ofstream out("ns3_4node_results.csv");
  out << "media,flow_id,source_node,dest_node,transmitted_packets,received_packets,"
      << "packet_size_bytes,received_bytes,average_delay_ms,measurement_duration_sec,"
      << "bandwidth_mbps,propagation_delay_ms,wifi_standard,wifi_channel,"
      << "wifi_propagation_model,wifi_distance_m,wifi_tx_power_dbm,wifi_rts_cts\\n";

  auto writeRows = [&](const std::vector<FlowResultRow>& rows, bool isWifi) {
    for (const auto& r : rows)
    {
      out << r.media << "," << r.flowId << "," << r.srcNode << "," << r.dstNode << ","
          << r.txPackets << "," << r.rxPackets << "," << r.packetSizeBytes << ","
          << r.rxBytes << "," << std::fixed << std::setprecision(4) << r.avgDelayMs << ","
          << r.durationSec << "," << r.bandwidthMbps << "," << r.propDelayMs << ",";
      if (isWifi)
      {
        out << "${wifi.standard},${wifi.channelConfig},${wifi.propagationModel},"
            << "${wifi.distanceMeters},${wifi.txPowerDbm},"
            << "${wifi.rtsCtsEnabled ? 'true' : 'false'}";
      }
      else
      {
        out << ",,,,,";
      }
      out << "\\n";
    }
  };

  writeRows(RunModelSimulation("csma", ${configs.csma.bandwidthMbps}, ${configs.csma.propagationDelayMs}, packetSize, durationSec, flows), false);
  writeRows(RunModelSimulation("p2p", ${configs.p2p.bandwidthMbps}, ${configs.p2p.propagationDelayMs}, packetSize, durationSec, flows), false);
  writeRows(RunModelSimulation("wifi", ${configs.wifi.bandwidthMbps}, ${configs.wifi.propagationDelayMs}, packetSize, durationSec, flows), true);

  out.close();
  NS_LOG_INFO("Exported 4-node 3-flow NS-3 results to ns3_4node_results.csv");
  return 0;
}
`;
}
