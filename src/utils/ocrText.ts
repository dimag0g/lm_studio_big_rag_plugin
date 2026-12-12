export function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function filterOcrLines(text: string): string {
  const filtered = text
    .split(/\r?\n/)
    .filter((line) => {
      const words = line.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
      const longWords = words.filter((word) => /[\p{L}\p{M}]{4}/u.test(word));
      
      // Filtering rule:
      // 1 word lines: always accepted
      // 2-5 word lines: one long word required
      // 6-9 word lines: at least two long words required, etc.
      return (words.length > 0) && ((longWords.length+1) * 4 >= (words.length+3));
    })
    .join("\n");
  return cleanText(filtered);
}
