import React from 'react';
import { useTranslation } from 'react-i18next';
import { PiMicrophone, PiSpinnerGap, PiStopFill } from 'react-icons/pi';
import ButtonIcon from './ButtonIcon';
import Tooltip from './Tooltip';
import {
  VoiceInput,
  useShowVoiceInput,
  useVoiceInputInto,
} from '../hooks/useVoiceInput';

type ButtonProps = {
  voice: VoiceInput;
  disabled?: boolean;
};

/** Starts the recording, and stops it to turn the speech into text */
export const VoiceInputButton: React.FC<ButtonProps> = ({
  voice,
  disabled,
}) => {
  const { t } = useTranslation();
  const label =
    voice.status === 'recording'
      ? t('inputs.voice_stop')
      : t('inputs.voice_input');
  return (
    <Tooltip message={label} position="center" topPosition="-top-16" nowrap>
      <ButtonIcon
        aria-label={label}
        onClick={voice.toggle}
        disabled={voice.status === 'transcribing' || disabled}
        className={
          voice.status === 'recording'
            ? 'animate-pulse text-red-500'
            : 'text-gray-500'
        }>
        {voice.status === 'transcribing' ? (
          <PiSpinnerGap className="animate-spin" />
        ) : voice.status === 'recording' ? (
          <PiStopFill />
        ) : (
          <PiMicrophone />
        )}
      </ButtonIcon>
    </Tooltip>
  );
};

type FieldProps = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
};

type FrameProps = Omit<FieldProps, 'className'> & {
  /** The field, told whether the button sits over its bottom right corner */
  children: (withButton: boolean) => React.ReactNode;
};

/**
 * A field without a label: the microphone button sits in the bottom right
 * corner of the field itself, so it is clear which field it fills
 */
export const VoiceInputFrame: React.FC<FrameProps> = (props) => {
  const { t, i18n } = useTranslation();
  const voice = useVoiceInputInto(i18n.language, props.value, props.onChange);
  const show = useShowVoiceInput(voice);
  if (!show) {
    return <>{props.children(false)}</>;
  }
  return (
    <>
      <div className="relative">
        {props.children(true)}
        <div className="absolute bottom-1.5 right-1">
          <VoiceInputButton voice={voice} disabled={props.disabled} />
        </div>
      </div>
      {voice.error && (
        <p className="-mt-0.5 text-right text-xs text-red-500">
          {t(`inputs.voice_error_${voice.error}`)}
        </p>
      )}
    </>
  );
};

/** The microphone button of a text field, adding the speech to its text */
export const VoiceInputField: React.FC<FieldProps> = (props) => {
  const { t, i18n } = useTranslation();
  const voice = useVoiceInputInto(i18n.language, props.value, props.onChange);
  if (!useShowVoiceInput(voice)) {
    return null;
  }
  return (
    <div
      className={`${props.className ?? ''} flex items-center justify-end gap-2`}>
      {voice.error && (
        <p className="text-xs text-red-500">
          {t(`inputs.voice_error_${voice.error}`)}
        </p>
      )}
      <VoiceInputButton voice={voice} disabled={props.disabled} />
    </div>
  );
};
