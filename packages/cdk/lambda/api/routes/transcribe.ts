import { Router } from 'express';
import {
  createAudioUploadUrl,
  deleteTranscriptionJob,
  getTranscriptionResult,
  listTranscriptionJobs,
  startTranscriptionJob,
} from '../../transcribeJobs';
import { handler as transcribeAudioHandler } from '../../transcribeAudio';
import { route } from '../../utils/http';

export const router = Router();

router.post('/start', route(startTranscriptionJob));
router.post('/url', route(createAudioUploadUrl));
router.get('/jobs', route(listTranscriptionJobs));
router.delete('/jobs/:jobName', route(deleteTranscriptionJob));
router.get('/result/:jobName', route(getTranscriptionResult));
router.post('/audio', route(transcribeAudioHandler));
