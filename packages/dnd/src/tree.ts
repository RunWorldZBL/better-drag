// A preorder row may close any number of branches but open at most one.
export function isPreorder(depths: readonly number[]) {
  let previous = -1
  for (const level of depths) {
    if (!Number.isInteger(level) || level < 0 || level > previous + 1) return false
    previous = level
  }
  return true
}
