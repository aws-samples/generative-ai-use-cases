import { Request, Response } from 'express';
import { ListTranscribeJobsResponse } from 'generative-ai-use-cases';
import { requireUserSub, sendJson } from './utils/http';
import { listTranscribeJobsRefreshed } from './meetingMinutes/transcribeJobs';

export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const jobs = await listTranscribeJobsRefreshed(requireUserSub(request));
  const body: ListTranscribeJobsResponse = { jobs };
  return sendJson(response, 200, body);
};
