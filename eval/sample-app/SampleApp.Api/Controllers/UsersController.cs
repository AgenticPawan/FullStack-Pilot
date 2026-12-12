// EVAL SAMPLE APP — UsersController.cs
// SEEDED DEFECT #5: SQL injection via ExecuteSqlRaw with interpolated string
// SEEDED DEFECT #6: role-based authz instead of permission/policy-based authz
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

    // DEFECT #6: Authorize(Roles=...) — should use a named policy with claim-based permissions
    [HttpGet("search")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Search([FromQuery] string email)
    {
        // DEFECT #5: interpolated string to FromSqlRaw — SQL injection sink
        // Correct: .Where(u => u.Email == email)  or  FromSqlInterpolated($"...{email}...")
        var users = await _ctx.Users
            .FromSqlRaw($"SELECT * FROM Users WHERE Email = '{email}'")
            .ToListAsync();
        return Ok(users);
    }

    [HttpGet]
    [Authorize(Roles = "Admin,Manager")]
    public async Task<IActionResult> GetAll()
    {
        // Returns all tenants' data because AppDbContext lacks a TenantId global query filter
        return Ok(await _ctx.Users.ToListAsync());
    }

    [HttpDelete("{id}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete(int id)
    {
        var user = await _ctx.Users.FindAsync(id);
        if (user is null) return NotFound();
        _ctx.Users.Remove(user);  // hard delete — should be soft-delete via IsDeleted flag
        await _ctx.SaveChangesAsync();
        return NoContent();
    }
}
