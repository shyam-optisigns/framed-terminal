export const HINT = [
  'Replies in this session are drawn by the lumen mod (not a tool to call).',
  'Markdown tables, GitHub alerts (> [!NOTE], > [!WARNING]), task lists, <details> blocks and fenced code with a language tag render richly.',
  '```mermaid blocks render as terminal diagrams: flowchart, sequence, state, class, ER, xychart-beta bar/line charts, pie, gantt, timeline, mindmap and gitGraph.',
  'When a reply carries a numeric series, a plan with dates, or a flow that is easier to see than read, add one small diagram or chart with short labels; skip diagrams for simple answers.',
  'Put any command or snippet the user may run or copy in a fenced block with a language tag, never inline code: fenced blocks get a copy button.',
].join(' ')

export const HELP = `# lumen

| Command | What it does |
| --- | --- |
| \`/lumen outline\` | open the Outline pane: turns, code blocks, files touched |
| \`/lumen agents\` | open the Agents pane: running, done and failed subagents with type, time, tokens and report |
| \`/lumen agents off\` / \`on\` | hide or bring back agent cards, the band chip, spinner agent stats and the Agents pane for this session (\`outline off\` and \`search off\` close those panes) |
| \`/lumen search [query]\` | search this session; bookmark and copy results |
| \`/lumen setup\` | check your terminal and get fix-it advice |
| \`/lumen export [file.html]\` | export this session as a standalone HTML page |
| \`/lumen <theme>\` | shortcut for \`/lumen theme <theme>\` |
| \`/lumen band\` | show or hide the cockpit band above the prompt |
| \`/lumen theme\` | theme picker: ↑↓ move, Enter apply, Esc close |
| \`/lumen theme <name>\` | switch theme |
| \`/lumen save <N> <path>\` | save the Nth-last code block to a file |
| \`/lumen explain\` | explain the last error in this session |
| \`/lumen handoff\` | write a handoff summary of this session and copy it |
| \`/lumen demo\` | show every element lumen draws |
`

export const DEMO = `# lumen demo

> [!TIP]
> Every block below is drawn by lumen. Use \`/lumen theme okabe-ito\` for a colorblind-safe palette.

## Table

| Service | p95 | Errors | Status |
| :--- | ---: | ---: | :---: |
| api | 120ms | 0.2% | ok |
| worker | 2.4s | 1.9% | slow |
| web | 85ms | 0.0% | ok |

## Code

\`\`\`ts
export const greet = (name: string): string => \`hello, \${name}\`
\`\`\`

## Tasks

- [x] Parse markdown with a real GFM parser
- [x] Draw diagrams and charts
- [ ] Ship v1

## Flowchart

\`\`\`mermaid
graph LR
  A[Prompt] --> B{Tool?}
  B -->|yes| C[Run tool]
  B -->|no| D[Answer]
  C --> A
\`\`\`

## Pie

\`\`\`mermaid
pie title Time spent
  "Coding" : 45
  "Review" : 25
  "Meetings" : 20
  "Docs" : 10
\`\`\`

## Gantt

\`\`\`mermaid
gantt
  title Release plan
  dateFormat YYYY-MM-DD
  section Build
  Core renderer :done, a1, 2026-10-12, 5d
  Diagrams      :a2, after a1, 4d
  section Ship
  Release       :milestone, after a2, 0d
\`\`\`

## Bar chart

\`\`\`mermaid
xychart-beta
  title "Deploys per week"
  x-axis [W1, W2, W3, W4, W5]
  bar [3, 5, 2, 8, 6]
\`\`\`

<details><summary>Collapsed details</summary>

Hidden until you press it.

</details>

> [!WARNING]
> Context above 85% shows a red meter in the band.
`
