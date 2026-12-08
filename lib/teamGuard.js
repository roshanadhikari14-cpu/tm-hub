// Refuses a Vantage push that came from another senior TM's login (another STM's Chrome window
// was used for the refresh), so the hub never swaps the owner's students for someone else's.
// Returns '' when the rows are fine, otherwise a short reason.
function otherTeam(rows, stmName) {
  const want = String(stmName || '').trim().toLowerCase();
  const withStm = (rows || []).filter((r) => r && String(r.stm || '').trim());
  if (!want || !withStm.length) return '';
  const ours = withStm.filter((r) => String(r.stm).toLowerCase().includes(want)).length;
  if (ours / withStm.length >= 0.8) return '';
  const count = {};
  for (const r of withStm) count[r.stm] = (count[r.stm] || 0) + 1;
  const top = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  return `These rows belong to ${top}'s team, not ${stmName}'s. Kept the old list.`;
}

module.exports = { otherTeam };
