import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconType } from 'react-icons';
import {
  PiBookOpenText,
  PiBracketsCurly,
  PiChatCircleText,
  PiClock,
  PiCode,
  PiFileText,
  PiListChecks,
  PiMagnifyingGlass,
  PiUsersThree,
  PiWrench,
} from 'react-icons/pi';
import Markdown from './Markdown';
import {
  TraceItem,
  detailLink,
  isQuietStep,
  stepLabel,
} from '../utils/traceSteps';

// What each kind of step looks like; the rest use the wrench
const STEP_ICONS: Record<string, IconType> = {
  web_search: PiMagnifyingGlass,
  read_page: PiFileText,
  search_aws_docs: PiBookOpenText,
  read_aws_docs: PiBookOpenText,
  run_code: PiCode,
  subagent: PiUsersThree,
  update_plan: PiListChecks,
  current_time: PiClock,
};

/** The line that joins a step to the next one */
const Connector: React.FC<{ top: string }> = ({ top }) => (
  <span
    aria-hidden="true"
    className={`absolute bottom-0 left-[13px] ${top} w-0.5 bg-gray-300`}
  />
);

/** What the step worked on: a link for a web address, quoted text otherwise */
const StepDetail: React.FC<{ detail: string }> = ({ detail }) => {
  const { t } = useTranslation();
  const link = detailLink(detail);
  if (link) {
    return (
      <a
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        title={link.href}
        className="text-aws-sky ml-2 underline">
        {link.host}
      </a>
    );
  }
  return (
    <span className="ml-2 break-words text-gray-700" title={detail}>
      {t('trace_step.quoted', { text: detail })}
    </span>
  );
};

type StepProps = {
  item: Extract<TraceItem, { kind: 'step' }>;
  // The step the agent is on: the last one, while the answer is not being
  // written yet. Tools run after their input has arrived, so a closed
  // input does not mean the step is done
  running: boolean;
  last: boolean;
};

const Step: React.FC<StepProps> = ({ item, running, last }) => {
  const { t } = useTranslation();
  const [inputOpen, setInputOpen] = useState(false);
  const { key, label, detail } = stepLabel(t, item);

  if (isQuietStep(item)) {
    return (
      <li className="relative flex gap-3 pb-3">
        {!last && <Connector top="top-5" />}
        <span className="flex w-7 shrink-0 justify-center pt-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-full bg-gray-300"
          />
        </span>
        <span className="text-xs text-gray-500">{label}</span>
      </li>
    );
  }

  const Icon = STEP_ICONS[key] ?? PiWrench;
  return (
    <li className="relative flex gap-3 pb-3">
      {!last && <Connector top="top-8" />}
      <span
        aria-hidden="true"
        className={`relative flex size-7 shrink-0 items-center justify-center rounded-full ${
          running
            ? 'border-2 border-orange-500 bg-orange-50 text-orange-700'
            : item.closed
              ? 'border border-sky-200 bg-white text-sky-700'
              : 'border border-gray-200 bg-white text-gray-400'
        }`}>
        <Icon className="size-4" />
        {item.closed && !running && (
          <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-green-600" />
        )}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-sm leading-relaxed">
            <span className="font-semibold">{label}</span>
            {detail && <StepDetail detail={detail} />}
            {running && (
              <span className="ml-2 text-xs text-orange-700">
                {t('trace_step.running')}
              </span>
            )}
          </div>
          {item.input && (
            <button
              type="button"
              aria-label={t('trace_step.input')}
              title={t('trace_step.input')}
              aria-expanded={inputOpen}
              onClick={() => setInputOpen(!inputOpen)}
              className="flex h-6 shrink-0 items-center rounded border border-gray-200 bg-white px-2 text-gray-500 hover:bg-gray-50">
              <PiBracketsCurly aria-hidden="true" className="size-3.5" />
            </button>
          )}
        </div>
        {inputOpen && (
          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded bg-gray-100 p-2 text-xs">
            {item.input}
          </pre>
        )}
      </div>
    </li>
  );
};

type Props = {
  items: TraceItem[];
  loading?: boolean;
  // Whether the answer itself is being written, after the steps
  answering?: boolean;
  // Keeps the ids of the notes' Markdown apart from other messages
  prefix?: string;
};

const TraceSteps: React.FC<Props> = ({ items, loading, answering, prefix }) => (
  <ol className="relative mt-3">
    {items.map((item, idx) => {
      const last = idx === items.length - 1;
      if (item.kind === 'note') {
        return (
          <li key={idx} className="relative flex gap-3 pb-3">
            {!last && <Connector top="top-0" />}
            <span className="w-7 shrink-0" />
            <div className="flex min-w-0 flex-1 items-start gap-2 rounded-lg bg-gray-50 px-3 py-1.5 text-gray-600">
              <PiChatCircleText
                aria-hidden="true"
                className="mt-1.5 size-3.5 shrink-0 text-gray-400"
              />
              {/* Notes are written in Markdown, like the answer. The wrapper
                  keeps a wide code block inside the note, scrolling sideways */}
              <div className="min-w-0 flex-1">
                <Markdown
                  className="prose-sm text-gray-600"
                  prefix={`${prefix ?? 'trace'}-note-${idx}`}
                  generating={!!loading && last}>
                  {item.text}
                </Markdown>
              </div>
            </div>
          </li>
        );
      }
      return (
        <Step
          key={idx}
          item={item}
          running={!!loading && !answering && last}
          last={last}
        />
      );
    })}
  </ol>
);

export default TraceSteps;
