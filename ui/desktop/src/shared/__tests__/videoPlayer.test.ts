import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../chat';
import { mergeAttachmentsWithLimits } from '../dnd';
import { classifyFile, isVideoFile } from '../filePreview';
import {
  clampMediaTime,
  collectMessageVideoPaths,
  extractVideoPathsFromText,
  formatMediaTime,
} from '../videoPlayer';

describe('shared/videoPlayer (S21.2 P2)', () => {
  it.each([
    ['clip.mp4', 'video', 'video/mp4'],
    ['clip.webm', 'video', 'video/webm'],
    ['clip.mov', 'video', 'video/quicktime'],
    ['clip.m4v', 'video', 'video/mp4'],
    ['clip.mkv', 'video', 'video/x-matroska'],
    ['clip.ogv', 'video', 'video/ogg'],
  ])('classifies %s as %s (%s)', (name, kind, mime) => {
    const cls = classifyFile(name);
    expect(cls.kind).toBe(kind);
    expect(cls.mime).toBe(mime);
    expect(isVideoFile(name)).toBe(true);
  });

  it('recognizes video by mimeType even without extension', () => {
    expect(isVideoFile('recording', 'video/mp4')).toBe(true);
    expect(isVideoFile('readme.md', 'text/markdown')).toBe(false);
  });

  it('formats media time safely', () => {
    expect(formatMediaTime(0)).toBe('0:00');
    expect(formatMediaTime(9)).toBe('0:09');
    expect(formatMediaTime(65.9)).toBe('1:05');
    expect(formatMediaTime(3661)).toBe('1:01:01');
    expect(formatMediaTime(Number.NaN)).toBe('0:00');
    expect(formatMediaTime(-4)).toBe('0:00');
  });

  it('clamps seek time safely', () => {
    expect(clampMediaTime(-2, 10)).toBe(0);
    expect(clampMediaTime(15, 10)).toBe(10);
    expect(clampMediaTime(4.5, 10)).toBe(4.5);
    expect(clampMediaTime(Number.NaN, 10)).toBe(0);
  });

  it('extracts local video paths from text, markdown links, file:// URIs, and relative paths with cwd', () => {
    const text = [
      'Rendered to C:\\work\\out\\demo.mp4 and `renders/preview.webm`.',
      'Also see [clip](file:///C:/work/out/extra%20clip.mov) and https://example.com/remote.mp4.',
    ].join('\n');

    expect(extractVideoPathsFromText(text, 'C:\\work')).toEqual([
      'C:\\work\\out\\demo.mp4',
      'C:\\work\\out\\extra clip.mov',
      'C:\\work\\renders\\preview.webm',
    ]);
  });

  it('collects deduplicated video paths across message text, tool calls, and attachments', () => {
    const msg: TranscriptMessage = {
      id: 'm1',
      role: 'assistant',
      timestamp: new Date().toISOString(),
      attachments: [
        { id: 'a1', name: 'intro.m4v', kind: 'video', path: 'C:\\work\\intro.m4v' },
      ],
      blocks: [
        { type: 'text', text: 'Done: C:\\work\\out.mkv and c:\\work\\out.mkv' },
        {
          type: 'tool_group',
          id: 'tg1',
          status: 'done',
          startedAt: 1,
          tools: [
            {
              id: 't1',
              name: 'Bash',
              summary: 'ffmpeg render',
              status: 'done',
              artifactPath: 'C:\\work\\clip.mp4',
              input: { output: 'C:\\work\\clip.mp4' },
              output: 'Wrote C:\\work\\clip.mp4 and C:\\work\\extra.mov',
            },
            {
              id: 't2',
              name: 'Bash',
              summary: 'aborted render',
              status: 'aborted',
              artifactPath: 'C:\\work\\aborted.mp4',
            },
          ],
        },
      ],
    };

    expect(collectMessageVideoPaths(msg, 'C:\\work')).toEqual([
      'C:\\work\\intro.m4v',
      'C:\\work\\out.mkv',
      'C:\\work\\clip.mp4',
      'C:\\work\\extra.mov',
    ]);
  });

  it('classifies video attachments as kind=video with byPath=true', () => {
    const res = mergeAttachmentsWithLimits([], [
      { name: 'demo.webm', path: 'C:\\w\\demo.webm', size: 1024 },
      { name: 'movie.mkv', path: 'C:\\w\\movie.mkv', size: 2048 },
    ]);
    expect(res.added).toHaveLength(2);
    expect(res.added[0]).toMatchObject({ name: 'demo.webm', kind: 'video', byPath: true });
    expect(res.added[1]).toMatchObject({ name: 'movie.mkv', kind: 'video', byPath: true });
  });
});
