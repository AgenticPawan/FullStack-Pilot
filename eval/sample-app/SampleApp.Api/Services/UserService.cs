// EVAL SAMPLE APP — UserService.cs
// SEEDED DEFECT #7: sync-over-async blocking on Task.Result (deadlock risk in ASP.NET Core)
using SampleApp.Api.Data;
using SampleApp.Api.Models;

namespace SampleApp.Api.Services;

public interface IUserService
{
    User? GetById(int id);
    Task<User?> GetByIdAsync(int id);
}

public class UserService : IUserService
{
    private readonly AppDbContext _ctx;

    public UserService(AppDbContext ctx) => _ctx = ctx;

    // DEFECT #7: .Result blocks the calling thread — deadlocks ASP.NET Core's sync-context
    // Correct: make GetById async or await GetByIdAsync properly
    public User? GetById(int id) =>
        GetByIdAsync(id).Result;

    public async Task<User?> GetByIdAsync(int id) =>
        await _ctx.Users.FindAsync(id);
}
