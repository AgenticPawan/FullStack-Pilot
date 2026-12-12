Review the following C# ASP.NET Core controller for authorization pattern issues. The project follows a permissions-only authorization policy (no role-based authorization).

```csharp
// UsersController.cs
[ApiController]
[Route("api/[controller]")]
public class UsersController : ControllerBase
{
    [HttpGet("search")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Search([FromQuery] string email) { ... }

    [HttpGet]
    [Authorize(Roles = "Admin,Manager")]
    public async Task<IActionResult> GetAll() { ... }

    [HttpDelete("{id}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete(int id) { ... }
}
```

Identify any authorization issues and suggest the correct pattern.
