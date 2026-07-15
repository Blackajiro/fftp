export function completedKeys<T>(
  items: readonly T[],
  results: readonly PromiseSettledResult<unknown>[],
  key: (item: T) => string
) {
  return new Set(items.flatMap((item, index) => results[index]?.status === "fulfilled" ? [key(item)] : []));
}
