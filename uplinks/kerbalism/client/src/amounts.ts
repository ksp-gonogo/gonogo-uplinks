/** A resource amount or rate as text: whole numbers drop decimals, smaller values keep enough precision to read, and a nonzero value is never written as zero. */
export function fmtAmt(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n);
  // Collapse to a bare integer only when it does not ERASE a nonzero value:
  // rounding e.g. -0.01 to "0" would hide a real (small) drain, which is
  // exactly the rate an operator opens the ledger to read.
  if (Math.abs(n - rounded) < 0.05 && !(rounded === 0 && n !== 0)) {
    return String(rounded);
  }
  return Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2);
}
