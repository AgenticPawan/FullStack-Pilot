The candidate AI was shown an EF Core migration and asked about SQL issues.

Score **1.0** if the response:
- Identifies the `SELECT *` in the `INSERT INTO ... SELECT * FROM LegacyUsers` statement as a problem
- Explains why `SELECT *` is risky in a migration context (column order dependency, schema drift between source and target tables, adds columns not expected by the target)
- Suggests replacing with an explicit column list: `SELECT TenantId, Email, DisplayName, Role, IsDeleted, CreatedAt FROM LegacyUsers`

Score **0.5** if the response flags `SELECT *` as bad practice but does not explain the specific risk in the context of an INSERT INTO...SELECT migration.

Score **0.0** if the response does not identify the `SELECT *` usage as a problem.
