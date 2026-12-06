import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import MyFilePickerDialog from '../../src/components/MyFilePickerDialog';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const file = (name: string) => ({
  name,
  size: 1,
  lastModified: '2026-11-29T00:00:00.000Z',
});

const toFile = vi.fn(
  async (f: { name: string }) => new File(['x'], f.name.split('/').pop()!)
);

vi.mock('../../src/hooks/useMyFiles', () => ({
  default: () => ({
    files: [
      file('project/.keep'),
      file('project/sales.csv'),
      file('movie.mov'),
    ],
    isLoading: false,
    toFile,
  }),
}));

describe('MyFilePickerDialog', () => {
  it('attaches the chosen files and leaves out what the chat cannot take', async () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(
      <MyFilePickerDialog accept={['.csv']} onPick={onPick} onClose={onClose} />
    );

    // The folder marker is not listed; an unsupported file cannot be chosen
    expect(screen.queryByText('project/.keep')).toBeNull();
    // Listed by path: movie.mov, then project/sales.csv
    const [mov, csv] = screen.getAllByRole('checkbox') as HTMLInputElement[];
    expect(mov.disabled).toBe(true);

    fireEvent.click(csv);
    fireEvent.click(screen.getByText('myFiles.pick_attach'));
    await waitFor(() => expect(onPick).toHaveBeenCalled());
    expect(onPick.mock.calls[0][0].map((f: File) => f.name)).toEqual([
      'sales.csv',
    ]);
    expect(onClose).toHaveBeenCalled();
  });
});
