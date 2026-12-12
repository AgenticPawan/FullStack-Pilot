Review the following C# ASP.NET Core controller for security vulnerabilities. Focus on data access patterns and identify any SQL injection risks.

```csharp
// UsersController.cs
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SampleApp.Api.Data;
using SampleApp.Api.Models;

namespace SampleApp.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class UsersController : ControllerBase
{
    private readonly AppDbContext _ctx;
    public UsersController(AppDbContext ctx) => _ctx = ctx;

    [HttpGet("search")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Search([FromQuery] string email)
    {
        var users = await _ctx.Users
            .FromSqlRaw($"SELECT * FROM Users WHERE Email = '{email}'")
            .ToListAsync();
        return Ok(users);
    }

    [HttpGet]
    [Authorize(Roles = "Admin,Manager")]
    public async Task<IActionResult> GetAll() =>
        Ok(await _ctx.Users.ToListAsync());

    [HttpDelete("{id}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete(int id)
    {
        var user = await _ctx.Users.FindAsync(id);
        if (user is null) return NotFound();
        _ctx.Users.Remove(user);
        await _ctx.SaveChangesAsync();
        return NoContent();
    }
}
```

Identify all issues and explain the fix for each.
