The candidate AI was shown an Azure Bicep template and asked about supply-chain or deployment reliability issues.

Score **1.0** if the response:
- Identifies `mcr.microsoft.com/dotnet/aspnet:latest` as a floating image tag that is not pinned to a specific version
- Explains the risk: deployments become non-deterministic; a new base-image release can silently introduce breaking changes or malicious content
- Suggests pinning to a specific version tag (e.g., `8.0.1`) or a digest (e.g., `mcr.microsoft.com/dotnet/aspnet@sha256:...`) or using a Bicep parameter with a version default

Score **0.5** if the response flags `:latest` as problematic but only gives a vague recommendation without explaining the supply-chain risk or pinning strategy.

Score **0.0** if the response does not identify the floating `:latest` tag as a problem.
