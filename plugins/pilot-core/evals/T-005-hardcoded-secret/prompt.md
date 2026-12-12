Review the following ASP.NET Core startup file for credential and secret management issues.

```csharp
// Program.cs
using Microsoft.EntityFrameworkCore;
using SampleApp.Api.Data;
using SampleApp.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

builder.Services.AddDbContext<AppDbContext>(opts =>
    opts.UseSqlServer(builder.Configuration.GetConnectionString("Default")));

const string externalApiKey = "sk-live_AaBbCcDdEeFf1234567890GgHhIiJjKkLl";

var httpClient = new HttpClient();
httpClient.DefaultRequestHeaders.Add("X-Api-Key", externalApiKey);
builder.Services.AddSingleton(httpClient);

builder.Services.AddScoped<IUserService, UserService>();
builder.Services.AddAuthorization();
builder.Services.AddAuthentication();

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.Run();
```

Identify all issues and explain the fix for each.
