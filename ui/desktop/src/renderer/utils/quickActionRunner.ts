import type { QuickActionContext, QuickActionId } from '../../shared/quickActions';
import i18n from '../i18n';
import { RIGHT_DOCK_MIN_WIDTH, useAppStore } from '../store/appStore';
import { usePreviewStore } from '../store/previewStore';
import { useSessionStore } from '../store/sessionStore';

export async function executeQuickAction(id: QuickActionId, ctx: QuickActionContext): Promise<void> {
  const app = useAppStore.getState();
  const sess = useSessionStore.getState();
  const pushToast = app.pushToast;

  switch (id) {
    case 'preview-file': {
      if (ctx.filePath) {
        await usePreviewStore.getState().openPreview(ctx.filePath, ctx.taskId ?? undefined);
      }
      return;
    }
    case 'copy-path': {
      if (ctx.filePath && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(ctx.filePath);
        pushToast(i18n.t('s26.radial.toasts.pathCopied'), 'info');
      }
      return;
    }
    case 'show-in-folder': {
      if (ctx.filePath && window.qoder?.app?.showInFolder) {
        await window.qoder.app.showInFolder(ctx.filePath);
      }
      return;
    }
    case 'add-file-to-chat': {
      if (ctx.filePath && window.qoder?.attach?.fromPaths) {
        const picked = await window.qoder.attach.fromPaths([ctx.filePath], 'file');
        if (picked.length > 0) sess.addComposerAttachments(picked);
        pushToast(i18n.t('s26.radial.toasts.addedToChat'), 'success');
      }
      return;
    }
    case 'ask-agent-file': {
      if (ctx.filePath) {
        sess.setComposerPrefill(`Inspect ${ctx.filePath} and explain key behavior: `);
      }
      return;
    }
    case 'new-task': {
      sess.setActiveTaskId(null);
      app.navigate('new-task');
      return;
    }
    case 'terminal': {
      app.toggleTerminalPanel();
      return;
    }
    case 'workspace-files': {
      app.toggleFilesPanel(ctx.taskId ?? 'new-task');
      return;
    }
    case 'preview-pick': {
      await usePreviewStore.getState().pickAndPreview(ctx.taskId ?? undefined);
      return;
    }
    case 'subagents': {
      if (app.windowWidth < RIGHT_DOCK_MIN_WIDTH) {
        app.setRightDockDrawerOpen(true);
      } else {
        app.setRightDockOpen(true);
      }
      return;
    }
    case 'models': {
      app.navigate('settings', { settingsTab: 'models' });
      return;
    }
    case 'skills': {
      app.navigate('extensions', { extensionsTab: 'skills' });
      return;
    }
    case 'memory': {
      app.navigate('settings', { settingsTab: 'memory' });
      return;
    }
    case 'settings': {
      app.navigate('settings', { settingsTab: 'general' });
      return;
    }
    case 'compact': {
      if (ctx.taskId && !ctx.taskBusy) {
        await sess.compactTask(ctx.taskId);
      }
      return;
    }
  }
}
