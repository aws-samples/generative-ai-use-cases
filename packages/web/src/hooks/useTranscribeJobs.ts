import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { GetTranscriptionResponse } from 'generative-ai-use-cases';
import useTranscribeApi from './useTranscribeApi';
import { getTranscribeLanguageOptions } from '../utils/AudioUtils';

// The result of a job is no longer kept (it expired or was deleted)
export class TranscribeResultExpiredError extends Error {
  constructor() {
    super('The transcription result is no longer available');
    this.name = 'TranscribeResultExpiredError';
  }
}

// Files uploaded and started at the same time
export const MAX_CONCURRENT_UPLOADS = 3;

// Jobs a user may have running at once. The API refuses more than this
// (`MAX_IN_FLIGHT_JOBS` in the API handler), so a larger selection waits for a
// free slot here instead of failing file by file.
export const MAX_RUNNING_JOBS = 10;

// How often a waiting file looks for a free slot
const SLOT_POLL_MS = 3000;

const isRunning = (status: string) =>
  status !== 'COMPLETED' && status !== 'FAILED';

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
  // The latest count of running jobs, read by files waiting for a slot
  const runningRef = useRef(0);
  runningRef.current = (data?.jobs ?? []).filter((job) =>
    isRunning(job.status)
  ).length;
  // Files that started uploading and have no entry in the list yet
  const startingRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
          // Wait for a free slot before uploading, so a refused file does not
          // leave its audio in the bucket
          while (
            mountedRef.current &&
            runningRef.current + startingRef.current >= MAX_RUNNING_JOBS
          ) {
            await new Promise((resolve) => setTimeout(resolve, SLOT_POLL_MS));
            await mutate();
          }
          if (!mountedRef.current) return;

          updatePending(item.id, { state: 'uploading' });
          startingRef.current++;
          try {
            await startOne(item.file, options);
            setPending((current) => current.filter((p) => p.id !== item.id));
            await mutate();
          } catch (error) {
            updatePending(item.id, {
              state: 'error',
              message: error instanceof Error ? error.message : String(error),
            });
          } finally {
            startingRef.current--;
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
    async (jobName: string): Promise<GetTranscriptionResponse> => {
      try {
        return await api.getJobResult(jobName);
      } catch (error) {
        // The API removed the entry of a result that is gone, so the list
        // is re-read to drop it
        if (axios.isAxiosError(error) && error.response?.status === 404) {
          await mutate();
          throw new TranscribeResultExpiredError();
        }
        throw error;
      }
    },
    [api, mutate]
  );

  const deleteJob = useCallback(
    async (jobName: string) => {
      try {
        await api.deleteJob(jobName);
      } catch (error) {
        // Already gone, for example deleted by an earlier click: the goal of
        // the request is met
        if (!(axios.isAxiosError(error) && error.response?.status === 404)) {
          throw error;
        }
      }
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
