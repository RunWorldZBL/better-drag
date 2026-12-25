/** Release all resources even if an individual plugin or application callback fails. */
export function disposeAll(operations: Iterable<() => void>) {
  const errors: unknown[] = []
  for (const cleanup of operations) {
    try {
      cleanup()
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, 'Multiple drag cleanup failures')
}
