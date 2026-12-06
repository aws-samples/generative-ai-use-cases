import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import ChatListItem from '../../src/components/ChatListItem';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'ja', resolvedLanguage: 'ja' },
  }),
}));

const now = `${Date.now()}`;
const chat = {
  id: 'user#u-1',
  createdDate: now,
  updatedDate: now,
  chatId: 'chat#a',
  usecase: '/chat',
  title: 'Plan',
};

const Location = () => <div data-testid="path">{useLocation().pathname}</div>;

const renderItem = (onPin = vi.fn()) => {
  render(
    <MemoryRouter initialEntries={['/']}>
      <ChatListItem
        active
        chat={chat}
        onDelete={vi.fn()}
        onUpdateTitle={vi.fn().mockResolvedValue(undefined)}
        onPin={onPin}
        highlightWords={[]}
      />
      <Routes>
        <Route path="*" element={<Location />} />
      </Routes>
    </MemoryRouter>
  );
  return onPin;
};

const openMenu = async () => {
  await act(async () => {
    fireEvent.click(screen.getByLabelText('chat.more_actions'));
  });
};

describe('ChatListItem menu', () => {
  it('puts pin, rename and delete behind one button', async () => {
    renderItem();
    // Only the menu button, not a button per action
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('menu')).toBeNull();

    await openMenu();
    const items = screen.getAllByRole('menuitem').map((e) => e.textContent);
    expect(items).toEqual(['chat.pin', 'chat.rename', 'common.delete']);
    // Opening the menu does not open the chat the item links to
    expect(screen.getByTestId('path').textContent).toBe('/');
  });

  it('pins the chat from the menu and closes it', async () => {
    const onPin = renderItem();
    await openMenu();
    await act(async () => {
      fireEvent.click(screen.getByText('chat.pin'));
    });
    expect(onPin).toHaveBeenCalledWith(chat, true);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByTestId('path').textContent).toBe('/');
  });

  it('starts renaming from the menu', async () => {
    renderItem();
    await openMenu();
    await act(async () => {
      fireEvent.click(screen.getByText('chat.rename'));
    });
    expect(screen.getByDisplayValue('Plan')).toBeTruthy();
  });
});
