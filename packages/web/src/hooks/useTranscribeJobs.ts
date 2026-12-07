import { useCallback, useRef, useState } from 'react';
import { GetTranscriptionResponse } from 'generative-ai-use-cases';
import useTranscribeApi from './useTranscribeApi';
import { getTranscribeLanguageOptions } from '../utils/AudioUtils';

// Files uploaded and started at the same time
export const MAX_CONCURRENT_UPLOADS = 3;

export type TranscribeOptions = {
  speakerLabel: boolean;
  maxSpeakers: number;
  languageCode?: string;
};

// A file that has not become a job yet
export type PendingUpload = {
  id: string;
  fileName: string;
  state: 'waiting' | 'uploading' | 'error';
  message?: string;
};

// The user's transcription jobs, and uploading several files at once to
// start one job per file.
const useTranscribeJobs = () => {
  const api = useTranscribeApi();
  const { data, mutate } = api.listJobs();
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const nextId = useRef(0);

  const updatePending = useCallback(
    (id: string, patch: Partial<PendingUpload>) =>
      setPending((items) =>
        items.map((item) => (item.id === id ? { ...item, ...patch } : item))
      ),
    []
  );

  const startOne = useCallback(
    async (file: File, options: TranscribeOptions) => {
      const mediaFormat = file.name.split('.').pop() ?? '';
      const signedUrl = (
        await api.getSignedUrl({ filename: file.name, mediaFormat })
      ).data;
      // The audio URL is the signed URL without its query string
      const audioUrl = signedUrl.split(/[?#]/)[0];

      await api.uploadAudio(signedUrl, { file });
      await api.startTranscription({
        audioUrl,
        speakerLabel: options.speakerLabel,
        maxSpeakers: options.maxSpeakers,
        languageCode: options.languageCode,
        languageOptions: options.languageCode
          ? undefined
          : getTranscribeLanguageOptions(),
        fileName: file.name,
      });
    },
    [api]
  );

  // Uploads the files and starts a job for each, a few at a time
  const addFiles = useCallback(
    async (files: File[], options: TranscribeOptions) => {
      const items = files.map((file) => ({
        id: `upload-${nextId.current++}`,
        file,
      }));
      setPending((current) => [
        ...current,
        ...items.map(({ id, file }) => ({
          id,
          fileName: file.name,
          state: 'waiting' as const,
        })),
      ]);

      const queue = [...items];
      const worker = async () => {
        for (let item = queue.shift(); item; item = queue.shift()) {
          updatePending(item.id, { state: 'uploading' });
          try {
            await startOne(item.file, options);
            setPending((current) => current.filter((p) => p.id !== item.id));
            await mutate();
          } catch (error) {
            updatePending(item.id, {
              state: 'error',
              message: error instanceof Error ? error.message : String(error),
            });
          }
        }
      };
      await Promise.all(
        Array.from(
          { length: Math.min(MAX_CONCURRENT_UPLOADS, items.length) },
          worker
        )
      );
    },
    [startOne, updatePending, mutate]
  );

  const dismissPending = useCallback(
    (id: string) => setPending((items) => items.filter((p) => p.id !== id)),
    []
  );

  const loadResult = useCallback(
    (jobName: string): Promise<GetTranscriptionResponse> =>
      api.getJobResult(jobName),
    [api]
  );

  const deleteJob = useCallback(
    async (jobName: string) => {
      await api.deleteJob(jobName);
      await mutate();
    },
    [api, mutate]
  );

  return {
    jobs: data?.jobs ?? [],
    pending,
    addFiles,
    dismissPending,
    loadResult,
    deleteJob,
  };
};

export default useTranscribeJobs;
