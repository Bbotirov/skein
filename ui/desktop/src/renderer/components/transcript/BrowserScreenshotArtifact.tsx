import { useMemo } from 'react';
import type { ToolCallItem } from '../../../shared/chat';
import { FileCard } from '../files/FileCard';

const SHOT_RE = /Saved browser screenshot: (.+?\.png)\s*$/im;
const PAGE_RE = /Page: (.+)$/im;

export function parseBrowserScreenshotOutput(output: string | undefined): { file: string; page?: string } | null {
  if (!output) return null;
  const m = SHOT_RE.exec(output);
  if (!m) return null;
  const page = PAGE_RE.exec(output);
  return { file: m[1].trim(), ...(page ? { page: page[1].trim() } : {}) };
}

/** Artifact card for PNG screenshots taken by browser_screenshot: click opens in Preview + full file menu. */
export function BrowserScreenshotArtifacts({ tools }: { tools: ToolCallItem[] }) {
  const shots = useMemo(
    () => tools.filter((x) => x.status === 'done').map((x) => ({ id: x.id, shot: parseBrowserScreenshotOutput(x.output) })).filter((x) => x.shot),
    [tools],
  );
  if (shots.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
      {shots.map(({ id, shot }) => {
        const file = shot!.file;
        const name = file.split(/[\\/]/).pop() ?? file;
        return (
          <FileCard
            key={id}
            variant="card"
            testId="browser-screenshot-artifact"
            path={file}
            name={name}
            badge={shot!.page}
          />
        );
      })}
    </div>
  );
}
