import React, {
  useRef,
  useState,
  useCallback,
  useMemo,
  useEffect,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { PiTrash, PiX } from 'react-icons/pi';
import { TranscribeJob, Transcript } from 'generative-ai-use-cases';
import useUserSetting from '../../hooks/useUserSetting';
import useTranscribeLanguageLabels, {
  TranscribeAutoDetectLanguage,
} from '../../hooks/useTranscribeLanguageLabels';
import Button from '../Button';
import ButtonCopy from '../ButtonCopy';
import ButtonIcon from '../ButtonIcon';
import ButtonSendToUseCase from '../ButtonSendToUseCase';
import Select from '../Select';
import Switch from '../Switch';
import RangeSlider from '../RangeSlider';
import ExpandableField from '../ExpandableField';
import DialogConfirmDeleteTranscribeJob from './DialogConfirmDeleteTranscribeJob';
import Textarea from '../Textarea';
import useTranscribeJobs, {
  TranscribeResultExpiredError,
} from '../../hooks/useTranscribeJobs';

interface MeetingMinutesFileProps {
  /** Callback when transcript text changes */
  onTranscriptChange?: (text: string) => void;
}

const isFinished = (job: TranscribeJob) =>
  job.status === 'COMPLETED' || job.status === 'FAILED';

const MeetingMinutesFile: React.FC<MeetingMinutesFileProps> = ({
  onTranscriptChange,
}) => {
  const { t, i18n } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Transcription jobs, and uploading several files at once
  const { jobs, pending, addFiles, dismissPending, loadResult, deleteJob } =
    useTranscribeJobs();

  // Internal state management
  const [files, setFiles] = useState<File[]>([]);
  const [languageCode, setLanguageCode] = useState('auto');
  // Default to automatic language identification; the candidates are the
  // user's choice on the Settings page, shown under the selector.
  const { settingTranscribeLanguageOptions } = useUserSetting();
  const transcribeLanguageLabels = useTranscribeLanguageLabels();
  const [speakerLabel, setSpeakerLabel] = useState(false);
  const [maxSpeakers, setMaxSpeakers] = useState(4);
  const [speakers, setSpeakers] = useState('');
  // The job whose transcript is shown, and its transcript before names apply
  const [selectedJobName, setSelectedJobName] = useState<string | null>(null);
  const [selectedTranscripts, setSelectedTranscripts] = useState<
    Transcript[] | null
  >(null);
  const [loadingJobName, setLoadingJobName] = useState<string | null>(null);
  const [deletingJobNames, setDeletingJobNames] = useState<Set<string>>(
    () => new Set()
  );
  const [jobToDelete, setJobToDelete] = useState<TranscribeJob | undefined>();

  // Language options
  const languageOptions = useMemo(
    () => [
      { value: 'auto', label: t('meetingMinutes.language_auto') },
      { value: 'ja-JP', label: t('meetingMinutes.language_japanese') },
      { value: 'en-US', label: t('meetingMinutes.language_english') },
      { value: 'zh-CN', label: t('meetingMinutes.language_chinese') },
      { value: 'ko-KR', label: t('meetingMinutes.language_korean') },
      { value: 'th-TH', label: t('meetingMinutes.language_thai') },
      { value: 'vi-VN', label: t('meetingMinutes.language_vietnamese') },
    ],
    [t]
  );

  // Speaker mapping
  const speakerMapping = useMemo(() => {
    return Object.fromEntries(
      speakers.split(',').map((speaker, idx) => [`spk_${idx}`, speaker.trim()])
    );
  }, [speakers]);

  // Transcript text of the selected job, with speaker names applied
  const fileTranscriptText = useMemo(() => {
    if (!selectedTranscripts) return '';
    return selectedTranscripts
      .map((transcript) => {
        const label = transcript.speakerLabel
          ? `${speakerMapping[transcript.speakerLabel] || transcript.speakerLabel}: `
          : '';
        return `${label}${transcript.transcript}`;
      })
      .join('\n');
  }, [selectedTranscripts, speakerMapping]);

  useEffect(() => {
    onTranscriptChange?.(fileTranscriptText);
  }, [fileTranscriptText, onTranscriptChange]);

  const hasTranscriptText = fileTranscriptText.trim() !== '';

  // Handle file change
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFiles(Array.from(e.target.files ?? []));
  };

  // Start one job per selected file
  const onClickExec = useCallback(() => {
    if (files.length === 0) return;
    const targets = files;
    setFiles([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    addFiles(targets, {
      speakerLabel,
      maxSpeakers,
      languageCode: languageCode === 'auto' ? undefined : languageCode,
    });
  }, [files, addFiles, speakerLabel, maxSpeakers, languageCode]);

  const onClickShowResult = useCallback(
    async (job: TranscribeJob) => {
      setLoadingJobName(job.jobName);
      try {
        const result = await loadResult(job.jobName);
        setSelectedJobName(job.jobName);
        setSelectedTranscripts(result.transcripts ?? []);
      } catch (error) {
        console.error(error);
        toast.error(
          error instanceof TranscribeResultExpiredError
            ? t('transcribe.job_result_expired')
            : t('transcribe.job_result_error')
        );
      } finally {
        setLoadingJobName(null);
      }
    },
    [loadResult, t]
  );

  const onClickDelete = useCallback(
    async (job: TranscribeJob) => {
      setJobToDelete(undefined);
      // The entry stays in the list until the delete returns; a second click
      // in the meantime would send a second delete
      setDeletingJobNames((names) => new Set(names).add(job.jobName));
      try {
        await deleteJob(job.jobName);
        if (job.jobName === selectedJobName) {
          setSelectedJobName(null);
          setSelectedTranscripts(null);
        }
        toast.success(t('transcribe.job_deleted', { fileName: job.fileName }));
      } catch (error) {
        console.error(error);
        toast.error(t('transcribe.job_delete_error'));
      } finally {
        setDeletingJobNames((names) => {
          const next = new Set(names);
          next.delete(job.jobName);
          return next;
        });
      }
    },
    [deleteJob, selectedJobName, t]
  );

  // Clear function
  const onClickClear = useCallback(() => {
    setFiles([]);
    setSelectedJobName(null);
    setSelectedTranscripts(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const disableClearExec = files.length === 0 && !selectedTranscripts;

  return (
    <div>
      {/* File Upload Content */}
      <div className="mb-4">
        <div className="p-2">
          <input
            className="border-aws-font-color/20 block h-10 w-full cursor-pointer rounded-lg border
              text-sm text-gray-900 file:mr-4 file:cursor-pointer file:border-0 file:bg-gray-500
              file:px-4 file:py-2.5 file:text-white focus:outline-none"
            onChange={handleFileChange}
            aria-describedby="file_input_help"
            id="file_input"
            type="file"
            multiple
            accept=".mp3, .mp4, .wav, .flac, .ogg, .amr, .webm, .m4a"
            ref={fileInputRef}></input>
          <p className="ml-0.5 mt-1 text-xs text-gray-500" id="file_input_help">
            {t('transcribe.supported_files')}
          </p>
          <p className="ml-0.5 mt-1 text-xs text-gray-500">
            {t('transcribe.retention_notice')}
          </p>
        </div>
      </div>

      {/* Language Selection */}
      <div className="mb-4 px-2">
        <label className="mb-2 block font-bold">
          {t('meetingMinutes.language')}
        </label>
        <Select
          value={languageCode}
          onChange={setLanguageCode}
          options={languageOptions}
        />
        {languageCode === 'auto' && (
          <div className="mt-1 text-xs text-gray-500">
            {t('meetingMinutes.auto_detect_candidates', {
              languages: settingTranscribeLanguageOptions
                .map(
                  (code) =>
                    transcribeLanguageLabels[
                      code as TranscribeAutoDetectLanguage
                    ] ?? code
                )
                .join(', '),
            })}{' '}
            <Link to="/setting" className="underline">
              {t('meetingMinutes.auto_detect_change')}
            </Link>
          </div>
        )}
      </div>

      {/* Speaker Recognition Parameters */}
      <ExpandableField
        label={t('transcribe.detailed_parameters')}
        className="mb-4"
        notItem={true}>
        <div className="grid grid-cols-2 gap-2 pt-2">
          <Switch
            label={t('transcribe.speaker_recognition')}
            checked={speakerLabel}
            onSwitch={setSpeakerLabel}
          />
          {speakerLabel && (
            <RangeSlider
              className=""
              label={t('transcribe.max_speakers')}
              min={2}
              max={10}
              value={maxSpeakers}
              onChange={setMaxSpeakers}
              help={t('transcribe.max_speakers_help')}
            />
          )}
        </div>
        {speakerLabel && (
          <div className="mt-2">
            <Textarea
              placeholder={t('transcribe.speaker_names')}
              value={speakers}
              onChange={setSpeakers}
            />
          </div>
        )}
      </ExpandableField>

      {/* Action Buttons */}
      <div className="flex items-center justify-end gap-3">
        {files.length > 0 && (
          <span className="text-sm text-gray-500">
            {t('transcribe.selected_files', { count: files.length })}
          </span>
        )}
        <Button outlined disabled={disableClearExec} onClick={onClickClear}>
          {t('common.clear')}
        </Button>
        <Button disabled={files.length === 0} onClick={onClickExec}>
          {files.length > 1
            ? t('transcribe.start_bulk', { count: files.length })
            : t('meetingMinutes.speech_recognition')}
        </Button>
      </div>

      {/* Files being uploaded */}
      {pending.length > 0 && (
        <ul className="mt-4 flex max-h-40 flex-col gap-1 overflow-y-auto text-sm">
          {pending.map((item) => (
            <li
              key={item.id}
              className="border-aws-font-color/20 flex items-center justify-between gap-2 rounded border px-2 py-1">
              <span className="truncate">{item.fileName}</span>
              <span className="flex shrink-0 items-center gap-1">
                <span
                  title={item.message}
                  className={
                    item.state === 'error' ? 'text-red-600' : 'text-gray-500'
                  }>
                  {t(`transcribe.upload_${item.state}`)}
                </span>
                {item.state === 'error' && (
                  <ButtonIcon
                    title={t('common.clear')}
                    onClick={() => dismissPending(item.id)}>
                    <PiX />
                  </ButtonIcon>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* Job list */}
      <ExpandableField
        label={`${t('transcribe.job_list')} (${jobs.length})`}
        className="mt-6"
        notItem={true}
        defaultOpened={true}>
        {jobs.length === 0 ? (
          <p className="text-sm text-gray-500">{t('transcribe.job_no_jobs')}</p>
        ) : (
          // The list scrolls inside a fixed height, so many jobs do not push
          // the transcript off the screen
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto text-sm">
            {jobs.map((job) => (
              <li
                key={job.jobName}
                className={`flex items-center justify-between gap-2 rounded border px-2 py-1 ${
                  job.jobName === selectedJobName
                    ? 'border-aws-sky'
                    : 'border-aws-font-color/20'
                }`}>
                <div className="min-w-0">
                  <div className="truncate">{job.fileName}</div>
                  {job.expiresAt !== undefined && (
                    <div className="text-xs text-gray-500">
                      {t('transcribe.job_expires', {
                        date: new Date(job.expiresAt * 1000).toLocaleDateString(
                          i18n.resolvedLanguage
                        ),
                      })}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={
                      job.status === 'FAILED' ? 'text-red-600' : 'text-gray-500'
                    }>
                    {t(`transcribe.job_status_${job.status}`, job.status)}
                  </span>
                  {job.status === 'COMPLETED' && (
                    <Button
                      outlined
                      loading={loadingJobName === job.jobName}
                      onClick={() => onClickShowResult(job)}>
                      {t('transcribe.job_show_result')}
                    </Button>
                  )}
                  <ButtonIcon
                    title={t('transcribe.job_delete')}
                    // A running job would write its result after the delete
                    disabled={
                      !isFinished(job) || deletingJobNames.has(job.jobName)
                    }
                    onClick={() => setJobToDelete(job)}>
                    <PiTrash />
                  </ButtonIcon>
                </div>
              </li>
            ))}
          </ul>
        )}
      </ExpandableField>

      {/* Transcript Panel */}
      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <div className="font-bold">{t('meetingMinutes.transcript')}</div>
          {hasTranscriptText && (
            <div className="flex">
              <ButtonCopy
                text={fileTranscriptText}
                interUseCasesKey="transcript"></ButtonCopy>
              <ButtonSendToUseCase text={fileTranscriptText} />
            </div>
          )}
        </div>
        <textarea
          value={fileTranscriptText}
          placeholder={t('transcribe.result_placeholder')}
          rows={10}
          className="min-h-96 w-full resize-none rounded border border-black/30 p-1.5 outline-none"
          readOnly
        />
      </div>

      <DialogConfirmDeleteTranscribeJob
        isOpen={jobToDelete !== undefined}
        target={jobToDelete}
        onDelete={onClickDelete}
        onClose={() => setJobToDelete(undefined)}
      />
    </div>
  );
};

export default MeetingMinutesFile;
