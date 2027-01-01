import React, { useCallback } from 'react';
import { BaseProps } from '../@types/common';
import { PiSpinnerGap } from 'react-icons/pi';

type Props = BaseProps & {
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  'aria-label'?: string;
  // For a button that turns something on and off, such as a favorite
  'aria-pressed'?: boolean;
};

const ButtonIcon: React.FC<Props> = (props) => {
  const onClick = useCallback(
    (e: { preventDefault: () => void }) => {
      e.preventDefault();
      props.onClick();
    },
    [props]
  );

  return (
    <button
      className={`${
        props.className ?? ''
      } flex items-center justify-center rounded-full p-1 text-xl hover:shadow ${
        props.disabled || props.loading ? 'opacity-30' : 'hover:brightness-75'
      }`}
      onClick={onClick}
      aria-label={props['aria-label']}
      aria-pressed={props['aria-pressed']}
      disabled={props.disabled}
      title={props.title}>
      {props.loading ? (
        <PiSpinnerGap className="animate-spin" />
      ) : (
        props.children
      )}
    </button>
  );
};

export default ButtonIcon;
