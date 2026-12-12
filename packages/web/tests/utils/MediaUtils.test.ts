import { describe, expect, it } from 'vitest';
import { FileLimit } from 'generative-ai-use-cases';
import { modelMetadata } from '@generative-ai-use-cases/common';
import {
  AcceptedDotExtensions,
  countsPdfsAsDocuments,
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
    expect(fileLimitForModel(base, modelId, undefined)).toBe(base);
  });

  // Accepted an 18.74 MB PDF and rejected an 18.76 MB one: 25 MB as base64 (#1922)
  it.each([
    'us.amazon.nova-pro-v1:0',
    'us.amazon.nova-lite-v1:0',
    'global.amazon.nova-2-lite-v1:0',
  ])('keeps the Nova PDF limit under 25 MB of base64 for %s', (modelId) => {
    const { maxPdfFileSizeMB } = fileLimitForModel(base, modelId, undefined);
    expect(maxPdfFileSizeMB).toBe(18.7);
    expect(Math.ceil(((maxPdfFileSizeMB ?? 0) * 1e6) / 3) * 4).toBeLessThan(
      25e6
    );
  });

  it('keeps a base without a larger PDF limit unchanged for Nova', () => {
    const withoutPdfLimit = { ...base, maxPdfFileSizeMB: undefined };
    expect(
      fileLimitForModel(withoutPdfLimit, 'us.amazon.nova-pro-v1:0', undefined)
    ).toBe(withoutPdfLimit);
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
    expect(
      fileLimitForModel(base, modelId, undefined).maxPdfFileSizeMB
    ).toBeUndefined();
  });

  // Claude 3.x: only Claude 4 and later read larger PDFs
  it.each([
    'us.anthropic.claude-3-7-sonnet-20250219-v1:0',
    'us.anthropic.claude-3-5-haiku-20241022-v1:0',
    'anthropic.claude-3-haiku-20240307-v1:0',
  ])('limits PDFs like other documents for %s', (modelId) => {
    expect(
      fileLimitForModel(base, modelId, undefined).maxPdfFileSizeMB
    ).toBeUndefined();
  });

  it('applies the model image count limit', () => {
    expect(
      fileLimitForModel(base, 'us.meta.llama4-scout-17b-instruct-v1:0', 8)
    ).toEqual({ ...base, maxImageFileCount: 8, maxPdfFileSizeMB: undefined });
    expect(
      fileLimitForModel(base, 'global.anthropic.claude-opus-5-5', 20)
    ).toBe(base);
  });

  it('never raises the image count above the base limit', () => {
    const fiveImages = { ...base, maxImageFileCount: 5 };
    expect(
      fileLimitForModel(fiveImages, 'us.meta.llama4-scout-17b-instruct-v1:0', 8)
        .maxImageFileCount
    ).toBe(5);
  });
});

describe('countsPdfsAsDocuments (#1921)', () => {
  // 6 PDFs in one request were accepted through the Converse API
  it.each([
    'global.anthropic.claude-opus-5-5',
    'global.anthropic.claude-sonnet-5-5',
    'global.anthropic.claude-haiku-5-5',
    'global.anthropic.claude-haiku-4-5-20251001-v1:0',
    'us.amazon.nova-pro-v1:0',
    'global.amazon.nova-2-lite-v1:0',
  ])('leaves PDFs out of the count for %s', (modelId) => {
    expect(countsPdfsAsDocuments(modelId)).toBe(false);
  });

  // Rejected 6 PDFs: "You can't include more than 5 documents in a request."
  it.each([
    'us.meta.llama4-maverick-17b-instruct-v1:0',
    'us.meta.llama3-3-70b-instruct-v1:0',
    'mistral.mistral-large-2402-v1:0',
    'us.deepseek.r1-v1:0',
    'us.writer.palmyra-x5-v1:0',
  ])('counts PDFs for %s', (modelId) => {
    expect(countsPdfsAsDocuments(modelId)).toBe(true);
  });

  // Not measured: Claude 3.x is counted as before
  it('counts PDFs for Claude 3.x', () => {
    expect(
      countsPdfsAsDocuments('us.anthropic.claude-3-7-sonnet-20250219-v1:0')
    ).toBe(true);
  });

  // A model ID GenU does not know (e.g. a custom inference profile)
  it('counts PDFs for an unknown model', () => {
    expect(countsPdfsAsDocuments('custom.unknown-model')).toBe(true);
  });

  // The flag lives in model.ts. Claude 4 and later and Nova are the measured
  // families; a new entry of either family must set it, and no other model
  // may set it without being measured first.
  it('sets pdfUncounted on every Claude 4+ and Nova document model', () => {
    const measuredFamily = /\banthropic\.claude-(?!3-)|\bamazon\.nova-/;
    const mismatched = Object.entries(modelMetadata)
      .filter(([, metadata]) => metadata.flags.doc)
      .filter(
        ([modelId, metadata]) =>
          measuredFamily.test(modelId) !== !!metadata.flags.pdfUncounted
      )
      .map(([modelId]) => modelId);
    expect(mismatched).toEqual([]);
  });
});
