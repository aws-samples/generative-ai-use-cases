import React from 'react';
import { BaseProps } from '../@types/common';

type Props = BaseProps & {
  onSwitch: () => void;
  icon: React.ReactNode;
  isEnabled: boolean;
  'aria-label': string;
};

const ButtonToggle: React.FC<Props> = (props) => {
  return (
    <button
      className={`${
        props.className ?? ''
      } flex items-center justify-center rounded-xl border bg-white p-2 text-xl ${
        props.isEnabled
          ? 'text-aws-smile border-aws-smile'
          : 'border-gray-400 text-gray-400'
      }`}
      aria-label={props['aria-label']}
      aria-pressed={props.isEnabled}
      onClick={props.onSwitch}>
      {props.icon}
    </button>
  );
};

export default ButtonToggle;
