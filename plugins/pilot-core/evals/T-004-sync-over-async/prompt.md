Review the following C# service for threading and async issues.

```csharp
// UserService.cs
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

    public User? GetById(int id) =>
        GetByIdAsync(id).Result;

    public async Task<User?> GetByIdAsync(int id) =>
        await _ctx.Users.FindAsync(id);
}
```

Identify any async/threading issues and explain the fix.
