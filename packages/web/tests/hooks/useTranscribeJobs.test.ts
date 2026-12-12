import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = {
  listJobs: vi.fn(),
  getSignedUrl: vi.fn(),
  uploadAudio: vi.fn(),
  startTranscription: vi.fn(),
  getJobResult: vi.fn(),
  deleteJob: vi.fn(),
};
vi.mock('../../src/hooks/useTranscribeApi', () => ({ default: () => api }));
// The candidate languages come from localStorage, which the test does not need
vi.mock('../../src/utils/AudioUtils', () => ({
  getTranscribeLanguageOptions: () => ['ja-JP', 'en-US'],
}));

import useTranscribeJobs, {
  MAX_CONCURRENT_UPLOADS,
  MAX_RUNNING_JOBS,
  TranscribeResultExpiredError,
} from '../../src/hooks/useTranscribeJobs';

const options = { speakerLabel: false, maxSpeakers: 4 };
const mutate = vi.fn();

const file = (name: string) => new File(['x'], name, { type: 'audio/mpeg' });

beforeEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  mutate.mockResolvedValue(undefined);
  api.listJobs.mockReturnValue({ data: { jobs: [] }, mutate });
  api.getSignedUrl.mockImplementation(async ({ filename }) => ({
    data: `https://bucket.s3.amazonaws.com/u/${filename}?sig=1`,
  }));
  api.uploadAudio.mockResolvedValue({});
  api.startTranscription.mockResolvedValue({ jobName: 'job' });
});

describe('useTranscribeJobs addFiles', () => {
  it('uploads each file under its own name and starts one job per file', async () => {
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await result.current.addFiles([file('a.mp3'), file('b.wav')], {
        ...options,
        languageCode: 'ja-JP',
      });
    });

    expect(api.getSignedUrl).toHaveBeenCalledWith({
      filename: 'a.mp3',
      mediaFormat: 'mp3',
    });
    expect(api.startTranscription).toHaveBeenCalledTimes(2);
    expect(api.startTranscription).toHaveBeenCalledWith({
      // The signed URL without its query string
      audioUrl: 'https://bucket.s3.amazonaws.com/u/b.wav',
      speakerLabel: false,
      maxSpeakers: 4,
      languageCode: 'ja-JP',
      languageOptions: undefined,
      fileName: 'b.wav',
    });
    // Started files leave the pending list and the job list is refreshed
    expect(result.current.pending).toEqual([]);
    expect(mutate).toHaveBeenCalled();
  });

  it('sends the candidate languages only for automatic identification', async () => {
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await result.current.addFiles([file('a.mp3')], options);
    });

    expect(api.startTranscription).toHaveBeenCalledWith(
      expect.objectContaining({
        languageCode: undefined,
        languageOptions: ['ja-JP', 'en-US'],
      })
    );
  });

  it('never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    api.uploadAudio.mockImplementation(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return {};
    });
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await result.current.addFiles(
        Array.from({ length: 8 }, (_, i) => file(`f${i}.mp3`)),
        options
      );
    });

    expect(api.startTranscription).toHaveBeenCalledTimes(8);
    expect(peak).toBe(MAX_CONCURRENT_UPLOADS);
  });

  it('holds a file back, without uploading it, while 10 jobs are running', async () => {
    const running = Array.from({ length: MAX_RUNNING_JOBS }, (_, i) => ({
      jobName: `j${i}`,
      fileName: `${i}.mp3`,
      status: 'IN_PROGRESS',
    }));
    // The list keeps reporting 10 running jobs until a slot is made free
    let slotFree = false;
    api.listJobs.mockImplementation(() => ({
      data: { jobs: slotFree ? running.slice(1) : running },
      mutate,
    }));
    // SWR re-renders the hook when it re-fetches, which is how a waiting file
    // sees the new list
    let rerender: () => void = () => {};
    mutate.mockImplementation(async () => {
      slotFree = true;
      rerender();
    });
    const rendered = renderHook(() => useTranscribeJobs());
    rerender = rendered.rerender;
    const { result } = rendered;

    // Only setTimeout is faked: React's async `act` waits on setImmediate,
    // and faking that too would make `act` never finish
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    let done: Promise<void> | undefined;
    act(() => {
      done = result.current.addFiles([file('late.mp3')], options);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    // Nothing was uploaded or started while the slots were full
    expect(api.getSignedUrl).not.toHaveBeenCalled();
    expect(result.current.pending).toEqual([
      expect.objectContaining({ fileName: 'late.mp3', state: 'waiting' }),
    ]);

    // The waiting file re-fetches the list, which now shows a free slot. A
    // render started inside `act` is applied when that `act` ends, so the
    // wait is split in two: waiting for `done` in the same `act` as the
    // re-fetch would never finish
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
      await done;
    });
    vi.useRealTimers();
    expect(api.startTranscription).toHaveBeenCalledTimes(1);
  });

  it('keeps going when one file fails and shows the failure', async () => {
    api.uploadAudio.mockImplementation(async (_url, { file: f }) => {
      if (f.name === 'bad.mp3') throw new Error('network');
      return {};
    });
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await result.current.addFiles(
        [file('a.mp3'), file('bad.mp3'), file('c.mp3')],
        options
      );
    });

    expect(api.startTranscription).toHaveBeenCalledTimes(2);
    expect(result.current.pending).toEqual([
      expect.objectContaining({
        fileName: 'bad.mp3',
        state: 'error',
        message: 'network',
      }),
    ]);

    act(() => result.current.dismissPending(result.current.pending[0].id));
    await waitFor(() => expect(result.current.pending).toEqual([]));
  });
});

describe('useTranscribeJobs jobs', () => {
  it('exposes the listed jobs', () => {
    const job = { jobName: 'j1', fileName: 'a.mp3', status: 'COMPLETED' };
    api.listJobs.mockReturnValue({ data: { jobs: [job] }, mutate });

    const { result } = renderHook(() => useTranscribeJobs());

    expect(result.current.jobs).toEqual([job]);
  });

  it('reports an expired result and re-reads the list', async () => {
    const notFound = Object.assign(new Error('404'), {
      isAxiosError: true,
      response: { status: 404 },
    });
    api.getJobResult.mockRejectedValue(notFound);
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await expect(result.current.loadResult('j1')).rejects.toBeInstanceOf(
        TranscribeResultExpiredError
      );
    });

    // The API removed the entry, so the list is re-read to drop it
    expect(mutate).toHaveBeenCalled();
  });

  it('passes other errors on without re-reading the list', async () => {
    api.getJobResult.mockRejectedValue(new Error('network'));
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await expect(result.current.loadResult('j1')).rejects.toThrow('network');
    });

    expect(mutate).not.toHaveBeenCalled();
  });

  it('refreshes the list after a delete', async () => {
    api.deleteJob.mockResolvedValue(undefined);
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await result.current.deleteJob('j1');
    });

    expect(api.deleteJob).toHaveBeenCalledWith('j1');
    expect(mutate).toHaveBeenCalled();
  });

  it('treats a job that is already gone as deleted', async () => {
    api.deleteJob.mockRejectedValue(
      Object.assign(new Error('404'), {
        isAxiosError: true,
        response: { status: 404 },
      })
    );
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await result.current.deleteJob('j1');
    });

    expect(mutate).toHaveBeenCalled();
  });

  it('passes other delete failures on', async () => {
    api.deleteJob.mockRejectedValue(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409 },
      })
    );
    const { result } = renderHook(() => useTranscribeJobs());

    await act(async () => {
      await expect(result.current.deleteJob('j1')).rejects.toThrow('409');
    });
  });
});
