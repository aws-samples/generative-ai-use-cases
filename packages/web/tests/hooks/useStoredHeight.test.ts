import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useStoredHeight from '../../src/hooks/useStoredHeight';

describe('useStoredHeight', () => {
  beforeEach(() => {
    localStorage.clear();
    window.innerHeight = 800;
  });

  it('has no height of its own until one is set', () => {
    const { result } = renderHook(() => useStoredHeight('h', 48, 240));
    expect(result.current[0]).toBeNull();
  });

  it('keeps the height it is set to, within its limits', () => {
    const { result } = renderHook(() => useStoredHeight('h', 48, 240));
    act(() => result.current[1](10));
    expect(result.current[0]).toBe(48);
    act(() => result.current[1](700));
    expect(result.current[0]).toBe(560);
    act(() => result.current[1](200.4));
    expect(result.current[0]).toBe(200);
  });

  it('remembers the height, and forgets it when reset', () => {
    const first = renderHook(() => useStoredHeight('h', 48, 240));
    act(() => first.result.current[1](300));
    const again = renderHook(() => useStoredHeight('h', 48, 240));
    expect(again.result.current[0]).toBe(300);

    act(() => again.result.current[1](null));
    expect(localStorage.getItem('h')).toBeNull();
    expect(
      renderHook(() => useStoredHeight('h', 48, 240)).result.current[0]
    ).toBeNull();
  });
});
