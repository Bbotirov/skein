import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RangeSlider } from '../components/ui/RangeSlider';
import { ResizeHandle } from '../components/ui/ResizeHandle';
import { useAppStore } from '../store/appStore';

afterEach(cleanup);

describe('RangeSlider', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (onCommit = vi.fn()) => {
    const view = render(
      React.createElement(RangeSlider, {
        value: 100, min: 50, max: 150, step: 10, label: 'Size', format: (n: number) => `${n}%`, readoutClassName: 'r', onCommit,
      }),
    );
    return { ...view, onCommit, slider: screen.getByRole('slider', { name: 'Size' }) };
  };

  it('shows every value at once and saves only the last', () => {
    const { slider, onCommit } = setup();
    for (const value of [110, 120, 130]) fireEvent.change(slider, { target: { value } });
    expect(screen.getByText('130%')).toBeTruthy();
    expect(slider.getAttribute('aria-valuetext')).toBe('130%');
    expect(onCommit).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(200));
    expect(onCommit.mock.calls).toEqual([[130]]);
  });

  it('saves a pending value when it is closed', () => {
    const { slider, onCommit, unmount } = setup();
    fireEvent.change(slider, { target: { value: 60 } });
    unmount();
    expect(onCommit.mock.calls).toEqual([[60]]);
  });
});

describe('ResizeHandle', () => {
  const setup = (grows: 'start' | 'end') => {
    const onChange = vi.fn();
    render(
      React.createElement(ResizeHandle, {
        grows, axis: 'x', value: 300, min: 200, max: 400, step: 10, label: 'Resize', className: 'x', onChange,
      }),
    );
    return { onChange, handle: screen.getByRole('separator', { name: 'Resize' }) };
  };

  it.each([
    ['end', 350],
    ['start', 250],
  ] as const)('drags a panel that grows towards its %s', (grows, expected) => {
    const { onChange, handle } = setup(grows);
    fireEvent.pointerMove(handle, { clientX: 10 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerDown(handle, { clientX: 100, button: 0 });
    fireEvent.pointerMove(handle, { clientX: 150 });
    expect(onChange).toHaveBeenLastCalledWith(expected);
    fireEvent.pointerCancel(handle);
    onChange.mockClear();
    fireEvent.pointerMove(handle, { clientX: 180 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('works from the keyboard within its limits', () => {
    const { onChange, handle } = setup('start');
    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) fireEvent.keyDown(handle, { key });
    expect(onChange.mock.calls.flat()).toEqual([310, 290, 200, 400]);
  });
});

describe('panel sizes', () => {
  it('are clamped and remembered', () => {
    const s = useAppStore.getState();
    s.setLeftSidebarWidth(999);
    s.setSidePanelWidth(640);
    s.setTerminalHeight(10);
    expect(['leftSidebarWidth', 'sidePanelWidth', 'terminalHeight'].map((k) => localStorage.getItem(`skein.${k}`))).toEqual(['360', '640', '120']);
  });
});
