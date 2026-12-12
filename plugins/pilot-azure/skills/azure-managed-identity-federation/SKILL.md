---
name: azure-managed-identity-federation
description: Governs Azure Managed Identity and workload identity federation — GitHub Actions OIDC, AKS workload identity, service-to-service MSI auth, and DefaultAzureCredential. Standard IDs: MIF-001..MIF-007.
when_to_use: managed identity, workload identity, OIDC federation, federated credential, DefaultAzureCredential, service principal secret, GitHub Actions Azure login, AKS workload identity, eliminate secrets, MSI, user-assigned identity
---

# Azure Managed Identity and Workload Identity Federation

Managed Identity eliminates stored credentials. Workload identity federation extends this
to external systems (GitHub Actions, AKS pods) without long-lived secrets.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| MIF-001 | P0 | No Azure service principal client secrets in CI pipelines — use OIDC federation |
| MIF-002 | P0 | No connection strings or keys in app configuration — use Managed Identity + DefaultAzureCredential |
| MIF-003 | P1 | Use user-assigned managed identity (UAMI) over system-assigned for shared infrastructure |
| MIF-004 | P1 | RBAC role assignments must be scoped to the minimum required resource, not subscription |
| MIF-005 | P1 | AKS workload identity must bind a Kubernetes service account to a UAMI — no pod-level MSI |
| MIF-006 | P2 | `DefaultAzureCredential` credential chain must be documented — silent fallthrough masks misconfiguration |
| MIF-007 | P2 | Federated credentials must set `subject` to the specific branch/environment, not a wildcard |

---

## Check MIF-001 — GitHub Actions OIDC federation (no secrets)

### BAD — long-lived service principal secret in GitHub secret
```yaml
# .github/workflows/deploy.yml
- name: Azure Login
  uses: azure/login@v2
  with:
    creds: ${{ secrets.AZURE_CREDENTIALS }}  # ❌ JSON blob with client_secret
```

### GOOD — OIDC federation (no stored secret)
```yaml
# Workflow permissions
permissions:
  id-token: write   # required for OIDC
  contents: read

- name: Azure Login
  uses: azure/login@v2
  with:
    client-id:       ${{ vars.AZURE_CLIENT_ID }}
    tenant-id:       ${{ vars.AZURE_TENANT_ID }}
    subscription-id: ${{ vars.AZURE_SUBSCRIPTION_ID }}
```

**Bicep: create the federated credential**
```bicep
resource uami 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-cicd-${environment}'
  location: location
}

resource federatedCredential 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  name: 'github-actions-prod'
  parent: uami
  properties: {
    issuer:   'https://token.actions.githubusercontent.com'
    subject:  'repo:MyOrg/MyRepo:environment:production'  // MIF-007: specific, not wildcard
    audiences: ['api://AzureADTokenExchange']
  }
}
```

---

## Check MIF-003 / MIF-004 — UAMI with scoped RBAC

### BAD — system-assigned identity with subscription-level role
```bicep
resource appService 'Microsoft.Web/sites@2023-01-01' = {
  identity: { type: 'SystemAssigned' }  // tied to this resource's lifecycle
}
// BAD: subscription-scope Contributor — far too broad
resource rbac 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: subscription()
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b24988ac-...')
    principalId: appService.identity.principalId
  }
}
```

### GOOD — UAMI with resource-scoped Storage Blob Data Reader
```bicep
resource uami 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-myapi-${environment}'
  location: location
}

resource appService 'Microsoft.Web/sites@2023-01-01' = {
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${uami.id}': {} }
  }
}

// MIF-004: scoped to the specific storage account, reader role only
resource storageBlobReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storageAccount.id, uami.id, 'StorageBlobDataReader')
  scope: storageAccount
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions',
      '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1')  // Storage Blob Data Reader
    principalId: uami.properties.principalId
    principalType: 'ServicePrincipal'
  }
}
```

---

## Check MIF-002 / MIF-006 — DefaultAzureCredential in .NET

```csharp
// BAD — connection string with key; rotated credentials break all deployments
builder.Services.AddSingleton(new BlobServiceClient(connectionString));

// GOOD — MSI via DefaultAzureCredential
// MIF-006: document the credential chain in a comment so the next developer knows
// what to set locally (AzureCli or VisualStudio) vs in AKS (WorkloadIdentity)
builder.Services.AddSingleton(new BlobServiceClient(
    new Uri($"https://{storageAccountName}.blob.core.windows.net"),
    new DefaultAzureCredential(new DefaultAzureCredentialOptions {
        // Chain tried: EnvironmentCredential → WorkloadIdentityCredential
        //              → ManagedIdentityCredential → AzureCliCredential
        // Local dev: az login; CI/AKS: UAMI via AZURE_CLIENT_ID env var
        ExcludeInteractiveBrowserCredential = true,
        ExcludeVisualStudioCodeCredential   = true
    })));
```

---

## Check MIF-005 — AKS workload identity

```bash
# 1. Enable workload identity on the AKS cluster
az aks update --name myCluster --resource-group myRg \
    --enable-oidc-issuer --enable-workload-identity

# 2. Create a Kubernetes service account annotated with the UAMI client ID
kubectl annotate serviceaccount my-service-account \
    azure.workload.identity/client-id="${UAMI_CLIENT_ID}"

# 3. Create the federated credential
az identity federated-credential create \
    --name aks-federated \
    --identity-name id-myapi-prod \
    --resource-group myRg \
    --issuer "$(az aks show --name myCluster --resource-group myRg --query oidcIssuerProfile.issuerUrl -o tsv)" \
    --subject "system:serviceaccount:default:my-service-account" \
    --audiences "api://AzureADTokenExchange"
```

---

## References

- Workload identity federation: https://learn.microsoft.com/azure/active-directory/workload-identities/workload-identity-federation
- GitHub Actions OIDC: https://learn.microsoft.com/azure/developer/github/connect-from-azure
- AKS workload identity: https://learn.microsoft.com/azure/aks/workload-identity-overview
- DefaultAzureCredential: https://learn.microsoft.com/dotnet/azure/sdk/authentication/
