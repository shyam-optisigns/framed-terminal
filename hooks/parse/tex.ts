const COMMANDS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', propto: '∝',
  infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', mapsto: '↦',
  sum: 'Σ', prod: '∏', int: '∫', partial: '∂', nabla: '∇', in: '∈', notin: '∉', subset: '⊂', supset: '⊃', cup: '∪', cap: '∩',
  forall: '∀', exists: '∃', oint: '∮', lim: 'lim', sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', exp: 'exp', min: 'min', max: 'max', det: 'det', gcd: 'gcd', sup: 'sup', inf: 'inf',
  vert: '|', lVert: '‖', rVert: '‖', langle: '⟨', rangle: '⟩', emptyset: '∅', varnothing: '∅', neg: '¬', land: '∧', lor: '∨', wedge: '∧', vee: '∨', oplus: '⊕', otimes: '⊗', setminus: '∖',
  subseteq: '⊆', supseteq: '⊇', ll: '≪', gg: '≫', cong: '≅', perp: '⊥', parallel: '∥', angle: '∠', star: '⋆', ast: '∗', bullet: '•', prime: '′', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
  uparrow: '↑', downarrow: '↓', longrightarrow: '⟶', longleftarrow: '⟵', implies: '⟹', iff: '⟺', therefore: '∴', because: '∵', quad: '  ', qquad: '    ', dots: '…', vdots: '⋮', ddots: '⋱', top: '⊤', bot: '⊥',
  varsigma: 'ς', vartheta: 'ϑ', varpi: 'ϖ', varrho: 'ϱ', Upsilon: 'Υ', ldots: '…', cdots: '⋯', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', circ: '∘', degree: '°',
}

const SUP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
}

const SUB: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', x: 'ₓ',
}

const script = (map: Record<string, string>, mark: string) => (all: string, group: string): string => {
  const body = group.startsWith('{') ? group.slice(1, -1) : group
  let out = ''
  for (const ch of body) {
    const m = map[ch]
    if (m === undefined) return body.length > 1 ? `${mark}(${body})` : `${mark}${body}`
    out += m
  }
  return out === '' ? all : out
}

const convert = (map: Record<string, string>, body: string): string | null => {
  let out = ''
  for (const ch of body) {
    const m = map[ch]
    if (m === undefined) return null
    out += m
  }
  return out
}

export const toSup = (body: string): string | null => convert(SUP, body)

export const toSub = (body: string): string | null => convert(SUB, body)

export const isTex = (tex: string): boolean => /[\\^_={}]/.test(tex) || /^[A-Za-z]$/.test(tex)

const ENV_RE = /\\begin\{(matrix|pmatrix|bmatrix|vmatrix|cases|aligned|align|array)\}(?:\{[^{}]*\})?([\s\S]*?)\\end\{\1\}/g

const BRACKETS: Record<string, [string, string]> = {
  matrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], vmatrix: ['|', '|'], cases: ['{', ''], aligned: ['', ''], align: ['', ''], array: ['', ''],
}

const envRows = (name: string, body: string): string => {
  const [open, close] = BRACKETS[name] ?? ['', '']
  const rows = body
    .split(/\\\\/)
    .map(r => r.trim())
    .filter(r => r !== '')
    .map(r => r.split('&').map(c => c.trim()).join('  '))
  if (rows.length === 0) return ''
  return rows.map(r => `${open}${r}${close}`.trim()).join('\n')
}

const stableReplace = (text: string, steps: readonly ((t: string) => string)[]): string => {
  let cur = text
  for (let i = 0; i < 8; i++) {
    let next = cur
    for (const step of steps) next = step(next)
    if (next === cur) break
    cur = next
  }
  return cur
}

const wrap = (a: string): string => (a.length > 1 ? `(${a})` : a)

const scriptStep = (t: string): string =>
  t
    .replace(/\^(\{[^{}]*\}|[A-Za-z0-9+-])/g, script(SUP, '^'))
    .replace(/_(\{[^{}]*\}|[A-Za-z0-9+-])/g, script(SUB, '_'))

const sqrtStep = (t: string): string =>
  t.replace(/\\sqrt(?:\[([^\]]*)\])?\{([^{}]*)\}/g, (_all, n: string | undefined, a: string) => {
    const root = n === '3' ? '∛' : n === '4' ? '∜' : '√'
    return a.length > 1 ? `${root}(${a})` : `${root}${a}`
  })

const fracStep = (t: string): string =>
  t.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_all, a: string, b: string) => `${wrap(a)}/${wrap(b)}`)

export const texToUnicode = (tex: string): string => {
  const text = tex
    .replace(/\\(?:text|mathrm|mathit|mathbf|mathbb|mathcal|operatorname|boldsymbol|vec|hat|bar|overline)\{([^{}]*)\}/g, '$1')
    .replace(ENV_RE, (_all, name: string, body: string) => envRows(name, body))
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)\b\s*/g, '')
    .replace(/\\([A-Za-z]+)/g, (all, name: string) => (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'sqrt' ? all : (COMMANDS[name] ?? all)))
    .replace(/\\[,;:! ]/g, ' ')
  return stableReplace(text, [scriptStep, sqrtStep, fracStep])
    .replace(/\\sqrt\s*/g, '√')
    .replace(/[{}]/g, '')
}

export const texIsComplete = (converted: string): boolean => !/\\[A-Za-z]/.test(converted)
