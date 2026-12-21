import React from 'react';

/** A number at the top of a section of the admin page. */
const StatCard: React.FC<{ label: string; value: string; note?: string }> = (
  props
) => (
  <div className="rounded-lg border px-4 py-3">
    <div className="text-xs text-gray-500">{props.label}</div>
    <div className="mt-1 text-2xl font-semibold">{props.value}</div>
    {props.note && (
      <div className="mt-1 text-xs text-gray-500">{props.note}</div>
    )}
  </div>
);

export default StatCard;
