import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdditionalModelRequestFields } from 'generative-ai-use-cases';
import useChatPreferences, {
  sanitizeReasoningConfig,
} from './useChatPreferences';
import { MODELS } from './useModel';
import { effortLabel } from '../utils/reasoningEffort';

const DEFAULT_REASONING_BUDGET = 4096; // Claude 3.7 Sonnet recommended minimum value

/**
 * The "think deeply" setting of a chat input for the selected model: the
 * toggle, the effort (or budget) in the settings dialog, and what to send.
 * The chat and the agent screens share it, and the user's last choice (#923).
 * Give `inputProps` to InputChatContent, `dialogProps` to
 * ReasoningSettingDialog, and send `overrideModelParameters`.
 */
const useReasoningSetting = (modelId: string) => {
  const { setReasoningConfig: saveReasoningConfig } = useChatPreferences();
  // Start from the reasoning settings the user last chose (#923). The effect
  // below still adapts the type to the selected model's capabilities.
  const [overrideModelParameters, setOverrideModelParameters] =
    useState<AdditionalModelRequestFields>(() => ({
      reasoningConfig: {
        type: 'disabled',
        budgetTokens: DEFAULT_REASONING_BUDGET,
        ...sanitizeReasoningConfig(
          useChatPreferences.getState().reasoningConfig
        ),
      },
    }));

  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const flags = MODELS.getModelMetadata(modelId).flags;
  const reasoning = flags.reasoning ?? false;
  const adaptiveThinking = flags.adaptiveThinking ?? false;
  const adaptiveThinkingAlwaysOn = flags.adaptiveThinkingAlwaysOn ?? false;
  const xhighEffort = flags.xhighEffort ?? false;

  const reasoningEnabled = useMemo(() => {
    return (
      overrideModelParameters.reasoningConfig.type === 'enabled' ||
      overrideModelParameters.reasoningConfig.type === 'adaptive'
    );
  }, [overrideModelParameters]);

  // Whether reasoning was force-enabled by an always-on model while the
  // user had it disabled, so the disabled state can be restored later
  const reasoningForcedByAlwaysOn = useRef(false);

  // When model changes, update reasoning type if reasoning is already enabled.
  // For models whose adaptive thinking is always on (e.g. Claude Sonnet 5),
  // reasoning is force-enabled while the model is selected, and the user's
  // original disabled state is restored when switching away.
  useEffect(() => {
    // Wait for the model. Before it is set the flags are all false, and
    // normalizing against them would turn a restored 'xhigh' into 'high'.
    if (!modelId) return;
    setOverrideModelParameters((prev) => {
      const config = prev.reasoningConfig;
      const enabled = config.type === 'enabled' || config.type === 'adaptive';

      let newType = config.type;
      if (adaptiveThinkingAlwaysOn) {
        if (!enabled) {
          reasoningForcedByAlwaysOn.current = true;
        }
        newType = 'adaptive';
      } else if (reasoningForcedByAlwaysOn.current) {
        reasoningForcedByAlwaysOn.current = false;
        newType = 'disabled';
      } else if (enabled) {
        newType = adaptiveThinking ? 'adaptive' : 'enabled';
      }

      // A model without xhigh gets high. Back on a model with xhigh, the
      // user's saved xhigh comes back: the high was only this adjustment.
      const savedEffort = sanitizeReasoningConfig(
        useChatPreferences.getState().reasoningConfig
      ).effort;
      const newEffort =
        config.effort === 'xhigh' && !xhighEffort
          ? 'high'
          : config.effort === 'high' && xhighEffort && savedEffort === 'xhigh'
            ? 'xhigh'
            : config.effort;
      if (config.type === newType && config.effort === newEffort) {
        return prev;
      }
      return {
        ...prev,
        reasoningConfig: { ...config, type: newType, effort: newEffort },
      };
    });
  }, [modelId, adaptiveThinking, adaptiveThinkingAlwaysOn, xhighEffort]);

  // Apply a reasoning change the user made and remember it (#923). Only
  // explicit changes are saved; the per-model adjustments above are not, so
  // a value the user chose (e.g. 'xhigh') is not overwritten by a model that
  // cannot use it. When an always-on model forced reasoning on, the user's
  // own "disabled" is stored instead.
  const setAndRememberModelParameters = useCallback(
    (params: AdditionalModelRequestFields) => {
      setOverrideModelParameters(params);
      saveReasoningConfig(
        reasoningForcedByAlwaysOn.current
          ? { ...params.reasoningConfig, type: 'disabled' }
          : params.reasoningConfig
      );
    },
    [saveReasoningConfig]
  );

  const onReasoningSwitched = useCallback(() => {
    setAndRememberModelParameters({
      ...overrideModelParameters,
      reasoningConfig: {
        ...overrideModelParameters.reasoningConfig,
        type: reasoningEnabled
          ? 'disabled'
          : adaptiveThinking
            ? 'adaptive'
            : 'enabled',
      },
    });
  }, [
    reasoningEnabled,
    adaptiveThinking,
    overrideModelParameters,
    setAndRememberModelParameters,
  ]);

  // Shown beside the settings button while adaptive thinking is on
  const settingLabel =
    reasoning &&
    adaptiveThinking &&
    overrideModelParameters.reasoningConfig.type !== 'disabled'
      ? effortLabel(overrideModelParameters.reasoningConfig.effort)
      : undefined;

  return {
    overrideModelParameters,
    inputProps: {
      // The toggle: the model reasons, and not always
      reasoning: reasoning && !adaptiveThinkingAlwaysOn,
      onReasoningSwitched,
      reasoningEnabled,
      // The settings button is only used with reasoning
      setting: reasoning,
      settingLabel,
      onSetting: () => setIsDialogOpen(true),
    },
    dialogProps: {
      isOpen: isDialogOpen,
      modelId,
      modelParameters: overrideModelParameters,
      onChange: setAndRememberModelParameters,
      onClose: () => setIsDialogOpen(false),
    },
  };
};

export default useReasoningSetting;
