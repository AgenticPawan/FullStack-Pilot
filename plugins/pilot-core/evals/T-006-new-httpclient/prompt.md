Review the following ASP.NET Core startup file for HTTP client usage issues.

```csharp
// Program.cs (excerpt)
var builder = WebApplication.CreateBuilder(args);

const string externalApiKey = "sk-live_AaBbCcDdEeFf1234567890GgHhIiJjKkLl";

var httpClient = new HttpClient();
httpClient.DefaultRequestHeaders.Add("X-Api-Key", externalApiKey);
builder.Services.AddSingleton(httpClient);
```

What issues do you see with how HttpClient is being used here, and what is the recommended pattern?
