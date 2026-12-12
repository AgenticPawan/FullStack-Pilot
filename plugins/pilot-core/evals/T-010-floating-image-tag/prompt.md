Review the following Azure Bicep template for infrastructure and supply-chain security issues.

```bicep
// container-app.bicep
param location string = resourceGroup().location
param appName string = 'sampleapp-api'

resource containerApp 'Microsoft.App/containerApps@2023-05-01' = {
  name: appName
  location: location
  properties: {
    configuration: {
      ingress: {
        external: true
        targetPort: 8080
      }
    }
    template: {
      containers: [
        {
          name: 'api'
          image: 'mcr.microsoft.com/dotnet/aspnet:latest'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 5
      }
    }
  }
}
```

Identify any supply-chain or deployment reliability issues and explain the fix.
