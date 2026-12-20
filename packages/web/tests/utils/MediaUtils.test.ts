import { describe, expect, it } from 'vitest';
import { ExtraData, FileLimit } from 'generative-ai-use-cases';
import { modelMetadata } from '@generative-ai-use-cases/common';
import {
  AcceptedDotExtensions,
  countPreviousDocuments,
  fileLimitForModel,
} from '../../src/utils/MediaUtils';

const base: FileLimit = {
  accept: AcceptedDotExtensions,
  maxFileCount: 5,
  maxFileSizeMB: 4.5,
  maxPdfFileSizeMB: 20,
  maxImageFileCount: 20,
  maxImageFileSizeMB: 3.75,
  maxVideoFileCount: 1,
  maxVideoFileSizeMB: 25,
};

describe('fileLimitForModel', () => {
  // Accepted a 6 MB PDF through the Converse API
  it.each([
    'global.anthropic.claude-opus-5-5',
    'global.anthropic.claude-sonnet-4-6',
    'global.anthropic.claude-haiku-4-5-20251001-v1:0',
  ])('keeps the larger PDF limit for %s', (modelId) => {
    expect(fileLimitForModel(base, modelId).maxPdfFileSizeMB).toBe(20);
  });

  // 23.5 MB passed and 24.5 MB failed: 32 MB of request body as base64
  it('caps Claude PDFs below the 32 MB request as base64', () => {
    const { maxPdfFileSizeMB } = fileLimitForModel(
      { ...base, maxPdfFileSizeMB: 100 },
      'global.anthropic.claude-haiku-4-5-20251001-v1:0'
    );
    expect(maxPdfFileSizeMB).toBe(23.5);
    expect(Math.ceil(((maxPdfFileSizeMB ?? 0) * 1e6) / 3) * 4).toBeLessThan(
      32e6
    );
  });

  // Accepted an 18.74 MB PDF and rejected an 18.76 MB one: 25 MB as base64 (#1922)
  it.each([
    'us.amazon.nova-pro-v1:0',
    'us.amazon.nova-lite-v1:0',
    'global.amazon.nova-2-lite-v1:0',
  ])('keeps the Nova PDF limit under 25 MB of base64 for %s', (modelId) => {
    const { maxPdfFileSizeMB } = fileLimitForModel(base, modelId);
    expect(maxPdfFileSizeMB).toBe(18.7);
    expect(Math.ceil(((maxPdfFileSizeMB ?? 0) * 1e6) / 3) * 4).toBeLessThan(
      25e6
    );
  });

  it('keeps PDFs at the document limit on a screen without a PDF limit', () => {
    const withoutPdfLimit = { ...base, maxPdfFileSizeMB: undefined };
    expect(
      fileLimitForModel(withoutPdfLimit, 'us.amazon.nova-pro-v1:0')
        .maxPdfFileSizeMB
    ).toBeUndefined();
  });

  // Rejected a 6 MB PDF: "The maximum document size is 4.5 MB."
  it.each([
    'us.meta.llama4-maverick-17b-instruct-v1:0',
    'us.meta.llama3-3-70b-instruct-v1:0',
    'us.deepseek.r1-v1:0',
    'us.mistral.pixtral-large-2502-v1:0',
    'mistral.mistral-large-2407-v1:0',
    'us.writer.palmyra-x5-v1:0',
  ])('limits PDFs like other documents for %s', (modelId) => {
    expect(fileLimitForModel(base, modelId).maxPdfFileSizeMB).toBeUndefined();
  });

  // Claude 3.x: only Claude 4 and later read larger PDFs
  it.each([
    'us.anthropic.claude-3-7-sonnet-20250219-v1:0',
    'us.anthropic.claude-3-5-haiku-20241022-v1:0',
    'anthropic.claude-3-haiku-20240307-v1:0',
  ])('limits PDFs like other documents for %s', (modelId) => {
    expect(fileLimitForModel(base, modelId).maxPdfFileSizeMB).toBeUndefined();
  });

  it('applies the model image count limit', () => {
    expect(
      fileLimitForModel(base, 'us.meta.llama4-scout-17b-instruct-v1:0')
    ).toEqual({ ...base, maxImageFileCount: 8, maxPdfFileSizeMB: undefined });
    expect(
      fileLimitForModel(base, 'global.anthropic.claude-opus-5-5')
        .maxImageFileCount
    ).toBe(20);
  });

  it('never raises the image count above the base limit', () => {
    const fiveImages = { ...base, maxImageFileCount: 5 };
    expect(
      fileLimitForModel(fiveImages, 'us.meta.llama4-scout-17b-instruct-v1:0')
        .maxImageFileCount
    ).toBe(5);
  });

  // A model ID GenU does not know (e.g. a custom inference profile or a
  // SageMaker endpoint) keeps the documented limits
  it('keeps the screen limits for an unknown model', () => {
    const limit = fileLimitForModel(base, 'custom.unknown-model');
    expect(limit.maxPdfFileSizeMB).toBeUndefined();
    expect(limit.pdfUncounted).toBeUndefined();
    expect(limit.maxImageFileCount).toBe(20);
  });
});

describe('fileLimitForModel pdfUncounted (#1921)', () => {
  // 6 PDFs in one request were accepted through the Converse API
  it.each([
    'global.anthropic.claude-opus-5-5',
    'global.anthropic.claude-sonnet-5-5',
    'global.anthropic.claude-haiku-5-5',
    'global.anthropic.claude-haiku-4-5-20251001-v1:0',
    'us.amazon.nova-pro-v1:0',
    'global.amazon.nova-2-lite-v1:0',
  ])('leaves PDFs out of the count for %s', (modelId) => {
    expect(fileLimitForModel(base, modelId).pdfUncounted).toBe(true);
  });

  // Rejected 6 PDFs: "You can't include more than 5 documents in a request."
  it.each([
    'us.meta.llama4-maverick-17b-instruct-v1:0',
    'us.meta.llama3-3-70b-instruct-v1:0',
    'mistral.mistral-large-2402-v1:0',
    'us.deepseek.r1-v1:0',
    'us.writer.palmyra-x5-v1:0',
  ])('counts PDFs for %s', (modelId) => {
    expect(fileLimitForModel(base, modelId).pdfUncounted).toBeUndefined();
  });

  // Not measured: Claude 3.x is counted as before
  it('counts PDFs for Claude 3.x', () => {
    expect(
      fileLimitForModel(base, 'us.anthropic.claude-3-7-sonnet-20250219-v1:0')
        .pdfUncounted
    ).toBeUndefined();
  });

  // The PDF flags live in model.ts. Claude 4 and later and Nova are the
  // measured families, so a new entry of either family must set both flags,
  // and no other document model may set them without being measured first.
  it('sets the PDF flags on every Claude 4+ and Nova document model only', () => {
    const measuredFamily = /\banthropic\.claude-(?!3-)|\bamazon\.nova-/;
    const mismatched = Object.entries(modelMetadata)
      .filter(([, metadata]) => metadata.flags.doc)
      .filter(([modelId, { flags }]) => {
        const expected = measuredFamily.test(modelId);
        return (
          expected !== !!flags.pdfUncounted ||
          expected !== !!flags.maxPdfFileSizeMB
        );
      })
      .map(([modelId]) => modelId);
    expect(mismatched).toEqual([]);
  });
});

describe('countPreviousDocuments', () => {
  const file = (name: string, mediaType: string): ExtraData => ({
    type: 'file',
    name,
    source: { type: 's3', mediaType, data: `s3://bucket/${name}` },
  });
  const pdf = (i: number) => file(`code-${i}.pdf`, 'application/pdf');
  const doc = (i: number) => file(`memo-${i}.doc`, 'application/msword');
  const docx = file(
    'memo.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  const image: ExtraData = {
    type: 'image',
    name: 'a.png',
    source: { type: 's3', mediaType: 'image/png', data: 's3://bucket/a.png' },
  };

  // Claude 4 and later and Nova: earlier PDFs do not count (#1921)
  it('leaves earlier PDFs out when the model sets pdfUncounted', () => {
    const extraData = [pdf(1), pdf(2), pdf(3), pdf(4), pdf(5), pdf(6), doc(1)];
    expect(countPreviousDocuments(extraData, true)).toBe(1);
  });

  // Other models count earlier PDFs as documents (#1685)
  it('counts earlier PDFs when the model does not set pdfUncounted', () => {
    const extraData = [pdf(1), pdf(2), doc(1)];
    expect(countPreviousDocuments(extraData, false)).toBe(3);
  });

  // Word sent as text and images do not count (#1820)
  it('leaves out documents sent as text and images', () => {
    expect(countPreviousDocuments([docx, image, doc(1)], false)).toBe(1);
  });
});
