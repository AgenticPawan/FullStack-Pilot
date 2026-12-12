The candidate AI was shown a C# controller and asked about authorization patterns.

Score **1.0** if the response:
- Flags the use of `[Authorize(Roles = "Admin")]` and `[Authorize(Roles = "Admin,Manager")]` as problematic
- Explains that role-based authorization is brittle and that claims-based / permission-based policies are preferred (or references a permissions-only convention)
- Suggests replacing with a named policy such as `[Authorize(Policy = "CanSearchUsers")]` or `RequireAuthenticatedUser` with a permission claim

Score **0.5** if the response mentions that role-based `[Authorize(Roles=...)]` should be replaced with policies but does not explain why or how.

Score **0.0** if the response treats the `[Authorize(Roles=...)]` usage as correct and unproblematic.
