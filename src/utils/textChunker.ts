/**
 * Simple text chunker that splits text into overlapping chunks
 */

export function lastWordInSentence(word: string, nextWord: string): boolean {
  return word.length > 2 && /[.!?]$/.test(word) && !/^\p{Ll}/u.test(nextWord);
}

export function chunkText(
  text: string,
  chunkSize: number,
  overlap: number,
): Array<{ text: string; startIndex: number; endIndex: number }> {
  const chunks: Array<{ text: string; startIndex: number; endIndex: number }> = [];
  const minChunkSize = Math.floor(chunkSize * 0.75);
  
  // Simple word-based chunking
  const words = text.split(/\s+/);
  
  if (words.length === 0) {
    return chunks;
  }
  
  let startIdx = 0;
  
  while (startIdx < words.length) {
    let endIdx = Math.min(startIdx + chunkSize, words.length);

    // Adjust endIdx to avoid cutting off in the middle of a sentence
    if (endIdx < words.length) {
      let i = endIdx;
      while (i > startIdx + minChunkSize) {
        if (lastWordInSentence(words[i-1], words[i])) {
          endIdx = i;
          break;
        }
        i--;
      }
    }
    const chunkWords = words.slice(startIdx, endIdx);
    const chunkText = chunkWords.join(" ");
    
    chunks.push({
      text: chunkText,
      startIndex: startIdx,
      endIndex: endIdx,
    });

    // Break if we've reached the end
    if (endIdx >= words.length) {
      break;
    }

    const maxOverlap = Math.min(overlap, endIdx-startIdx-1); // Limit overlap to current chunk size
    const minOverlap = Math.floor(maxOverlap * 0.5);

    // Move forward by (chunkSize - overlap) to create overlapping chunks
    startIdx = endIdx - maxOverlap;

    // Adjust overlap to ensure we don't cut off in the middle of a sentence
    let i = startIdx;
    while (i < endIdx - minOverlap) {
      if (lastWordInSentence(words[i-1], words[i])) {
        startIdx = i;
        break;
      }
      i++;
    }
  }
  
  return chunks;
}
