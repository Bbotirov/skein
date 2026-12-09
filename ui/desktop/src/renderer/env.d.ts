/// <reference types="vite/client" />
import type { QoderApi } from '../shared/ipc';

declare global {
  interface Window {
    qoder: QoderApi;
    __qoderCaptureScenario?: (stage: string) => Promise<void>;
  }
}
