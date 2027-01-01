import React from 'react';
import { useTranslation } from 'react-i18next';
import { PiArrowLeft } from 'react-icons/pi';
import ButtonIcon from './ButtonIcon';

type Props = {
  onClick: () => void;
};

// A back button that stays at the top left of the page while a long
// conversation scrolls, where the page header would have taken it away.
// On a narrow screen it sits below the menu bar, and on a wide one next to
// the sidebar, whatever width the user gave it.
const FloatingBackButton: React.FC<Props> = ({ onClick }) => {
  const { t } = useTranslation();

  return (
    <div className="fixed left-3 top-14 z-10 rounded-full bg-white/90 shadow lg:left-[calc(var(--sidebar-w,16rem)+0.75rem)] lg:top-4 print:hidden">
      <ButtonIcon onClick={onClick} title={t('common.back')}>
        <PiArrowLeft />
      </ButtonIcon>
    </div>
  );
};

export default FloatingBackButton;
