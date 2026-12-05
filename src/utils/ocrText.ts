export function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function filterOcrLines(text: string): string {
  const filtered = text
    .split(/\r?\n/)
    .filter((line) => /[\p{L}\p{M}\p{N}]{4}/u.test(line))
    .join("\n");
  return cleanText(filtered);
}
