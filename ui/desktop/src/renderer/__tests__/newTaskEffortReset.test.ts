import { beforeEach, describe, expect, it } from 'vitest';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { DEFAULT_SETTINGS } from '../../shared/settings';

describe('New Task draft effort resets to configured model default/override', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      loaded: true,
      settings: {
        ...DEFAULT_SETTINGS,
        model: {
          ...DEFAULT_SETTINGS.model,
          defaultModelId: 'm-max',
          defaultReasoningEffort: 'max',
          overrides: {
            ...DEFAULT_SETTINGS.model.overrides,
            'm-max': { thinking: true, thinkingEffort: 'max', visible: true, contextWindow: 1000000 } as never,
          },
        },
      },
    });
  });

  it('resets stale medium from previously loaded task when opening New Task via setActiveTaskId(null)', () => {
    useSessionStore.setState({ activeTaskId: 'task-prev', selectedModelId: 'm-max', selectedEffort: 'medium' });
    useSessionStore.getState().setActiveTaskId(null);
    expect(useSessionStore.getState().selectedEffort).toBe('max');
  });

  it('applies model override effort when changing model on the New Task draft and respects explicit user pick afterwards', () => {
    useSessionStore.setState({ activeTaskId: null, selectedModelId: 'm-other', selectedEffort: 'low' });
    useSessionStore.getState().setSelectedModel('m-max');
    expect(useSessionStore.getState().selectedEffort).toBe('max');
    useSessionStore.getState().setSelectedEffort('low');
    expect(useSessionStore.getState().selectedEffort).toBe('low');
  });
});
