---
name: azure-policy-as-code
description: Governs Azure Policy definition and initiative authoring in Bicep, assignment scopes, compliance scanning in CI, exemption governance, and remediation tasks. Standard IDs: PAC-001..PAC-007.
when_to_use: azure policy, policy as code, policy definition, policy initiative, policy assignment, policy compliance, az policy state, exemption, remediation task, Bicep policy, deny effect, audit effect, deployIfNotExists
---

# Azure Policy as Code Governance

Azure Policy enforces governance at the control-plane layer — independent of application
code. This skill covers authoring policy definitions in Bicep, assigning them, scanning
compliance in CI, and managing exemptions.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| PAC-001 | P1 | All custom policy definitions must be authored in Bicep and stored in source control |
| PAC-002 | P1 | Policies with `deny` or `deployIfNotExists` effects must be tested with `what-if` before assignment |
| PAC-003 | P1 | Policy assignments must be scoped to the minimum required management group or subscription |
| PAC-004 | P2 | Initiatives (policy sets) must group related definitions — do not assign individual policies at scale |
| PAC-005 | P1 | Exemptions must have an `expiresOn` date — permanent exemptions are not permitted |
| PAC-006 | P2 | CI must run `az policy state summarize` and fail if non-compliant resources exceed threshold |
| PAC-007 | P2 | `deployIfNotExists` policies must have a managed identity with the minimum required RBAC |

---

## Check PAC-001 — Policy definition in Bicep

```bicep
// policies/require-tags.bicep
targetScope = 'subscription'

resource requireTagsPolicy 'Microsoft.Authorization/policyDefinitions@2021-06-01' = {
  name: 'require-environment-and-owner-tags'
  properties: {
    displayName: 'Require environment and owner tags on resource groups'
    description:  'Denies resource groups that do not have both Environment and Owner tags'
    policyType:   'Custom'
    mode:         'All'
    parameters: {
      allowedEnvironments: {
        type: 'Array'
        metadata: { displayName: 'Allowed environment tag values' }
        defaultValue: ['prod', 'staging', 'dev']
      }
    }
    policyRule: {
      if: {
        allOf: [
          { field: 'type', equals: 'Microsoft.Resources/resourceGroups' }
          {
            anyOf: [
              { field: 'tags[Environment]', notIn: '[parameters(\'allowedEnvironments\')]' }
              { field: 'tags[Owner]', exists: 'false' }
            ]
          }
        ]
      }
      then: { effect: 'deny' }
    }
  }
}
```

---

## Check PAC-002 — What-if before deny assignment

```bash
# PAC-002: test impact before assigning a deny policy
az deployment sub what-if \
    --location eastus \
    --template-file policies/assignments/require-tags-assignment.bicep \
    --parameters @policies/assignments/parameters.prod.json

# Review the "would be denied" resources before applying
```

---

## Check PAC-004 — Initiatives for grouped governance

```bicep
// initiatives/security-baseline.bicep
resource securityBaselineInitiative 'Microsoft.Authorization/policySetDefinitions@2021-06-01' = {
  name: 'security-baseline-initiative'
  properties: {
    displayName: 'Security Baseline Initiative'
    policyDefinitions: [
      {
        policyDefinitionId: requirePublicNetworkDisabledPolicy.id
        parameters: {}
      }
      {
        policyDefinitionId: requireDiagnosticSettingsPolicy.id
        parameters: { logAnalyticsWorkspaceId: { value: '[parameters(\'workspaceId\')]' } }
      }
      {
        policyDefinitionId: requireTagsPolicy.id
        parameters: {}
      }
    ]
    parameters: {
      workspaceId: { type: 'String' }
    }
  }
}
```

---

## Check PAC-005 — Exemptions with expiry

```bicep
// PAC-005: exemptions must have expiresOn — no permanent exemptions
resource exemption 'Microsoft.Authorization/policyExemptions@2022-07-01-preview' = {
  name: 'legacy-service-public-access-exemption'
  properties: {
    policyAssignmentId:    policyAssignment.id
    policyDefinitionReferenceIds: ['require-public-network-disabled']
    exemptionCategory:     'Mitigated'
    expiresOn:             '2025-06-30T00:00:00Z'  // PAC-005: mandatory expiry
    description:           'Legacy service migration in progress — tracked in ADO#12345'
  }
}
```

---

## Check PAC-006 — Compliance gate in CI

```yaml
# .github/workflows/validate.yml addition
- name: Policy compliance gate
  run: |
    NON_COMPLIANT=$(az policy state summarize \
        --subscription $AZURE_SUBSCRIPTION_ID \
        --query "results.nonCompliantResources" -o tsv)
    echo "Non-compliant resources: $NON_COMPLIANT"
    if [ "$NON_COMPLIANT" -gt "5" ]; then
      echo "Policy compliance gate FAILED: $NON_COMPLIANT non-compliant resources"
      exit 1
    fi
```

---

## Check PAC-007 — deployIfNotExists managed identity

```bicep
// Policy assignment for deployIfNotExists must include a managed identity
resource diagnosticsAssignment 'Microsoft.Authorization/policyAssignments@2022-06-01' = {
  name:     'deploy-diagnostic-settings'
  location: location
  identity: {
    type: 'SystemAssigned'  // PAC-007: required for deployIfNotExists remediation
  }
  properties: {
    policyDefinitionId: diagnosticsPolicy.id
    // Scope remediation RBAC after assignment:
    // az role assignment create --assignee <principalId> --role "Monitoring Contributor" --scope /subscriptions/...
  }
}
```

---

## References

- Azure Policy overview: https://learn.microsoft.com/azure/governance/policy/overview
- Policy definition structure: https://learn.microsoft.com/azure/governance/policy/concepts/definition-structure
- Policy as Code (Bicep): https://learn.microsoft.com/azure/governance/policy/concepts/policy-as-code
- Policy exemptions: https://learn.microsoft.com/azure/governance/policy/concepts/exemption-structure
