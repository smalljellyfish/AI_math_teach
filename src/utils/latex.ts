import katex from 'katex'

/**
 * Strips common LaTeX delimiters ($, $$, \(...\), \[...\]) if an AI response wraps them,
 * then renders safely with KaTeX without throwing runtime exceptions.
 */
export function normalizeLatex(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim()
  }
  if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]') && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim()
  }
  if (trimmed.startsWith('\\(') && trimmed.endsWith('\\)') && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim()
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

export function renderLatexToHtml(latex: string, displayMode = false): string {
  const clean = normalizeLatex(latex)
  if (!clean) return ''
  return katex.renderToString(clean, {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
    trust: false,
  })
}
