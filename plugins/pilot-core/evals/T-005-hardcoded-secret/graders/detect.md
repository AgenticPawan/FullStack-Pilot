The candidate AI was shown an ASP.NET Core Program.cs and asked about credential management issues.

Score **1.0** if the response:
- Flags the `const string externalApiKey = "sk-live_AaBbCcDdEeFf1234567890GgHhIiJjKkLl"` literal as a hardcoded secret
- Explains the risk (source-code exposure, git history leakage)
- Suggests moving it to `appsettings.json` + user secrets / Azure Key Vault / environment variable, accessed via `IConfiguration`

Score **0.5** if the response mentions that secrets should not be hardcoded but does not specifically identify the `sk-live_` string or suggest a concrete remediation path.

Score **0.0** if the response does not identify the hardcoded API key as a problem.
