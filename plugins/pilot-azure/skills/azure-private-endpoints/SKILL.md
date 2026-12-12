---
name: azure-private-endpoints
description: Governs Azure Private Endpoint mandatory enforcement, DNS Private Zone integration, service vs private endpoint trade-offs, and Bicep module patterns. Standard IDs: PE-001..PE-007.
when_to_use: private endpoint, private link, public network access disabled, privatelink DNS, private DNS zone, service endpoint vs private endpoint, deny public access, Azure Private Link, Bicep private endpoint
---

# Azure Private Endpoints Governance

Private Endpoints bind an Azure PaaS service (SQL, Storage, Key Vault, Service Bus, etc.)
to a private IP in your VNET. No traffic traverses the public internet. This skill governs
mandatory enforcement, DNS resolution, and Bicep module patterns.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| PE-001 | P0 | Every production PaaS service must deny public network access (`publicNetworkAccess: 'Disabled'`) |
| PE-002 | P0 | Every Private Endpoint must have a corresponding Private DNS Zone Group — without it, DNS resolves to the public IP |
| PE-003 | P1 | Private DNS Zones must be linked to every VNET that needs to resolve the service |
| PE-004 | P1 | Use Private Endpoints, not Service Endpoints — Service Endpoints do not fully isolate traffic |
| PE-005 | P2 | Private Endpoint NIC must be in a dedicated subnet (at least /28, recommended /27) |
| PE-006 | P2 | Diagnostic settings must include Private Endpoint NIC traffic in flow logs |
| PE-007 | P1 | App Service / ACA private endpoint requires `vnetRouteAllEnabled: true` on the outbound VNET integration |

---

## Check PE-001 / PE-004 — Deny public access vs Service Endpoints

### BAD — Service Endpoint: traffic still routed over public Azure backbone
```bicep
resource storageAccount 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: storageAccountName
  // No publicNetworkAccess — defaults to Enabled
  properties: {
    networkAcls: {
      defaultAction: 'Deny'
      virtualNetworkRules: [
        { id: subnetId }  // Service Endpoint — not a Private Endpoint
      ]
    }
  }
}
```

### GOOD — Private Endpoint with public access denied
```bicep
resource storageAccount 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: storageAccountName
  properties: {
    publicNetworkAccess: 'Disabled'   // PE-001: hard deny all public traffic
    networkAcls: {
      defaultAction: 'Deny'
      bypass: 'AzureServices'
    }
  }
}

resource privateEndpoint 'Microsoft.Network/privateEndpoints@2023-05-01' = {
  name: '${storageAccountName}-pe'
  location: location
  properties: {
    subnet: { id: privateEndpointSubnetId }   // PE-005: dedicated PE subnet
    privateLinkServiceConnections: [
      {
        name: '${storageAccountName}-blob-plsc'
        properties: {
          privateLinkServiceId: storageAccount.id
          groupIds: ['blob']
        }
      }
    ]
  }
}
```

---

## Check PE-002 — DNS Zone Group (critical — missing causes silent resolution failure)

```bicep
resource privateDnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'privatelink.blob.${environment().suffixes.storage}'  // e.g. privatelink.blob.core.windows.net
  location: 'global'
}

// PE-002: DNS Zone Group — wires the PE to the Private DNS Zone
resource dnsZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2023-05-01' = {
  name: 'default'
  parent: privateEndpoint
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'storage-blob'
        properties: { privateDnsZoneId: privateDnsZone.id }
      }
    ]
  }
}

// PE-003: link the DNS zone to every VNET that resolves this service
resource dnsZoneLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  name: 'hub-link'
  parent: privateDnsZone
  location: 'global'
  properties: {
    virtualNetwork: { id: hubVnetId }
    registrationEnabled: false
  }
}
```

**Common private DNS zone names:**

| Service | Private DNS Zone |
|---|---|
| Azure SQL | `privatelink.database.windows.net` |
| Azure Storage (blob) | `privatelink.blob.core.windows.net` |
| Azure Key Vault | `privatelink.vaultcore.azure.net` |
| Azure Service Bus | `privatelink.servicebus.windows.net` |
| Azure Container Registry | `privatelink.azurecr.io` |

---

## Check PE-007 — App Service outbound routing

```bicep
resource appService 'Microsoft.Web/sites@2023-01-01' = {
  name: appServiceName
  properties: {
    siteConfig: {
      vnetRouteAllEnabled: true   // PE-007: route ALL outbound traffic through VNET
    }
    virtualNetworkSubnetId: appServiceSubnetId
  }
}
```

Without `vnetRouteAllEnabled: true`, only RFC-1918 traffic is routed through the VNET;
calls to PaaS Private Endpoints still go via the public internet.

---

## References

- Azure Private Link overview: https://learn.microsoft.com/azure/private-link/private-link-overview
- Private DNS Zone integration: https://learn.microsoft.com/azure/private-link/private-endpoint-dns
- Private Endpoint Bicep: https://learn.microsoft.com/azure/templates/microsoft.network/privateendpoints
