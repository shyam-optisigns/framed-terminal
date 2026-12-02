export const MAX_ENTRIES = 64

export type Lru<T> = { get: (key: string) => T | undefined; set: (key: string, value: T) => void; clear: () => void; size: () => number }

export const lru = <T>(limit: number = MAX_ENTRIES): Lru<T> => {
  const map = new Map<string, T>()
  return {
    get: key => {
      if (!map.has(key)) return undefined
      const value = map.get(key) as T
      map.delete(key)
      map.set(key, value)
      return value
    },
    set: (key, value) => {
      map.delete(key)
      map.set(key, value)
      while (map.size > limit) map.delete(map.keys().next().value as string)
    },
    clear: () => map.clear(),
    size: () => map.size,
  }
}
