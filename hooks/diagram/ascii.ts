const HORIZONTAL = /[─━┄┅┈┉╌╍═]/g
const VERTICAL = /[│┃┆┇┊┋╎╏║]/g
const JOINT = /[┌┍┎┏┐┑┒┓└┕┖┗┘┙┚┛├┝┞┟┠┡┢┣┤┥┦┧┨┩┪┫┬┭┮┯┰┱┲┳┴┵┶┷┸┹┺┻┼┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋╭╮╯╰]/g

export const asciify = (lines: readonly string[]): string[] =>
  lines.map(line =>
    line
      .replace(HORIZONTAL, '-')
      .replace(VERTICAL, '|')
      .replace(JOINT, '+')
      .replace(/◇/g, '+')
      .replace(/▲/g, '^')
      .replace(/▼/g, 'v')
      .replace(/►/g, '>')
      .replace(/◄/g, '<'),
  )
