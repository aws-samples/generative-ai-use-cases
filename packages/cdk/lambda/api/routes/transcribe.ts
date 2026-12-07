import { Router } from 'express';
import { handler as startTranscriptionHandler } from '../../startTranscription';
import { handler as getTranscriptionHandler } from '../../getTranscription';
import { handler as getAudioSignedUrlHandler } from '../../getTranscribeAudioUploadSignedUrl';
import { handler as listTranscribeJobsHandler } from '../../listTranscribeJobs';
import { handler as deleteTranscribeJobHandler } from '../../deleteTranscribeJob';
import { handler as transcribeAudioHandler } from '../../transcribeAudio';
import { route } from '../../utils/http';

export const router = Router();

router.post('/start', route(startTranscriptionHandler));
router.post('/url', route(getAudioSignedUrlHandler));
router.get('/jobs', route(listTranscribeJobsHandler));
router.delete('/jobs/:jobName', route(deleteTranscribeJobHandler));
router.get('/result/:jobName', route(getTranscriptionHandler));
router.post('/audio', route(transcribeAudioHandler));
