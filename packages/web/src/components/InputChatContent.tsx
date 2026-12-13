import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ButtonSend from './ButtonSend';
import ButtonToggle from './ButtonToggle';
import Textarea from './Textarea';
import ZoomUpImage from './ZoomUpImage';
import ZoomUpVideo from './ZoomUpVideo';
import useChat from '../hooks/useChat';
import { useLocation } from 'react-router-dom';
import Button from './Button';
import ButtonIcon from './ButtonIcon';
import {
  PiArrowsCounterClockwise,
  PiPaperclip,
  PiSpinnerGap,
  PiSlidersHorizontal,
  PiClockCountdownLight,
  PiAt,
  PiX,
} from 'react-icons/pi';
import {
  filterMentionCandidates,
  MentionCandidate,
  mentionQuery,
  removeMentionQuery,
} from '../utils/mention';
import useFiles from '../hooks/useFiles';
import FileCard from './FileCard';
import { FileLimit } from 'generative-ai-use-cases';
import { useTranslation } from 'react-i18next';
import useUserSetting from '../hooks/useUserSetting';
import { useShowVoiceInput, useVoiceInputInto } from '../hooks/useVoiceInput';
import { VoiceInputButton } from './VoiceInputButton';
import Tooltip from './Tooltip';
import {
  createPastedTextFile,
  shouldAttachPastedText,
} from '../utils/pastedText';

type Props = {
  content: string;
  disabled?: boolean;
  placeholder?: string;
  description?: string;
  fullWidth?: boolean;
  resetDisabled?: boolean;
  loading?: boolean;
  isEmpty?: boolean;
  onChangeContent: (content: string) => void;
  // Without onSend, the send button is hidden (e.g. an input that applies as you type)
  onSend?: () => void;
  sendIcon?: React.ReactNode;
  // When using it outside the bottom of the page, disable the margin bottom
  disableMarginBottom?: boolean;
  fileUpload?: boolean;
  fileLimit?: FileLimit;
  accept?: string[];
  canStop?: boolean;
  reasoning?: boolean;
  onReasoningSwitched?: () => void;
  reasoningEnabled?: boolean;
  /** Model selector in the input toolbar, reachable without scrolling up. */
  modelId?: string;
  onModelChange?: (modelId: string) => void;
  modelOptions?: { value: string; label: string }[];
  /** Microphone button that turns speech into text in the input. */
  voiceInput?: boolean;
  /**
   * Mentions: typing "@" (or pressing the @ button) lists the matching
   * candidates above the input. Choosing one calls onSelect (and removes the
   * typed "@..." from the input); the chosen one is shown above the input,
   * with the model it answers with, until it is cleared.
   */
  mention?: {
    candidates: MentionCandidate[];
    selected?: { label: string; model?: string } | null;
    onSelect: (candidate: MentionCandidate | null) => void;
  };
} & (
  | {
      hideReset?: false;
      onReset: () => void;
    }
  | {
      hideReset: true;
    }
) & {
    setting?: boolean;
    // Shown beside the settings button, so the current setting (e.g. the
    // reasoning effort) can be seen without opening it.
    settingLabel?: string;
    onSetting?: () => void;
  };

const InputChatContent: React.FC<Props> = (props) => {
  const { t, i18n } = useTranslation();
  const { settingSubmitCmdOrCtrlEnter } = useUserSetting();

  const voice = useVoiceInputInto(
    i18n.language,
    props.content,
    props.onChangeContent
  );
  const voiceInputOffered = useShowVoiceInput(voice);
  const showVoiceInput = !!props.voiceInput && voiceInputOffered;

  // "@" mentions
  const query = props.mention ? mentionQuery(props.content) : null;
  const mentionCandidates = useMemo(
    () =>
      props.mention && query !== null
        ? filterMentionCandidates(props.mention.candidates, query)
        : [],
    [props.mention, query]
  );
  // Esc closes the list until the text changes
  const [mentionDismissedAt, setMentionDismissedAt] = useState<string | null>(
    null
  );
  const [activeMention, setActiveMention] = useState(0);
  useEffect(() => {
    setActiveMention(0);
  }, [query]);
  const mentionOpen =
    mentionCandidates.length > 0 && mentionDismissedAt !== props.content;

  const chooseMention = useCallback(
    (candidate: MentionCandidate) => {
      props.onChangeContent(removeMentionQuery(props.content));
      props.mention?.onSelect(candidate);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.content, props.onChangeContent, props.mention]
  );

  const onMentionKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (!mentionOpen) return false;
      const count = mentionCandidates.length;
      if (e.key === 'ArrowDown') {
        setActiveMention((i) => (i + 1) % count);
      } else if (e.key === 'ArrowUp') {
        setActiveMention((i) => (i - 1 + count) % count);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        chooseMention(mentionCandidates[activeMention] ?? mentionCandidates[0]);
      } else if (e.key === 'Escape') {
        setMentionDismissedAt(props.content);
      } else {
        return false;
      }
      e.preventDefault();
      return true;
    },
    [
      mentionOpen,
      mentionCandidates,
      activeMention,
      chooseMention,
      props.content,
    ]
  );
  const { pathname } = useLocation();
  const { loading: chatLoading, isEmpty: chatIsEmpty } = useChat(pathname);
  const {
    uploadedFiles,
    uploadFiles,
    checkFiles,
    deleteUploadedFile,
    uploading,
    errorMessages,
  } = useFiles(pathname);

  // When the model is changed, etc., display the error message (do not automatically delete the file)
  useEffect(() => {
    if (props.fileLimit && props.accept) {
      checkFiles(props.fileLimit, props.accept);
    }
  }, [checkFiles, props.fileLimit, props.accept]);

  const onChangeFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && props.fileLimit && props.accept) {
      // Reflect the file and upload it
      uploadFiles(Array.from(files), props.fileLimit, props.accept);
    }
  };

  const deleteFile = useCallback(
    (fileId: string) => {
      if (props.fileLimit && props.accept) {
        deleteUploadedFile(fileId, props.fileLimit, props.accept);
      }
    },
    [deleteUploadedFile, props.fileLimit, props.accept]
  );
  const handlePaste = async (pasteEvent: React.ClipboardEvent) => {
    const fileList = pasteEvent.clipboardData.items || [];
    const files = Array.from(fileList)
      .filter((file) => file.kind === 'file')
      .map((file) => file.getAsFile() as File);
    if (files.length > 0 && props.fileLimit && props.accept) {
      // Upload the file
      uploadFiles(Array.from(files), props.fileLimit, props.accept);
      // Since the file name is also pasted when the file is pasted, stop the default behavior
      pasteEvent.preventDefault();
      return;
    }

    // Long text is attached as a text file so that the message stays small
    // enough to be saved in full
    const text = pasteEvent.clipboardData.getData('text/plain');
    if (props.fileLimit && shouldAttachPastedText(text, props.accept)) {
      uploadFiles(
        [createPastedTextFile(text)],
        props.fileLimit,
        props.accept ?? []
      );
      pasteEvent.preventDefault();
    }
    // Otherwise, keep the default behavior (paste text)
  };

  const loading = useMemo(() => {
    return props.loading === undefined ? chatLoading : props.loading;
  }, [chatLoading, props.loading]);

  const disabledSend = useMemo(() => {
    return (
      (!loading && props.content.trim() === '') ||
      props.disabled ||
      uploading ||
      errorMessages.length > 0
    );
  }, [props.content, props.disabled, uploading, errorMessages, loading]);

  return (
    <div
      className={`${
        props.fullWidth ? 'w-full' : 'w-11/12 md:w-10/12 lg:w-4/6 xl:w-3/6'
      }`}>
      {props.description && (
        <p className="m-2 whitespace-pre-wrap text-xs text-gray-500">
          {props.description}
        </p>
      )}
      <div
        className={`relative flex flex-col rounded-xl border border-black/10 bg-gray-100 shadow-[0_0_30px_1px] shadow-gray-400/40 ${
          props.disableMarginBottom
            ? ''
            : settingSubmitCmdOrCtrlEnter
              ? 'mb-2'
              : 'mb-7'
        }`}>
        {mentionOpen && (
          <ul
            role="listbox"
            aria-label={t('inputs.mention')}
            className="absolute bottom-full left-0 z-20 mb-1 max-h-64 w-72 overflow-y-auto rounded-lg border border-black/10 bg-white py-1 shadow-lg">
            {mentionCandidates.map((candidate, idx) => (
              <li
                key={candidate.id}
                role="option"
                aria-selected={idx === activeMention}
                className={`cursor-pointer px-3 py-1.5 text-sm ${
                  idx === activeMention ? 'bg-gray-100' : ''
                }`}
                // Before the textarea loses focus
                onMouseDown={(e) => {
                  e.preventDefault();
                  chooseMention(candidate);
                }}
                onMouseEnter={() => setActiveMention(idx)}>
                <div className="truncate">{candidate.label}</div>
                {candidate.tags && candidate.tags.length > 0 && (
                  <div className="text-xs text-gray-500">
                    {candidate.tags.join(' / ')}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex grow flex-col">
          {props.mention?.selected && (
            <div className="m-2 mb-0 flex">
              <span className="border-aws-smile flex items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-xs">
                {t('inputs.mention_to', {
                  name: props.mention.selected.label,
                })}
                {props.mention.selected.model && (
                  <span className="text-gray-500">
                    {props.mention.selected.model}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={t('inputs.mention_clear')}
                  title={t('inputs.mention_clear')}
                  onClick={() => props.mention?.onSelect(null)}>
                  <PiX />
                </button>
              </span>
            </div>
          )}
          {props.fileUpload && uploadedFiles.length > 0 && (
            <div className="flex flex-wrap gap-2 p-2">
              {uploadedFiles.map((uploadedFile, idx) => {
                if (uploadedFile.type === 'image') {
                  return (
                    <ZoomUpImage
                      key={idx}
                      src={uploadedFile.base64EncodedData}
                      loading={uploadedFile.uploading}
                      deleting={uploadedFile.deleting}
                      size="s"
                      error={uploadedFile.errorMessages.length > 0}
                      onDelete={() => {
                        deleteFile(uploadedFile.id ?? '');
                      }}
                    />
                  );
                } else if (uploadedFile.type === 'video') {
                  return (
                    <ZoomUpVideo
                      key={idx}
                      src={uploadedFile.base64EncodedData}
                      loading={uploadedFile.uploading}
                      deleting={uploadedFile.deleting}
                      size="s"
                      error={uploadedFile.errorMessages.length > 0}
                      onDelete={() => {
                        deleteFile(uploadedFile.id ?? '');
                      }}
                    />
                  );
                } else {
                  return (
                    <FileCard
                      key={idx}
                      filename={uploadedFile.name}
                      loading={uploadedFile.uploading}
                      deleting={uploadedFile.deleting}
                      size="s"
                      error={uploadedFile.errorMessages.length > 0}
                      onDelete={() => {
                        deleteFile(uploadedFile.id ?? '');
                      }}
                    />
                  );
                }
              })}
            </div>
          )}
          {showVoiceInput && voice.error && (
            <p className="m-2 text-sm text-red-500">
              {t(`inputs.voice_error_${voice.error}`)}
            </p>
          )}
          {errorMessages.length > 0 && (
            <div className="m-2 flex flex-wrap gap-2">
              {errorMessages.map((errorMessage, idx) => (
                <p key={idx} className="text-red-500">
                  {errorMessage}
                </p>
              ))}
            </div>
          )}
          <Textarea
            className={`scrollbar-thumb-gray-200 scrollbar-thin -mr-14 bg-transparent p-4`}
            placeholder={props.placeholder ?? t('common.enter_text')}
            noBorder
            notItem
            value={props.content}
            onChange={props.onChangeContent}
            onPaste={props.fileUpload ? handlePaste : undefined}
            onEnter={disabledSend ? undefined : props.onSend}
            onKeyDownFirst={props.mention ? onMentionKeyDown : undefined}
          />
        </div>
        <div className="m-2 flex justify-between gap-1">
          {/* min-w-0 lets the model selector shrink on narrow screens instead
              of pushing the send button out of the row. */}
          <div className="flex min-w-0 items-center gap-x-1">
            {props.fileUpload && (
              <Tooltip
                message={t('inputs.attachment')}
                position="center"
                topPosition="-top-16"
                nowrap>
                <div className="">
                  <label>
                    <input
                      hidden
                      onChange={onChangeFiles}
                      type="file"
                      accept={props.accept?.join(',')}
                      multiple
                      value={[]}
                    />
                    <div
                      className={`${uploading ? 'bg-gray-300' : 'cursor-pointer bg-white '} ${uploadedFiles.length > 0 ? 'text-aws-smile border-aws-smile' : 'border-gray-400 text-gray-400'} flex items-center justify-center rounded-xl border p-2 align-bottom text-xl`}>
                      {uploading ? (
                        <PiSpinnerGap className="animate-spin" />
                      ) : (
                        <PiPaperclip />
                      )}
                    </div>
                  </label>
                </div>
              </Tooltip>
            )}
            {props.mention && (
              <Tooltip
                message={t('inputs.mention')}
                position="center"
                topPosition="-top-16"
                nowrap>
                <button
                  type="button"
                  aria-label={t('inputs.mention')}
                  className="flex items-center justify-center rounded-xl border border-gray-400 bg-white p-2 align-bottom text-xl text-gray-400"
                  // Starts a mention, which lists the candidates
                  onClick={() =>
                    props.onChangeContent(
                      props.content === '' || /\s$/.test(props.content)
                        ? `${props.content}@`
                        : `${props.content} @`
                    )
                  }>
                  <PiAt />
                </button>
              </Tooltip>
            )}
            {props.reasoning && (
              <Tooltip
                message={t('inputs.reasoning')}
                position="center"
                topPosition="-top-16"
                nowrap>
                <ButtonToggle
                  onSwitch={props.onReasoningSwitched ?? (() => {})}
                  icon={<PiClockCountdownLight />}
                  isEnabled={!!props.reasoningEnabled}
                />
              </Tooltip>
            )}
            {props.modelId && props.onModelChange && props.modelOptions && (
              // A native select is as wide as its longest option. The hidden
              // span holds only the selected label, with the same padding,
              // border and font, so the box fits the current model; the
              // select is laid over it.
              <div className="relative min-w-0 max-w-[160px] sm:max-w-[240px]">
                <span
                  aria-hidden="true"
                  className="invisible block h-[38px] truncate whitespace-nowrap border pl-3 pr-8 text-xs leading-[36px]">
                  {props.modelOptions.find((o) => o.value === props.modelId)
                    ?.label ?? props.modelId}
                </span>
                <select
                  aria-label={t('inputs.model')}
                  title={t('inputs.model')}
                  // h-[38px] matches the attachment button (20px icon + p-2 +
                  // border). pr-8 leaves room for the caret that
                  // @tailwindcss/forms draws as a background image on the right.
                  className="absolute inset-0 h-[38px] w-full truncate rounded-xl border border-gray-400 bg-white py-0 pl-3 pr-8 text-xs text-gray-700 disabled:opacity-50"
                  // Switching models mid-response would change the model used
                  // for the rest of the turn and for the title.
                  disabled={loading}
                  value={props.modelId}
                  onChange={(e) => props.onModelChange!(e.target.value)}>
                  {props.modelOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="flex items-center gap-x-2">
            {showVoiceInput && (
              <VoiceInputButton voice={voice} disabled={loading} />
            )}
            {props.setting && (
              <Tooltip
                message={t('inputs.setting')}
                position="center"
                topPosition="-top-16"
                nowrap>
                <ButtonIcon
                  onClick={props.onSetting ?? (() => {})}
                  className="text-gray-500">
                  <PiSlidersHorizontal />
                  {props.settingLabel && (
                    <span className="ml-1 text-xs">{props.settingLabel}</span>
                  )}
                </ButtonIcon>
              </Tooltip>
            )}
            {props.onSend && (
              <ButtonSend
                className=""
                disabled={disabledSend}
                loading={loading || uploading}
                onClick={props.onSend}
                icon={props.sendIcon}
                canStop={props.canStop}
              />
            )}
          </div>
        </div>

        {!(props.isEmpty ?? chatIsEmpty) &&
          !props.resetDisabled &&
          !props.hideReset && (
            <Button
              className="absolute -top-14 right-0 p-2 text-sm"
              outlined
              disabled={loading}
              onClick={props.onReset}>
              <PiArrowsCounterClockwise className="mr-2" />
              {t('common.start_over')}
            </Button>
          )}
      </div>

      {/* Show keyboard shortcut hint when cmd/ctrl+enter setting is enabled */}
      {settingSubmitCmdOrCtrlEnter && (
        <div className="mb-2 text-right text-xs text-gray-500">
          {navigator.platform.toLowerCase().includes('mac')
            ? t('chat.hint_cmd_enter')
            : t('chat.hint_ctrl_enter')}
        </div>
      )}
    </div>
  );
};

export default InputChatContent;
