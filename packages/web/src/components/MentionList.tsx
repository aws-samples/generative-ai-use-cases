import React from 'react';
import { useTranslation } from 'react-i18next';
import useMention from '../hooks/useMention';

type Props = {
  mention: ReturnType<typeof useMention>;
};

/** The candidates of the mention being typed, above the input. */
const MentionList: React.FC<Props> = ({ mention }) => {
  const { t } = useTranslation();
  if (!mention.isOpen) return null;
  return (
    <ul
      role="listbox"
      aria-label={t('inputs.mention')}
      className="absolute bottom-full left-0 z-20 mb-1 max-h-64 w-72 overflow-y-auto rounded-lg border border-black/10 bg-white py-1 shadow-lg">
      {mention.candidates.map((candidate, idx) => (
        <li
          key={candidate.id}
          role="option"
          aria-selected={idx === mention.activeIndex}
          className={`cursor-pointer px-3 py-1.5 text-sm ${
            idx === mention.activeIndex ? 'bg-gray-100' : ''
          }`}
          // Before the textarea loses focus
          onMouseDown={(e) => {
            e.preventDefault();
            mention.choose(candidate);
          }}
          onMouseEnter={() => mention.setActiveIndex(idx)}>
          <div className="truncate">{candidate.label}</div>
          {candidate.tags && candidate.tags.length > 0 && (
            <div className="text-xs text-gray-500">
              {candidate.tags.join(' / ')}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
};

export default MentionList;
