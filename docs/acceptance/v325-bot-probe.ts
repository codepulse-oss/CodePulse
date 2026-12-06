// CodePulse v3.2.5 Live Bot PR Review & Auto-Fix Verification
export async function runProbeQuery(db: { query: (sql: string, params?: unknown[]) => Promise<unknown> }, userId: string) {
  return db.query('SELECT id, role FROM audit_users WHERE id = $1', [userId]);
}
