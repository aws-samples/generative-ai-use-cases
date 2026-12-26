const MIN_LINES = 40;
const MAX_LINES = 80;

/**
 * Split code into chunks of lines that stay the same as more code is added to
 * the end: only the last chunk grows. Joining the chunks gives the code back.
 *
 * A chunk ends at the first blank line after MIN_LINES, where a multi-line
 * token is less likely to be cut in two, or at MAX_LINES.
 */
export const splitCodeIntoChunks = (code: string): string[] => {
  const chunks: string[] = [];
  let chunkStart = 0;
  let lineStart = 0;
  let lineCount = 0;

  // The last line may still be growing, so only lines with a line break count
  for (
    let lineEnd = code.indexOf('\n');
    lineEnd !== -1;
    lineEnd = code.indexOf('\n', lineStart)
  ) {
    const isBlank = code.slice(lineStart, lineEnd).trim() === '';
    lineStart = lineEnd + 1;
    lineCount++;
    if (lineCount >= MAX_LINES || (lineCount >= MIN_LINES && isBlank)) {
      chunks.push(code.slice(chunkStart, lineStart));
      chunkStart = lineStart;
      lineCount = 0;
    }
  }

  if (chunkStart < code.length) {
    chunks.push(code.slice(chunkStart));
  }
  return chunks;
};
