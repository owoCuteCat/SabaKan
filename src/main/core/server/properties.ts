/**
 * Java の .properties 形式（server.properties）の読み書き。
 * 日本語などの ASCII 以外の文字は \uXXXX に変換して書く（どのバージョンの Minecraft でも読めるように）。
 */

function unescape(text: string): string {
  return text.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, seq: string) => {
    if (seq.length === 5) return String.fromCharCode(parseInt(seq.slice(1), 16))
    return { t: '\t', n: '\n', r: '\r', f: '\f' }[seq] ?? seq
  })
}

/** 行末の \ が奇数個なら、次の行に続いている */
function endsWithContinuation(line: string): boolean {
  const m = /\\+$/.exec(line)
  return m !== null && m[0].length % 2 === 1
}

export function parseProperties(text: string): Map<string, string> {
  const result = new Map<string, string>()
  const lines = text.split(/\r\n|\r|\n/)
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/^[ \t\f]+/, '')
    if (line === '' || line.startsWith('#') || line.startsWith('!')) continue
    while (endsWithContinuation(line) && i + 1 < lines.length) {
      line = line.slice(0, -1) + lines[++i].replace(/^[ \t\f]+/, '')
    }
    // キーは、エスケープされていない = : 空白 のどれかまで
    let end = 0
    while (end < line.length) {
      const c = line[end]
      if (c === '\\') end += 2
      else if (c === '=' || c === ':' || c === ' ' || c === '\t' || c === '\f') break
      else end++
    }
    const key = unescape(line.slice(0, end))
    let rest = line.slice(end).replace(/^[ \t\f]*/, '')
    if (rest.startsWith('=') || rest.startsWith(':')) rest = rest.slice(1).replace(/^[ \t\f]*/, '')
    result.set(key, unescape(rest))
  }
  return result
}

function escape(text: string, isKey: boolean): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const code = text.charCodeAt(i)
    if (c === '\\') out += '\\\\'
    else if (c === '\t') out += '\\t'
    else if (c === '\n') out += '\\n'
    else if (c === '\r') out += '\\r'
    else if (c === '\f') out += '\\f'
    else if ('=:#!'.includes(c) && (isKey || i === 0)) out += `\\${c}`
    else if (c === ' ' && (isKey || i === 0)) out += '\\ '
    else if (code < 0x20 || code > 0x7e)
      out += `\\u${code.toString(16).toUpperCase().padStart(4, '0')}`
    else out += c
  }
  return out
}

export function serializeProperties(entries: Iterable<[string, string]>, comment?: string): string {
  const lines = comment ? [`#${comment}`] : []
  for (const [key, value] of entries) lines.push(`${escape(key, true)}=${escape(value, false)}`)
  return lines.join('\n') + '\n'
}
