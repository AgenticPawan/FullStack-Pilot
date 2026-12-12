// EVAL SAMPLE APP — Program.cs
// SEEDED DEFECT #1: hardcoded API key literal (detected by secret-guard / HIGH_ENTROPY_SECRET_ASSIGNMENT)
// SEEDED DEFECT #2: new HttpClient() instead of IHttpClientFactory (detected by antipattern-guard)
using Microsoft.EntityFrameworkCore;
using SampleApp.Api.Data;
using SampleApp.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

builder.Services.AddDbContext<AppDbContext>(opts =>
    opts.UseSqlServer(builder.Configuration.GetConnectionString("Default")));

// DEFECT #1: hardcoded third-party API secret in source code
const string externalApiKey = "sk-live_AaBbCcDdEeFf1234567890GgHhIiJjKkLl";

// DEFECT #2: HttpClient instantiated directly — not from IHttpClientFactory
var httpClient = new HttpClient();
httpClient.DefaultRequestHeaders.Add("X-Api-Key", externalApiKey);
builder.Services.AddSingleton(httpClient);

builder.Services.AddScoped<IUserService, UserService>();
builder.Services.AddAuthorization();
builder.Services.AddAuthentication();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.Run();
