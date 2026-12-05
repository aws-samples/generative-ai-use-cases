import { useState } from 'react';

/**
 * A height the user sets by dragging, kept in localStorage under `key`.
 * Null is no height of its own (the layout decides). A set height stays at
 * least `min`, and leaves `minRest` of the window for what is below it.
 */
const useStoredHeight = (key: string, min: number, minRest: number) => {
  const [height, setHeightState] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      return saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });

  const setHeight = (next: number | null) => {
    const value =
      next === null
        ? null
        : Math.round(
            Math.min(Math.max(next, min), window.innerHeight - minRest)
          );
    setHeightState(value);
    try {
      if (value === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, String(value));
      }
    } catch {
      // The height is only a convenience
    }
  };

  return [height, setHeight] as const;
};

export default useStoredHeight;
