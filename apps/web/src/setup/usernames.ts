/** Splits pasted names at spaces, commas, semicolons and line breaks; drops "@" and repeats. */
export function splitUsernames(text: string): string[] {
  const names = text.split(/[\s,;]+/).map((name) => name.replace(/^@/, '').normalize('NFKC').toLowerCase())
  return [...new Set(names.filter(Boolean))]
}
