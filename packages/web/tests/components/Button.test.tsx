import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import Button from '../../src/components/Button';

afterEach(cleanup);

describe('Button', () => {
  const label = 'Start';
  // An icon is `display: block`, so it takes a line of its own unless it is
  // laid out by the flex container of the button.
  it('keeps an icon and its label in the flex layout of the button', () => {
    render(
      <Button onClick={vi.fn()}>
        <svg data-testid="icon" />
        {label}
      </Button>
    );
    const button = screen.getByRole('button', { name: label });
    expect(button.classList.contains('flex')).toBe(true);
    let parent = screen.getByTestId('icon').parentElement!;
    while (parent !== button) {
      expect(parent.classList.contains('contents')).toBe(true);
      parent = parent.parentElement!;
    }
  });
});
