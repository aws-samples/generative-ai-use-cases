import React, { RefObject, useState } from 'react';

const KEY_STEP = 16;

type Props = {
  /** The section above the divider, whose height the divider sets */
  sectionRef: RefObject<HTMLElement>;
  height: number | null;
  /** A new height for the section, or null to give it back to the layout */
  onResize: (height: number | null) => void;
  label: string;
};

/**
 * A horizontal divider under a section: drag it, or focus it and press the
 * up and down arrows, to set the section's height. A double click resets it.
 */
const SectionDivider: React.FC<Props> = ({
  sectionRef,
  height,
  onResize,
  label,
}) => {
  const [dragging, setDragging] = useState(false);
  const top = () => sectionRef.current?.getBoundingClientRect().top ?? 0;
  const current = () => sectionRef.current?.getBoundingClientRect().height ?? 0;

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={height ?? undefined}
      tabIndex={0}
      title={label}
      className={`group flex h-2 flex-none cursor-row-resize touch-none items-center focus:outline-none ${
        dragging ? 'bg-white/30' : 'hover:bg-white/20'
      } focus-visible:bg-white/30`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!dragging || !sectionRef.current) return;
        if (e.buttons !== 1) {
          setDragging(false);
          return;
        }
        onResize(e.clientY - top());
      }}
      onPointerUp={(e) => {
        e.currentTarget.releasePointerCapture(e.pointerId);
        setDragging(false);
      }}
      onPointerCancel={() => setDragging(false)}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => onResize(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          onResize(current() - KEY_STEP);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          onResize(current() + KEY_STEP);
        }
      }}>
      <div className="w-full border-b" />
    </div>
  );
};

export default SectionDivider;
