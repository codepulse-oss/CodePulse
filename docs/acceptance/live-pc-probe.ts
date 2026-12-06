// Live PC Running-App Acceptance Probe (SQLi + Closed-Loop Auto-Fix)
export async function runLivePcAuditCheck(db: { query: (sql: string, params?: unknown[]) => Promise<unknown> }, userId: string) {
  return db.query('SELECT id, role FROM audit_users WHERE id = $1', [userId]);
}
