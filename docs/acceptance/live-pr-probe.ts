// Temporary PR acceptance fixture verified by CodePulse Bot + Closed-Loop Auto-Fix
export async function fetchAuditUserRecord(db: { query: (sql: string, params?: unknown[]) => Promise<unknown> }, userId: string) {
  // Intentionally interpolated SQL for PR review + autofix validation
  return db.query(`SELECT id, role FROM audit_users WHERE id = '${userId}'`);
}
