import { describe, expect, it } from 'vitest';
import {
  normalizeButton,
  normalizeClickArgs,
  normalizeDragArgs,
  normalizeMonitorArgs,
  normalizeScrollArgs,
  normalizeToolArgs,
  normalizeWindowTarget,
  screenshotDirectory,
  screenshotFileName,
  screenshotResource,
} from '../../../resources/mcp-servers/computer-use-core.mjs';

describe('S22c-G computer-use core: parsers and policy helpers', () => {
  it('validates click buttons and coordinates', () => {
    expect(normalizeClickArgs({ x: 10, y: '20' })).toEqual({ x: 10, y: 20, button: 'left' });
    expect(normalizeClickArgs({ x: 1, y: 2, button: 'RIGHT' }).button).toBe('right');
    expect(() => normalizeButton('back')).toThrow(/button must be one of/);
    expect(() => normalizeClickArgs({ x: 'abc', y: 1 })).toThrow(/x must be a finite number/);
    expect(() => normalizeClickArgs({ x: 999999, y: 1 })).toThrow(/out of range/);
    expect(() => normalizeClickArgs({ x: 1 })).toThrow(/y must be a finite number/);
  });

  it('validates drag endpoints and clamps step count', () => {
    expect(normalizeDragArgs({ x1: 0, y1: 0, x2: 10, y2: 5, steps: 999 })).toEqual({
      x1: 0,
      y1: 0,
      x2: 10,
      y2: 5,
      steps: 60,
      button: 'left',
    });
    expect(normalizeDragArgs({ x1: 0, y1: 0, x2: 10, y2: 5, steps: 1 }).steps).toBe(2);
    expect(() => normalizeDragArgs({ x1: 4, y1: 4, x2: 4, y2: 4 })).toThrow(/must differ/);
  });

  it('validates scroll delta and monitors', () => {
    expect(normalizeScrollArgs({ x: 5, y: 6, delta: -120 })).toEqual({ x: 5, y: 6, delta: -120 });
    expect(() => normalizeScrollArgs({ x: 5, y: 6, delta: 0 })).toThrow(/non-zero/);
    expect(() => normalizeScrollArgs({ x: 5, y: 6, delta: 999999 })).toThrow(/out of range/);
    expect(normalizeMonitorArgs({})).toEqual({ monitor: null, all: false });
    expect(normalizeMonitorArgs({ monitor: '1' })).toEqual({ monitor: 1, all: false });
    expect(normalizeMonitorArgs({ all: true })).toEqual({ monitor: null, all: true });
    expect(() => normalizeMonitorArgs({ monitor: -1 })).toThrow(/between 0 and 15/);
    expect(() => normalizeMonitorArgs({ monitor: 16 })).toThrow(/between 0 and 15/);
  });

  it('resolves a window target by hwnd or title fragment', () => {
    expect(normalizeWindowTarget({ title_contains: ' Skein ' })).toEqual({ hwnd: null, title_contains: 'Skein' });
    expect(normalizeWindowTarget({ hwnd: 1234 })).toEqual({ hwnd: 1234, title_contains: '' });
    expect(() => normalizeWindowTarget({})).toThrow(/hwnd or title_contains/);
    expect(() => normalizeWindowTarget({ hwnd: 0 })).toThrow(/positive/);
  });

  it('normalizes every new tool and leaves old tools untouched', () => {
    expect(normalizeToolArgs('click_at', { x: 3, y: 4 })).toEqual({ x: 3, y: 4, button: 'left' });
    expect(normalizeToolArgs('double_click_at', { x: 3, y: 4, button: 'right' })).toEqual({ x: 3, y: 4, button: 'right' });
    expect(normalizeToolArgs('window_screenshot', { title_contains: 'Skein' }).title_contains).toBe('Skein');
    expect(normalizeToolArgs('list_windows', { title_contains: 'x' })).toEqual({ title_contains: 'x' });
  });

  it('names screenshots per kind and builds a resource link result', () => {
    const name = screenshotFileName('window_screenshot', new Date(2026, 11, 15, 9, 5, 7), 'abc123');
    expect(name).toBe('window-20261215-090507-abc123.png');
    expect(screenshotFileName('screen_screenshot', new Date(2026, 0, 2, 3, 4, 5), 'ffffff')).toBe('screen-20260102-030405-ffffff.png');
    const res = screenshotResource(
      { kind: 'screen_screenshot', label: 'primary', width: 100, height: 200 },
      'C:/data/computer-use/screenshots/screen-1.png',
    );
    expect(res.content[0]).toMatchObject({
      type: 'resource_link',
      mimeType: 'image/png',
      name: 'screen-1.png',
      description: 'Screen screenshot primary (100x200)',
    });
    expect(String(res.content[0].uri)).toMatch(/^file:\/\/\/.*screen-1\.png$/);
    expect(String(res.content[1].text)).toContain('"width":100');
  });

  it('puts screenshots under the data dir by default', () => {
    expect(screenshotDirectory({ SKEIN_CODE_INDEX_DATA_DIR: 'C:\\data' })).toMatch(/data[\\/]computer-use[\\/]screenshots$/);
    expect(screenshotDirectory({ SKEIN_COMPUTER_USE_DIR: 'C:\\custom' })).toMatch(/custom$/);
  });
});
