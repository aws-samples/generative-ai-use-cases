import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  PiPaperPlaneRightFill,
  PiSpinnerGap,
  PiStopFill,
} from 'react-icons/pi';
import { BaseProps } from '../@types/common';

type Props = BaseProps & {
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  canStop?: boolean;
  'aria-label'?: string;
};

const ButtonSend: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const label = props.loading
    ? props.canStop
      ? t('inputs.stop')
      : t('common.loading')
    : (props['aria-label'] ?? t('inputs.send'));

  return (
    <button
      aria-label={label}
      className={`${
        props.className ?? ''
      } flex items-center justify-center rounded-xl p-2 text-xl text-white ${
        props.disabled ? 'bg-gray-300' : 'bg-aws-smile'
      }`}
      onClick={props.onClick}
      disabled={props.disabled}>
      {props.loading ? (
        <>
          {props.canStop ? (
            <PiStopFill />
          ) : (
            <PiSpinnerGap className="animate-spin" />
          )}
        </>
      ) : (
        <>{props.icon ? <>{props.icon}</> : <PiPaperPlaneRightFill />}</>
      )}
    </button>
  );
};

export default ButtonSend;
