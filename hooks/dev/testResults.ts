import { toLines } from './ansi'

export type TestFailure = { name: string; file?: string; line?: number; message?: string }

export type TestSummary = {
  runner: string
  passed: number
  failed: number
  skipped: number
  durationMs?: number
  failures: TestFailure[]
}

const toMs = (value: string, unit: string): number => {
  const n = parseFloat(value)
  if (unit === 'ms') return Math.round(n)
  if (unit === 'm') return Math.round(n * 60000)
  return Math.round(n * 1000)
}

const countOf = (line: string, word: string): number => {
  const m = line.match(new RegExp(`(\\d+)\\s+${word}\\b`))
  return m ? parseInt(m[1]!, 10) : 0
}

const LOC = /([A-Za-z0-9_@.\/\\-]+\.[A-Za-z]{1,5}):(\d+)(?::\d+)?/

const findLoc = (lines: string[], from: number, to: number): { file: string; line: number } | undefined => {
  for (let i = from; i < Math.min(to, lines.length); i++) {
    const m = lines[i]!.match(LOC)
    if (m && !/node_modules/.test(m[1]!)) return { file: m[1]!, line: parseInt(m[2]!, 10) }
  }
  return undefined
}

const firstMessage = (lines: string[], from: number, to: number): string | undefined => {
  for (let i = from; i < Math.min(to, lines.length); i++) {
    const t = lines[i]!.trim()
    if (/^(?:[A-Za-z]*Error|AssertionError|expect\(|Error:|error:|assert)/.test(t)) return t
  }
  return undefined
}

const withLoc = (f: TestFailure, loc?: { file: string; line: number }): TestFailure =>
  loc ? { ...f, file: f.file ?? loc.file, line: loc.line } : f

const dedupe = (failures: TestFailure[]): TestFailure[] => {
  const seen = new Set<string>()
  return failures.filter(f => {
    const key = `${f.file ?? ''}|${f.name}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const parsePlaywright = (lines: string[]): TestSummary | null => {
  const passLine = lines.findIndex(l => /^\s*\d+ passed \(\d/.test(l))
  if (passLine < 0 || !lines.some(l => /›/.test(l))) return null
  let passed = 0, failed = 0, skipped = 0
  let durationMs: number | undefined
  for (const l of lines) {
    if (/^\s*\d+ passed \(/.test(l)) {
      passed = countOf(l, 'passed')
      const d = l.match(/\(([\d.]+)(ms|s|m)\)/)
      if (d) durationMs = toMs(d[1]!, d[2]!)
    } else if (/^\s*\d+ failed\s*$/.test(l)) failed = countOf(l, 'failed')
    else if (/^\s*\d+ skipped\s*$/.test(l)) skipped = countOf(l, 'skipped')
    else if (/^\s*\d+ flaky\s*$/.test(l)) passed += countOf(l, 'flaky')
  }
  const failures: TestFailure[] = []
  lines.forEach((l, i) => {
    const m = l.match(/^\s*\d+\)\s+(?:\[[^\]]+\]\s+›\s+)?(\S+?\.[A-Za-z]+):(\d+):\d+\s+›\s+(.+?)\s*(?:─+)?\s*$/)
    if (m) failures.push({ name: m[3]!.trim(), file: m[1]!, line: parseInt(m[2]!, 10), message: firstMessage(lines, i + 1, i + 12) })
  })
  return { runner: 'playwright', passed, failed, skipped, durationMs, failures: dedupe(failures) }
}

const parseVitest = (lines: string[]): TestSummary | null => {
  const testsIdx = lines.findIndex(l => /^\s*Tests\s+\d+/.test(l))
  if (testsIdx < 0) return null
  if (!lines.some(l => /^\s*Test Files\s+\d+/.test(l)) && lines.some(l => /^\s*Tests:/.test(l))) return null
  const tl = lines[testsIdx]!
  const dur = lines.find(l => /^\s*Duration\s+[\d.]+(ms|s|m)/.test(l))?.match(/Duration\s+([\d.]+)(ms|s|m)/)
  const failures: TestFailure[] = []
  lines.forEach((l, i) => {
    const m = l.match(/^\s*FAIL\s+(\S+?)\s+>\s+(.+?)\s*$/)
    if (!m) return
    const file = m[1]!.replace(/^\[[^\]]+\]\s*/, '')
    const loc = findLoc(lines, i + 1, i + 25)
    failures.push(withLoc({ name: m[2]!, file, message: firstMessage(lines, i + 1, i + 8) }, loc && loc.file.endsWith(file.split('/').pop()!) ? loc : undefined))
  })
  return {
    runner: 'vitest',
    passed: countOf(tl, 'passed'),
    failed: countOf(tl, 'failed'),
    skipped: countOf(tl, 'skipped') + countOf(tl, 'todo'),
    durationMs: dur ? toMs(dur[1]!, dur[2]!) : undefined,
    failures: dedupe(failures),
  }
}

const parseJest = (lines: string[]): TestSummary | null => {
  const idx = lines.findIndex(l => /^\s*Tests:\s+\d/.test(l))
  if (idx < 0) return null
  const tl = lines[idx]!
  const t = lines.find(l => /^\s*Time:\s+[\d.]+/.test(l))?.match(/Time:\s+([\d.]+)\s*(ms|s|m)/)
  const failures: TestFailure[] = []
  let currentFile: string | undefined
  const bullets: number[] = []
  lines.forEach((l, i) => {
    const f = l.match(/^\s*FAIL\s+(\S+)/)
    if (f) currentFile = f[1]
    if (/^\s*●\s+.+›/.test(l) || /^\s*●\s+\S/.test(l) && !/Console|Test suite failed/.test(l)) bullets.push(i)
  })
  let fileCursor: string | undefined
  const fileAt = (idxLine: number): string | undefined => {
    let found: string | undefined
    for (let i = 0; i <= idxLine; i++) {
      const f = lines[i]!.match(/^\s*FAIL\s+(\S+)/)
      if (f) found = f[1]
    }
    return found
  }
  bullets.forEach((b, k) => {
    const name = lines[b]!.replace(/^\s*●\s+/, '').trim()
    const end = bullets[k + 1] ?? b + 40
    fileCursor = fileAt(b) ?? currentFile
    const loc = findLoc(lines, b + 1, end)
    failures.push(withLoc({ name, file: fileCursor, message: firstMessage(lines, b + 1, end) }, loc && fileCursor && loc.file.endsWith(fileCursor.split('/').pop()!) ? loc : undefined))
  })
  return {
    runner: 'jest',
    passed: countOf(tl, 'passed'),
    failed: countOf(tl, 'failed'),
    skipped: countOf(tl, 'skipped') + countOf(tl, 'todo'),
    durationMs: t ? toMs(t[1]!, t[2]!) : undefined,
    failures: dedupe(failures),
  }
}

const parseBun = (lines: string[]): TestSummary | null => {
  const ran = lines.findIndex(l => /^\s*Ran \d+ tests? across \d+ files?/.test(l))
  if (ran < 0) return null
  let passed = 0, failed = 0, skipped = 0
  for (const l of lines) {
    let m = l.match(/^\s*(\d+) pass\s*$/)
    if (m) passed = parseInt(m[1]!, 10)
    m = l.match(/^\s*(\d+) fail\s*$/)
    if (m) failed = parseInt(m[1]!, 10)
    m = l.match(/^\s*(\d+) skip\s*$/)
    if (m) skipped = parseInt(m[1]!, 10)
  }
  const d = lines[ran]!.match(/\[([\d.]+)(ms|s)\]/)
  const failures: TestFailure[] = []
  lines.forEach((l, i) => {
    const m = l.match(/^\(fail\)\s+(.+?)(?:\s+\[[\d.]+(?:ms|s)\])?\s*$/)
    if (!m) return
    let start = i
    while (start > 0 && !/^\(?(?:pass|fail)\)?\s/.test(lines[start - 1]!) && !/^\S+\.(?:test|spec)\./.test(lines[start - 1]!) && i - start < 40) start--
    const loc = findLoc(lines, start, i)
    failures.push(withLoc({ name: m[1]!, message: firstMessage(lines, start, i) ?? lines.slice(start, i).map(x => x.trim()).find(x => /^error:/.test(x)) }, loc))
  })
  return { runner: 'bun', passed, failed, skipped, durationMs: d ? toMs(d[1]!, d[2]!) : undefined, failures: dedupe(failures) }
}

const parsePytest = (lines: string[]): TestSummary | null => {
  const re = /^[=\s-]*((?:\d+ (?:passed|failed|skipped|errors?|xfailed|xpassed|warnings?|deselected|rerun)(?:,\s*)?)+)\s+in\s+([\d.]+)s(?:\s+\([\d:]+\))?[=\s-]*$/
  let sum: RegExpMatchArray | null = null
  for (const l of lines) {
    const m = l.match(re)
    if (m) sum = m
  }
  if (!sum) return null
  const s = sum[1]!
  const failures: TestFailure[] = []
  lines.forEach((l, i) => {
    const m = l.match(/^(?:FAILED|ERROR)\s+(\S+?)::(\S+?)(?:\s+-\s+(.*))?$/)
    if (m) failures.push({ name: m[2]!, file: m[1]!, message: m[3]?.trim() })
  })
  lines.forEach((l, i) => {
    const h = l.match(/^_{3,}\s+(.+?)\s+_{3,}$/)
    if (h && !failures.some(f => h[1]!.endsWith(f.name))) {
      const loc = lines.slice(i + 1, i + 60).map(x => x.match(/^(\S+\.py):(\d+): /)).find(Boolean)
      if (loc) failures.push({ name: h[1]!, file: loc[1]!, line: parseInt(loc[2]!, 10) })
    }
  })
  const enriched = failures.map(f => {
    if (f.line) return f
    const re2 = new RegExp(`^${f.file ? f.file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : ''}:(\\d+): `)
    const hit = lines.map(x => x.match(re2)).find(Boolean)
    return hit ? { ...f, line: parseInt(hit[1]!, 10) } : f
  })
  return {
    runner: 'pytest',
    passed: countOf(s, 'passed') + countOf(s, 'xpassed'),
    failed: countOf(s, 'failed') + countOf(s, 'errors?'),
    skipped: countOf(s, 'skipped') + countOf(s, 'xfailed'),
    durationMs: toMs(sum[2]!, 's'),
    failures: dedupe(enriched),
  }
}

const parseCargo = (lines: string[]): TestSummary | null => {
  const results = lines.filter(l => /^test result: (?:ok|FAILED)\./.test(l))
  if (results.length === 0) return null
  let passed = 0, failed = 0, skipped = 0, durationMs = 0
  for (const l of results) {
    passed += countOf(l, 'passed')
    failed += countOf(l, 'failed')
    skipped += countOf(l, 'ignored')
    const d = l.match(/finished in ([\d.]+)s/)
    if (d) durationMs += toMs(d[1]!, 's')
  }
  const failures: TestFailure[] = []
  lines.forEach((l, i) => {
    const m = l.match(/^test (\S+) \.\.\. FAILED$/)
    if (!m) return
    const block = lines.findIndex(x => x === `---- ${m[1]} stdout ----`)
    const f: TestFailure = { name: m[1]! }
    if (block >= 0) {
      for (let j = block + 1; j < Math.min(block + 8, lines.length); j++) {
        const p = lines[j]!.match(/panicked at (?:'[^']*',\s*)?([^\s:]+\.rs):(\d+)/)
        if (p) {
          f.file = p[1]
          f.line = parseInt(p[2]!, 10)
          const next = lines[j + 1]?.trim()
          if (next) f.message = next
          break
        }
      }
    }
    failures.push(f)
  })
  return { runner: 'cargo', passed, failed, skipped, durationMs, failures: dedupe(failures) }
}

const parseGo = (lines: string[]): TestSummary | null => {
  const hasResult = lines.some(l => /^(?:ok|FAIL|---|\?)\s+/.test(l) || /^\s*--- (?:PASS|FAIL|SKIP)/.test(l))
  if (!hasResult || !lines.some(l => /^(?:ok|FAIL)\s+\S+\s+[\d.]+s|^\s*--- (?:PASS|FAIL)|^PASS$|^FAIL$/.test(l))) return null
  let passed = 0, failed = 0, skipped = 0, durationMs = 0
  let anyDur = false
  let sawSub = false
  const failures: TestFailure[] = []
  let pkgOk = 0
  lines.forEach((l, i) => {
    const t = l.match(/^(\s*)--- (PASS|FAIL|SKIP): (\S+) \(([\d.]+)s\)/)
    if (t) {
      sawSub = true
      if (t[2] === 'PASS') passed++
      else if (t[2] === 'SKIP') skipped++
      else {
        failed++
        const f: TestFailure = { name: t[3]! }
        let back = i - 1
        while (back > 0 && i - back < 10 && !/^\s*(?:=== RUN|--- )/.test(lines[back]!)) back--
        for (let j = back + 1; j < Math.min(i + 10, lines.length); j++) {
          const m = lines[j]!.match(/^\s+(\S+_test\.go|\S+\.go):(\d+):\s*(.*)$/)
          if (m) {
            f.file = m[1]
            f.line = parseInt(m[2]!, 10)
            if (m[3]) f.message = m[3].trim()
            break
          }
        }
        failures.push(f)
      }
      return
    }
    const p = l.match(/^(ok|FAIL)\s+\S+\s+([\d.]+)s/)
    if (p) {
      anyDur = true
      durationMs += toMs(p[2]!, 's')
      if (p[1] === 'ok') pkgOk++
    }
  })
  if (!sawSub) {
    passed = pkgOk
    failed = lines.filter(l => /^FAIL\s+\S+\s+[\d.]+s/.test(l)).length
    lines.forEach((l, i) => {
      const m = l.match(/^(FAIL|panic: .*)/)
      if (m && /^panic:/.test(m[1]!)) failures.push({ name: m[1]!, message: m[1]! })
      void i
    })
  }
  return { runner: 'go', passed, failed, skipped, durationMs: anyDur ? durationMs : undefined, failures: dedupe(failures) }
}

const parseMocha = (lines: string[]): TestSummary | null => {
  const pi = lines.findIndex(l => /^\s*\d+ passing(?: \(|$)/.test(l))
  if (pi < 0) return null
  const pl = lines[pi]!
  let failed = 0, skipped = 0
  let failIdx = -1
  lines.forEach((l, i) => {
    if (/^\s*\d+ failing\s*$/.test(l)) {
      failed = countOf(l, 'failing')
      failIdx = i
    }
    if (/^\s*\d+ pending\s*$/.test(l)) skipped = countOf(l, 'pending')
  })
  const d = pl.match(/\(([\d.]+)(ms|s|m)\)/)
  const failures: TestFailure[] = []
  if (failIdx >= 0) {
    const heads: number[] = []
    for (let i = failIdx + 1; i < lines.length; i++) if (/^\s{2}\d+\)\s+\S/.test(lines[i]!)) heads.push(i)
    heads.forEach((h, k) => {
      const end = heads[k + 1] ?? lines.length
      const parts = [lines[h]!.replace(/^\s*\d+\)\s+/, '').trim()]
      let j = h + 1
      while (j < end && lines[j]!.trim() !== '' && !/^\s+(?:[A-Za-z]*Error|AssertionError)/.test(lines[j]!)) {
        parts.push(lines[j]!.trim())
        j++
      }
      const loc = findLoc(lines, h, end)
      failures.push(withLoc({ name: parts.join(' ').replace(/:$/, ''), message: firstMessage(lines, h, end) }, loc))
    })
  }
  return { runner: 'mocha', passed: countOf(pl, 'passing'), failed, skipped, durationMs: d ? toMs(d[1]!, d[2]!) : undefined, failures: dedupe(failures) }
}

export const parseTestOutput = (text: string): TestSummary | null => {
  const lines = toLines(text)
  return (
    parsePlaywright(lines) ??
    parseVitest(lines) ??
    parseJest(lines) ??
    parseBun(lines) ??
    parseMocha(lines) ??
    parsePytest(lines) ??
    parseCargo(lines) ??
    parseGo(lines)
  )
}
