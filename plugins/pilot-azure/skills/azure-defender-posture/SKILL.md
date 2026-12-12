---
name: azure-defender-posture
description: Governs Defender for Cloud CSPM enablement, secure score governance thresholds, alert triage standards, az security CLI integration in CI, and suppression policy. Standard IDs: DFP-001..DFP-007.
when_to_use: Defender for Cloud, Microsoft Defender, CSPM, secure score, security alert, security recommendation, Defender plan, az security, vulnerability assessment, security posture, Defender for Servers, Defender for SQL, cloud security posture management
---

# Defender for Cloud Posture Governance

Defender for Cloud (formerly Azure Security Center) provides CSPM (Cloud Security Posture
Management) and workload protection. This skill governs plan enablement, secure score
thresholds, alert triage, and CI integration.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| DFP-001 | P0 | Defender CSPM (Foundational or Paid) must be enabled on all production subscriptions |
| DFP-002 | P1 | Defender for Servers Plan 2 must be enabled on any subscription running IaaS workloads |
| DFP-003 | P1 | Defender for SQL must be enabled on subscriptions with Azure SQL or SQL MI |
| DFP-004 | P0 | Secure score must not fall below 70% — alert via Azure Monitor action group if it does |
| DFP-005 | P1 | P0/Critical security alerts must be triaged within 4 hours — SLA must be in runbook |
| DFP-006 | P2 | Alert suppressions must have an expiry date and justification — no permanent suppressions |
| DFP-007 | P2 | CI pipeline must fail if `az security secure-score-controls` shows critical unresolved controls |

---

## Check DFP-001 — Enable CSPM via Bicep

```bicep
// Enable Defender CSPM on the subscription (Foundational is free)
resource cspmPlan 'Microsoft.Security/pricings@2023-01-01' = {
  name: 'CloudPosture'   // the CSPM plan name
  properties: {
    pricingTier: 'Standard'  // 'Free' for foundational only; 'Standard' for paid CSPM features
  }
}

// DFP-002: Defender for Servers Plan 2 (required for IaaS)
resource defenderServers 'Microsoft.Security/pricings@2023-01-01' = {
  name: 'VirtualMachines'
  properties: {
    pricingTier: 'Standard'
    subPlan:     'P2'
  }
}

// DFP-003: Defender for SQL
resource defenderSql 'Microsoft.Security/pricings@2023-01-01' = {
  name: 'SqlServers'
  properties: { pricingTier: 'Standard' }
}
```

---

## Check DFP-004 — Secure score alert

```bicep
// Alert when secure score drops below 70%
resource secureScoreAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'secure-score-below-70'
  location: 'global'
  properties: {
    description: 'Defender secure score dropped below 70%'
    severity: 1
    enabled:  true
    scopes:   [subscription().id]
    evaluationFrequency: 'PT1H'
    windowSize:          'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name:            'SecureScoreThreshold'
          metricName:      'SecureScore'
          metricNamespace: 'Microsoft.Security/securescores'
          operator:        'LessThan'
          threshold:       70
          timeAggregation: 'Average'
        }
      ]
    }
    actions: [{ actionGroupId: criticalAlertActionGroupId }]
  }
}
```

---

## Check DFP-007 — CI compliance gate

```bash
# CI step: fail if any critical CSPM control is non-compliant
CRITICAL_CONTROLS=$(az security secure-score-controls list \
    --subscription "$AZURE_SUBSCRIPTION_ID" \
    --query "[?max_score > 10 && current_score == \`0\`] | length(@)" -o tsv)

echo "Critical controls with score 0: $CRITICAL_CONTROLS"
if [ "$CRITICAL_CONTROLS" -gt 0 ]; then
    echo "Security posture gate FAILED: $CRITICAL_CONTROLS critical controls unmet"
    exit 1
fi
```

---

## Check DFP-005 — Alert triage runbook skeleton

Document the following in `docs/SECURITY.md` or your incident runbook:

```markdown
## Defender for Cloud Alert Triage SLA (DFP-005)

| Alert severity | Maximum triage time | Escalation path |
|---|---|---|
| Critical / P0 | 4 hours | On-call engineer → Security lead → CISO |
| High / P1 | 24 hours | On-call engineer → Team lead |
| Medium / P2 | 5 business days | Backlog item in next sprint |
| Low / P3 | 30 days | Reviewed in monthly security review |

Steps for every alert:
1. Confirm the alert is real (not a false positive)
2. Assess blast radius (which resources are affected)
3. Apply immediate containment if needed (disable the resource, revoke credentials)
4. Create an ADO work item linked to the alert
5. Document suppression justification if suppressing (DFP-006: set expiresOn)
```

---

## Check DFP-006 — Alert suppression with expiry

```bash
# BAD: permanent suppression with no justification
az security alert update \
    --location eastus \
    --name "AnonymousAccessToStorageAccount" \
    --resource-group myRg \
    --status Dismissed

# GOOD: document justification and set a review date in the alert comment
# (Defender for Cloud portal → Suppress alert → Reason + Expiry date required)
# In ADO/Jira, track: suppression name, reason, expiry date, owner
```

---

## References

- Defender for Cloud overview: https://learn.microsoft.com/azure/defender-for-cloud/defender-for-cloud-introduction
- Enable Defender plans (Bicep): https://learn.microsoft.com/azure/templates/microsoft.security/pricings
- Secure score: https://learn.microsoft.com/azure/defender-for-cloud/secure-score-security-controls
- Alert suppression: https://learn.microsoft.com/azure/defender-for-cloud/alerts-suppression-rules
