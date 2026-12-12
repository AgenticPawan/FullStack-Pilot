---
name: azure-network-topology
description: Governs hub-spoke VNET topology, NSG inbound/outbound rule conventions, UDR to Azure Firewall, peering governance, and Bicep module structure for the network layer. Standard IDs: NET-001..NET-008.
when_to_use: hub-spoke, VNET peering, NSG, network security group, UDR, user defined route, Azure Firewall, subnet, route table, hub VNET, spoke VNET, network topology, VNET integration, peering governance
---

# Azure Network Topology Governance

Hub-spoke is the enterprise standard for Azure network segmentation. All spoke VNETs
connect to a shared hub containing Azure Firewall, DNS, Bastion, and VPN/ExpressRoute.
Traffic between spokes and to the internet flows through the hub.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| NET-001 | P1 | All spoke VNETs must peer with the hub — no spoke-to-spoke direct peering |
| NET-002 | P0 | Every subnet must have an NSG — subnets without an NSG are unprotected |
| NET-003 | P1 | NSG rules must follow least-privilege: deny-all as the last inbound rule |
| NET-004 | P1 | A UDR must route `0.0.0.0/0` to the Azure Firewall private IP in every spoke subnet |
| NET-005 | P2 | Azure Firewall must have diagnostic settings enabled — policy logs to Log Analytics |
| NET-006 | P2 | Peering must enable `allowForwardedTraffic` and disable `allowGatewayTransit` on spoke |
| NET-007 | P1 | App Service / ACA subnets must be dedicated — do not share with Private Endpoints |
| NET-008 | P2 | VNET address spaces must not overlap — document the IP plan in `docs/IP-PLAN.md` |

---

## Hub-spoke architecture pattern

```
Hub VNET (10.0.0.0/16)
├── AzureFirewallSubnet     (10.0.1.0/26)  — required name, /26 minimum
├── AzureBastionSubnet      (10.0.2.0/27)  — required name, /27 minimum
├── GatewaySubnet           (10.0.3.0/27)  — VPN/ExpressRoute
└── PrivateEndpointSubnet   (10.0.4.0/24)  — shared hub Private Endpoints

Spoke A VNET (10.1.0.0/16) — peered to Hub
├── AppSubnet               (10.1.1.0/24)  — App Service / ACA
├── ApiSubnet               (10.1.2.0/24)  — Internal API
└── DataSubnet              (10.1.3.0/24)  — Private Endpoints for SQL/Storage
```

---

## Check NET-002 / NET-003 — NSG with deny-all baseline

```bicep
// NET-002: attach an NSG to every subnet
resource nsgAppSubnet 'Microsoft.Network/networkSecurityGroups@2023-05-01' = {
  name: 'nsg-app-${environment}'
  location: location
  properties: {
    securityRules: [
      {
        name: 'Allow-HTTPS-Inbound'
        properties: {
          priority:             100
          direction:            'Inbound'
          access:               'Allow'
          protocol:             'Tcp'
          sourceAddressPrefix:  'AzureFrontDoor.Backend'  // only Front Door origin IPs
          destinationPortRange: '443'
        }
      }
      {
        name: 'Allow-HealthProbe'
        properties: {
          priority:             200
          direction:            'Inbound'
          access:               'Allow'
          protocol:             'Tcp'
          sourceAddressPrefix:  'AzureLoadBalancer'
          destinationPortRange: '443'
        }
      }
      {
        name: 'Deny-All-Inbound'
        properties: {
          priority:             4096   // NET-003: deny-all as last rule
          direction:            'Inbound'
          access:               'Deny'
          protocol:             '*'
          sourceAddressPrefix:  '*'
          destinationPortRange: '*'
        }
      }
    ]
  }
}
```

---

## Check NET-004 — UDR to Azure Firewall (force-tunnel internet traffic)

```bicep
resource udrSpoke 'Microsoft.Network/routeTables@2023-05-01' = {
  name: 'udr-spoke-${environment}'
  location: location
  properties: {
    disableBgpRoutePropagation: true   // prevent on-prem routes overriding UDR
    routes: [
      {
        name: 'RouteToFirewall'
        properties: {
          addressPrefix:    '0.0.0.0/0'
          nextHopType:      'VirtualAppliance'
          nextHopIpAddress: firewallPrivateIp   // NET-004: all internet traffic → Firewall
        }
      }
    ]
  }
}

// Associate UDR with every spoke subnet
resource appSubnetAssoc 'Microsoft.Network/virtualNetworks/subnets@2023-05-01' = {
  name: '${spokeVnet.name}/AppSubnet'
  properties: {
    addressPrefix:       '10.1.1.0/24'
    routeTable:          { id: udrSpoke.id }
    networkSecurityGroup: { id: nsgAppSubnet.id }
  }
}
```

---

## Check NET-001 / NET-006 — Hub-spoke peering

```bicep
// Spoke → Hub peering (from spoke subscription)
resource spokePeering 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2023-05-01' = {
  name: '${spokeVnet.name}/spoke-to-hub'
  properties: {
    remoteVirtualNetwork:    { id: hubVnetId }
    allowForwardedTraffic:   true    // NET-006: allow hub-forwarded traffic
    allowGatewayTransit:     false   // NET-006: spoke does not share its gateway
    useRemoteGateways:       true    // use hub VPN/ExpressRoute gateway
    allowVirtualNetworkAccess: true
  }
}

// Hub → Spoke peering (from hub subscription)
resource hubPeering 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2023-05-01' = {
  name: '${hubVnet.name}/hub-to-spoke-a'
  properties: {
    remoteVirtualNetwork:    { id: spokeVnetId }
    allowForwardedTraffic:   true
    allowGatewayTransit:     true    // hub shares its VPN gateway with spokes
    useRemoteGateways:       false
    allowVirtualNetworkAccess: true
  }
}
```

---

## References

- Hub-spoke topology: https://learn.microsoft.com/azure/architecture/reference-architectures/hybrid-networking/hub-spoke
- NSG overview: https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview
- Azure Firewall policy: https://learn.microsoft.com/azure/firewall/policy-rule-sets-configure
- UDR: https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview
