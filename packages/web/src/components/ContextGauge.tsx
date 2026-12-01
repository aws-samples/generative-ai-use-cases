import React from 'react';
import { useTranslation } from 'react-i18next';
import { ContextUsage } from '../utils/contextUsage';

type Props = {
  usage: ContextUsage | null;
  // Starts a new, empty chat. Without it, the warning has no button (the
  // chat's own "Start over" is there instead).
  onNewChat?: () => void;
};

const BAR_COLOR = {
  normal: 'bg-aws-sky',
  warning: 'bg-yellow-500',
  critical: 'bg-red-500',
};

// How much more the conversation can hold before the model's input limit (#1314)
const ContextGauge: React.FC<Props> = ({ usage, onNewChat }) => {
  const { t } = useTranslation();
  if (!usage) {
    return null;
  }
  const percent = Math.round(usage.remaining * 100);

  return (
    <div
      className="mb-1 flex max-w-sm flex-col items-center gap-1 rounded-lg border border-gray-200 bg-white/95 px-3 py-1 text-xs text-gray-600 shadow-sm"
      data-testid="context-gauge"
      data-level={usage.level}>
      <div
        className="flex items-center gap-2"
        title={t('chat.context_gauge_help')}>
        <span className="shrink-0">
          {t('chat.context_gauge_label', { percent })}
        </span>
        <div
          className="h-2 w-32 shrink-0 overflow-hidden rounded-full bg-gray-200"
          role="progressbar"
          aria-label={t('chat.context_gauge_label', { percent })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}>
          <div
            className={`h-full ${BAR_COLOR[usage.level]}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      {usage.level !== 'normal' && (
        <div
          role="status"
          className={`text-center ${
            usage.level === 'critical' ? 'text-red-600' : 'text-yellow-700'
          }`}>
          {usage.level === 'critical'
            ? t('chat.context_gauge_critical')
            : t('chat.context_gauge_warning')}
          {onNewChat && (
            <>
              {' '}
              <button type="button" className="underline" onClick={onNewChat}>
                {t('chat.context_gauge_new_chat')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ContextGauge;
