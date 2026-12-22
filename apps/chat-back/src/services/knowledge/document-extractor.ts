import mammoth from 'mammoth';
import {
  getDocument,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';

export type SupportedDocumentType = 'pdf' | 'docx' | 'txt';

export interface ExtractedDocumentText {
  text: string;
  pageStarts: number[];
  pageCount: number | null;
}

const MIME_BY_TYPE: Record<SupportedDocumentType, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
};

export function validateDocumentFile(
  filename: string,
  mimeType: string,
  bytes: Buffer,
): SupportedDocumentType {
  if (bytes.length < 1 || bytes.length > 20 * 1024 * 1024) {
    throw new Error('O arquivo deve ter entre 1 byte e 20 MiB.');
  }
  const cleanName = filename.trim();
  if (
    !cleanName ||
    cleanName.length > 180 ||
    /[\u0000-\u001f\u007f]/.test(cleanName) || // eslint-disable-line no-control-regex -- control chars are forbidden in uploaded names
    /[\\/]/.test(cleanName)
  ) {
    throw new Error('O nome do arquivo é inválido.');
  }
  const extension = cleanName.split('.').at(-1)?.toLowerCase();
  if (extension !== 'pdf' && extension !== 'docx' && extension !== 'txt') {
    throw new Error('Formato não suportado. Envie PDF, DOCX ou TXT.');
  }
  const expectedMime = MIME_BY_TYPE[extension];
  if (mimeType.toLowerCase().split(';')[0]?.trim() !== expectedMime) {
    throw new Error('O tipo informado não corresponde à extensão do arquivo.');
  }
  if (
    extension === 'pdf' &&
    !bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))
  ) {
    throw new Error('O arquivo não contém uma assinatura PDF válida.');
  }
  if (extension === 'docx' && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    throw new Error('O arquivo não contém um pacote DOCX válido.');
  }
  if (
    extension === 'txt' &&
    (bytes.includes(0) || bytes.subarray(0, 5).toString() === '%PDF-')
  ) {
    throw new Error('O arquivo TXT contém dados binários.');
  }
  return extension;
}

export async function extractDocumentText(
  type: SupportedDocumentType,
  bytes: Buffer,
): Promise<ExtractedDocumentText> {
  if (type === 'txt') {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error(
        'O arquivo TXT precisa estar codificado em UTF-8 válido.',
      );
    }
    if (!text.trim()) throw new Error('O arquivo não contém texto.');
    return { text, pageStarts: [], pageCount: null };
  }

  if (type === 'docx') {
    let result: Awaited<ReturnType<typeof mammoth.extractRawText>>;
    try {
      result = await mammoth.extractRawText({ buffer: bytes });
    } catch {
      throw new Error(
        'Não foi possível ler o DOCX. O arquivo pode estar corrompido ou protegido.',
      );
    }
    if (!result.value.trim())
      throw new Error('O arquivo não contém texto extraível.');
    return { text: result.value, pageStarts: [], pageCount: null };
  }

  let pdf: PDFDocumentProxy | undefined;
  let loadingTask: ReturnType<typeof getDocument> | undefined;
  try {
    loadingTask = getDocument({
      data: new Uint8Array(bytes),
      useSystemFonts: true,
      stopAtErrors: true,
    });
    pdf = await loadingTask.promise;
    if (pdf.numPages > 500) throw new Error('O PDF excede 500 páginas.');
    const pages: string[] = [];
    const pageStarts: number[] = [];
    let offset = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .trim();
      if (offset + pageText.length > 500000)
        throw new Error('O PDF excede 500 mil caracteres.');
      pageStarts.push(offset);
      pages.push(pageText);
      offset += pageText.length + 2;
    }
    const text = pages.join('\n\n');
    if (!text.trim()) {
      throw new Error(
        'O PDF não tem camada de texto. PDFs digitalizados sem OCR não são aceitos.',
      );
    }
    return { text, pageStarts, pageCount: pdf.numPages };
  } catch (error) {
    if (
      error instanceof Error &&
      /não tem camada de texto|^O PDF excede/.test(error.message)
    )
      throw error;
    throw new Error(
      'Não foi possível extrair o PDF. Verifique se está íntegro e não protegido por senha.',
    );
  } finally {
    await loadingTask?.destroy();
  }
}
