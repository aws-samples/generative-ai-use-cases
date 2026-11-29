import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import MyFileTree from '../../src/components/MyFileTree';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const file = (name: string) => ({
  name,
  size: 1,
  lastModified: '2026-11-29T00:00:00.000Z',
});

const createFolder = vi.fn(async () => {});
const upload = vi.fn(async () => {});
const download = vi.fn(async () => {});

vi.mock('../../src/hooks/useMyFiles', () => ({
  default: () => ({
    files: [file('project/sales.csv'), file('memo.txt')],
    isLoading: false,
    upload,
    download,
    remove: vi.fn(),
    createFolder,
    removeFolder: vi.fn(),
  }),
}));

describe('MyFileTree', () => {
  beforeEach(() => {
    createFolder.mockClear();
    download.mockClear();
    vi.spyOn(window, 'prompt').mockReturnValue('minutes');
  });

  it('makes a new folder in the clicked folder', async () => {
    render(<MyFileTree />);
    fireEvent.click(screen.getByText('project'));
    fireEvent.click(screen.getByTitle('myFiles.new_folder'));
    await waitFor(() =>
      expect(createFolder).toHaveBeenCalledWith('project/minutes')
    );
  });

  it('makes it next to the clicked file, and downloads only on a double click', async () => {
    render(<MyFileTree />);
    fireEvent.click(screen.getByText('project'));
    fireEvent.click(screen.getByText('sales.csv'));
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle('myFiles.new_folder'));
    await waitFor(() =>
      expect(createFolder).toHaveBeenCalledWith('project/minutes')
    );

    fireEvent.doubleClick(screen.getByText('memo.txt'));
    await waitFor(() => expect(download).toHaveBeenCalled());
  });

  it('makes it at the top when a file there is clicked', async () => {
    render(<MyFileTree />);
    fireEvent.click(screen.getByText('memo.txt'));
    fireEvent.click(screen.getByTitle('myFiles.new_folder'));
    await waitFor(() => expect(createFolder).toHaveBeenCalledWith('minutes'));
  });

  it('asks before replacing a file with the same name', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { container } = render(<MyFileTree />);
    const input = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'memo.txt')] },
    });
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(upload).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'memo.txt')] },
    });
    await waitFor(() => expect(upload).toHaveBeenCalled());
  });

  it('shows the download button on the selected file for touch screens', () => {
    render(<MyFileTree />);
    fireEvent.click(screen.getByText('memo.txt'));
    const button = screen.getAllByTitle('myFiles.download')[0];
    expect(button.className).not.toContain('invisible');
  });
});
