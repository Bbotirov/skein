import { create } from 'zustand';

interface McpAppState {
  activePluginId: string | null;
  activeResourceId: string | undefined;
  openPluginApp: (pluginId: string, resourceId?: string) => void;
  closePluginApp: () => void;
}

export const useMcpAppStore = create<McpAppState>((set) => ({
  activePluginId: null,
  activeResourceId: undefined,
  openPluginApp: (pluginId, resourceId) => set({ activePluginId: pluginId, activeResourceId: resourceId }),
  closePluginApp: () => set({ activePluginId: null, activeResourceId: undefined }),
}));
