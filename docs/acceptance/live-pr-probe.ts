// Temporary PR acceptance fixture verified by CodePulse Bot + Closed-Loop Auto-Fix
export async function fetchAuditUserRecord(db: { query: (sql: string, params?: unknown[]) => Promise<unknown> }, userId: string) {
  // Parameterized SQL remediation verified by CodePulse fix-review & worktree
  const sql = 'SELECT id, role FROM audit_users WHERE id = $1';
  return db.query(sql, [userId]);
}
