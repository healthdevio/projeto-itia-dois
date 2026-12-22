import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractDocumentText,
  validateDocumentFile,
} from '../../../src/services/knowledge/document-extractor.js';

import { textPdf, wordFile } from './fixtures.js';
describe('document-extractor', () => {
  it('validates and extracts UTF-8 TXT', async () => {
    const bytes = Buffer.from(
      'Manual de atendimento\nDúvidas frequentes.',
      'utf8',
    );
    assert.equal(
      validateDocumentFile('manual.txt', 'text/plain', bytes),
      'txt',
    );
    const result = await extractDocumentText('txt', bytes);
    assert.equal(result.text, bytes.toString('utf8'));
    assert.deepEqual(result.pageStarts, []);
    assert.equal(result.pageCount, null);
  });

  it('rejects unsupported formats and content-type mismatches', () => {
    assert.throws(
      () =>
        validateDocumentFile(
          'manual.exe',
          'application/octet-stream',
          Buffer.from('x'),
        ),
      /Formato não suportado/,
    );
    assert.throws(
      () =>
        validateDocumentFile(
          'manual.pdf',
          'text/plain',
          Buffer.from('%PDF-1.7'),
        ),
      /tipo informado não corresponde/,
    );
    assert.throws(
      () =>
        validateDocumentFile(
          'manual.pdf',
          'application/pdf',
          Buffer.from('plain text'),
        ),
      /assinatura PDF válida/,
    );
    assert.throws(
      () =>
        validateDocumentFile(
          'manual.txt',
          'text/plain',
          Buffer.alloc(20 * 1024 * 1024 + 1),
        ),
      /20 MiB/,
    );
  });

  it('rejects empty, non-UTF-8 and binary TXT content', async () => {
    assert.throws(
      () =>
        validateDocumentFile(
          'manual.txt',
          'text/plain',
          Buffer.from([0x00, 0x01]),
        ),
      /dados binários/,
    );
    await assert.rejects(() =>
      extractDocumentText('txt', Buffer.from([0xc3, 0x28])),
    );
    await assert.rejects(
      () => extractDocumentText('txt', Buffer.from('   \n\t')),
      /não contém texto/,
    );
  });

  it('extracts searchable PDF text with page metadata', async () => {
    const bytes = textPdf('Searchable PDF text');
    assert.equal(
      validateDocumentFile('manual.pdf', 'application/pdf', bytes),
      'pdf',
    );
    const result = await extractDocumentText('pdf', bytes);
    assert.match(result.text, /Searchable PDF text/);
    assert.equal(result.pageCount, 1);
    assert.deepEqual(result.pageStarts, [0]);
  });

  it('rejects a PDF without a text layer instead of pretending OCR ran', async () => {
    await assert.rejects(
      () => extractDocumentText('pdf', textPdf('')),
      /PDF não tem camada de texto/,
    );
  });

  it('returns a readable failure for a corrupt DOCX archive', async () => {
    await assert.rejects(
      () => extractDocumentText('docx', Buffer.from('PK\x03\x04broken')),
      /não foi possível ler o DOCX/i,
    );
  });

  it('extracts text from a valid DOCX package', async () => {
    const bytes = wordFile();
    assert.equal(
      validateDocumentFile(
        'manual.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        bytes,
      ),
      'docx',
    );
    const result = await extractDocumentText('docx', bytes);
    assert.match(result.text, /DOCX searchable text/);
    assert.equal(result.pageCount, null);
    assert.deepEqual(result.pageStarts, []);
  });
});
