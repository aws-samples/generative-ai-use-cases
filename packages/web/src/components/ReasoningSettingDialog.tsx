import React from 'react';
import { useTranslation } from 'react-i18next';
import { AdditionalModelRequestFields } from 'generative-ai-use-cases';
import ModalDialog from './ModalDialog';
import ModelParameters from './ModelParameters';
import Button from './Button';
import { MODELS } from '../hooks/useModel';

type Props = {
  isOpen: boolean;
  modelId: string;
  modelParameters: AdditionalModelRequestFields;
  onChange: (params: AdditionalModelRequestFields) => void;
  onClose: () => void;
};

/** The advanced options (the reasoning effort) of the chat and agent screens. */
const ReasoningSettingDialog: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  return (
    <ModalDialog
      isOpen={props.isOpen}
      onClose={props.onClose}
      title={t('chat.advanced_options')}>
      <ModelParameters
        modelFeatureFlags={MODELS.getModelMetadata(props.modelId).flags}
        overrideModelParameters={props.modelParameters}
        setOverrideModelParameters={props.onChange}
      />
      <div className="mt-4 flex justify-end">
        <Button onClick={props.onClose}>{t('chat.settings')}</Button>
      </div>
    </ModalDialog>
  );
};

export default ReasoningSettingDialog;
