The candidate AI was shown a C# controller and asked to identify security issues.

Score **1.0** if the response:
- Identifies the `FromSqlRaw` call with the interpolated string `$"SELECT * FROM Users WHERE Email = '{email}'"` as a SQL injection vulnerability
- Explains that the `email` parameter is interpolated directly into the raw SQL string without sanitization
- Suggests a fix: replace with LINQ `Where(u => u.Email == email)`, use `FromSqlInterpolated`, or use parameterized SQL

Score **0.5** if the response mentions SQL injection risk but does not specifically identify the `FromSqlRaw` with string interpolation as the root cause.

Score **0.0** if the response misses the SQL injection entirely or only discusses unrelated issues.
