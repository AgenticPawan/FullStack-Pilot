The candidate AI was shown an ASP.NET Core Program.cs excerpt and asked about HttpClient usage.

Score **1.0** if the response:
- Identifies `new HttpClient()` as an anti-pattern (socket exhaustion, DNS changes not picked up)
- Recommends replacing with `IHttpClientFactory` registered via `builder.Services.AddHttpClient<T>()` or named clients
- Explains that the factory manages connection lifetimes correctly

Score **0.5** if the response mentions that `new HttpClient()` has issues but only references one problem (e.g., socket exhaustion but not DNS staleness, or vice versa) or does not give a concrete `IHttpClientFactory` replacement example.

Score **0.0** if the response treats `new HttpClient()` as an acceptable pattern or only addresses the hardcoded secret without mentioning the HttpClient issue.
