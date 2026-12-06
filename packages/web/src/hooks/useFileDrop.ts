import React, { useState } from 'react';

/**
 * Folders that take files dropped from the computer. `dropProps(folder)`
 * goes on the folder's element ('' is the top); `dropTarget` is the folder
 * under the pointer while files are dragged over.
 */
const useFileDrop = (onDrop: (files: File[], folder: string) => void) => {
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const dropProps = (folder: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      setDropTarget(folder);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (
        e.relatedTarget instanceof Node &&
        e.currentTarget.contains(e.relatedTarget)
      ) {
        return;
      }
      setDropTarget(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDropTarget(null);
      const dropped = Array.from(e.dataTransfer.files ?? []);
      if (dropped.length > 0) onDrop(dropped, folder);
    },
  });

  return { dropTarget, dropProps };
};

export default useFileDrop;
