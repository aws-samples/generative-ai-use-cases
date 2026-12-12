import {
  GetFileUploadSignedUrlRequest,
  StartTranscriptionRequest,
  StartTranscriptionResponse,
  GetTranscriptionResponse,
  UploadAudioRequest,
  GetFileUploadSignedUrlResponse,
  ListTranscribeJobsResponse,
} from 'generative-ai-use-cases';
import { TRANSCRIPTION_AUDIO_TAGGING } from '@generative-ai-use-cases/common';
import useHttp from './useHttp';
import axios from 'axios';

const useTranscribeApi = () => {
  const http = useHttp();
  return {
    getSignedUrl: (req: GetFileUploadSignedUrlRequest) => {
      return http.post<GetFileUploadSignedUrlResponse>('transcribe/url', req);
    },
    getTranscription: (
      jobName: string | null,
      status: string,
      setStatus: (status: string) => void
    ) => {
      return http.get<GetTranscriptionResponse>(
        jobName ? `transcribe/result/${jobName}` : null,
        {
          refreshInterval: status === 'COMPLETED' ? 0 : 2000,
          onSuccess: (data: GetTranscriptionResponse) => {
            setStatus(data.status);
          },
        }
      );
    },
    // Jobs of the user. Re-fetched while any job is still running.
    listJobs: () => {
      return http.get<ListTranscribeJobsResponse>('transcribe/jobs', {
        refreshInterval: (data?: ListTranscribeJobsResponse) =>
          data?.jobs.some(
            (job) => job.status !== 'COMPLETED' && job.status !== 'FAILED'
          )
            ? 5000
            : 0,
      });
    },
    getJobResult: async (
      jobName: string
    ): Promise<GetTranscriptionResponse> => {
      const res = await http.api.get<GetTranscriptionResponse>(
        `transcribe/result/${jobName}`
      );
      return res.data;
    },
    deleteJob: async (jobName: string): Promise<void> => {
      await http.delete(`transcribe/jobs/${jobName}`);
    },
    startTranscription: async (
      req: StartTranscriptionRequest
    ): Promise<StartTranscriptionResponse> => {
      const res = await http.post('transcribe/start', req);
      return res.data;
    },
    uploadAudio: (url: string, req: UploadAudioRequest) => {
      return axios({
        method: 'PUT',
        url: url,
        headers: {
          'Content-Type': 'audio/*',
          // Signed into the URL: the upload is refused without it
          'x-amz-tagging': TRANSCRIPTION_AUDIO_TAGGING,
        },
        data: req.file,
      });
    },
  };
};

export default useTranscribeApi;
