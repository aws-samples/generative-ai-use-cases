import React from 'react';
import { TranscribeJob } from 'generative-ai-use-cases';
import { useTranslation } from 'react-i18next';
import { BaseProps } from '../../@types/common';
import Button from '../Button';
import ModalDialog from '../ModalDialog';

type Props = BaseProps & {
  isOpen: boolean;
  target?: TranscribeJob;
  onDelete: (job: TranscribeJob) => void;
  onClose: () => void;
};

// The transcript is deleted with the job and cannot be restored
const DialogConfirmDeleteTranscribeJob: React.FC<Props> = (props) => {
  const { t } = useTranslation();

  return (
    <ModalDialog {...props} title={t('chat.delete_confirmation')}>
      <div className="break-all">
        {t('transcribe.job_delete_confirmation', {
          fileName: props.target?.fileName,
        })}
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <Button outlined onClick={props.onClose} className="p-2">
          {t('common.cancel')}
        </Button>
        <Button
          onClick={() => {
            if (props.target) props.onDelete(props.target);
          }}
          className="bg-red-500 p-2 text-white">
          {t('common.delete')}
        </Button>
      </div>
    </ModalDialog>
  );
};

export default DialogConfirmDeleteTranscribeJob;
