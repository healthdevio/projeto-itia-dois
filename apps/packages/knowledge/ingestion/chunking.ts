export type KnowledgeChunkCategory =
  'mandatory_global_guidance' | 'complementary';

export interface SourceChunk {
  index: number;
  content: string;
  startOffset: number;
  endOffset: number;
  category: KnowledgeChunkCategory;
}

/** Lossless chunking: concatenating chunks reproduces the exact decoded source string. */
export function chunkSource(
  source: string,
  options: { category: KnowledgeChunkCategory; maxChars?: number },
): SourceChunk[] {
  const maxChars = options.maxChars ?? 4000;
  if (!Number.isInteger(maxChars) || maxChars < 128) {
    throw new Error('maxChars deve ser um inteiro de pelo menos 128.');
  }
  if (source.length === 0) return [];

  const result: SourceChunk[] = [];
  let offset = 0;
  while (offset < source.length) {
    let end = safeUtf16Boundary(
      source,
      Math.min(offset + maxChars, source.length),
    );
    if (end < source.length) {
      const minPreferred = offset + Math.floor(maxChars * 0.55);
      const paragraphEnd = source.lastIndexOf('\n\n', end);
      const lineEnd = source.lastIndexOf('\n', end);
      if (paragraphEnd + 2 >= minPreferred) end = paragraphEnd + 2;
      else if (lineEnd + 1 >= minPreferred) end = lineEnd + 1;
    }
    if (end <= offset) end = safeUtf16Boundary(source, offset + maxChars);
    result.push({
      index: result.length,
      content: source.slice(offset, end),
      startOffset: offset,
      endOffset: end,
      category: options.category,
    });
    offset = end;
  }
  if (result.map((chunk) => chunk.content).join('') !== source) {
    throw new Error(
      'Falha interna: chunking perdeu ou alterou bytes de texto.',
    );
  }
  return result;
}

function safeUtf16Boundary(source: string, end: number): number {
  if (end > 0 && end < source.length) {
    const previous = source.charCodeAt(end - 1);
    const next = source.charCodeAt(end);
    if (
      previous >= 0xd800 &&
      previous <= 0xdbff &&
      next >= 0xdc00 &&
      next <= 0xdfff
    ) {
      return end - 1;
    }
  }
  return end;
}
