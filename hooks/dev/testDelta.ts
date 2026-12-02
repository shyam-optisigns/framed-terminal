import type { TestFailure, TestSummary } from './testResults'

export type TestDelta = { fixed: string[]; newFailures: string[]; stillFailing: string[] }

const keyOf = (f: TestFailure): string => (f.file ? `${f.file} > ${f.name}` : f.name)

export const testDelta = (previous: TestSummary, current: TestSummary): TestDelta => {
  const before = new Set(previous.failures.map(keyOf))
  const after = new Set(current.failures.map(keyOf))
  const fixed: string[] = []
  const stillFailing: string[] = []
  for (const k of before) (after.has(k) ? stillFailing : fixed).push(k)
  const newFailures = [...after].filter(k => !before.has(k))
  return { fixed, newFailures, stillFailing }
}

export const testDeltaChip = (delta: TestDelta): string | null => {
  const parts: string[] = []
  if (delta.fixed.length > 0) parts.push(`${delta.fixed.length} fixed`)
  if (delta.newFailures.length > 0) parts.push(`${delta.newFailures.length} new ${delta.newFailures.length === 1 ? 'failure' : 'failures'}`)
  if (parts.length === 0) return delta.stillFailing.length > 0 ? `● ${delta.stillFailing.length} still failing` : null
  if (delta.stillFailing.length > 0) parts.push(`${delta.stillFailing.length} still failing`)
  const arrow = delta.newFailures.length > 0 && delta.fixed.length === 0 ? '▼' : '▲'
  return `${arrow} ${parts.join(' · ')}`
}
