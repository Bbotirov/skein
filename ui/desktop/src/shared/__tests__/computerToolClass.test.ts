import { describe, expect, it } from 'vitest';
import { classifyComputerTool } from '../computerUse';
import { isComputerControlTool } from '../../qoderBridge/eventTranslator';

// S20-G: the HUD banner, green frame and global Esc only for tools that drive the desktop.
const TABLE: Array<[tool: string, ext: string | undefined, expected: 'control' | 'observe' | null]> = [
  // Skein's computer-use MCP
  ['computer-use__launch_app', 'computer-use', 'control'],
  ['computer-use__type_text', 'computer-use', 'control'],
  ['computer-use__press_keys', 'computer-use', 'control'],
  ['computer-use__close_document', 'computer-use', 'control'],
  ['computer-use__close_window', 'computer-use', 'control'],
  ['computer-use__list_windows', 'computer-use', 'observe'],
  ['computer-use__read_text', 'computer-use', 'observe'],
  ['computer-use__wait_for_window', 'computer-use', 'observe'],
  // S22c-G deep computer use: observation stays quiet, input shows the HUD
  ['computer-use__list_monitors', 'computer-use', 'observe'],
  ['computer-use__screen_screenshot', 'computer-use', 'observe'],
  ['computer-use__window_screenshot', 'computer-use', 'observe'],
  // Qoder-style desktop tools (and the ones S22 adds)
  ['click', 'computer-use', 'control'],
  ['click_at', 'computer-use', 'control'],
  ['double_click_at', 'computer-use', 'control'],
  ['drag', 'computer-use', 'control'],
  ['scroll_at', 'computer-use', 'control'],
  ['move_mouse', 'computer-use', 'control'],
  ['press_key', 'computer-use', 'control'],
  ['key', 'computer-use', 'control'],
  ['activate_window', 'computer-use', 'control'],
  ['get_window_state', 'computer-use', 'observe'],
  ['get_app_state', 'Computer Use', 'observe'],
  ['list_apps', 'computer-use', 'observe'],
  ['screenshot', 'computer-use', 'observe'],
  ['screenshot_window', 'computer-use', 'observe'],
  ['read_accessibility_tree', 'computer-use', 'observe'],
  // goose builtin computercontroller: office files are not desktop control
  ['computercontroller__docx_tool', 'computercontroller', 'observe'],
  ['computercontroller__pdf_tool', 'computercontroller', 'observe'],
  ['computercontroller__xlsx_tool', 'computercontroller', 'observe'],
  ['computercontroller__web_scrape', 'computercontroller', 'observe'],
  ['computercontroller__cache', 'computercontroller', 'observe'],
  ['computercontroller__computer_control', 'computercontroller', 'control'],
  ['computercontroller__automation_script', 'computercontroller', 'control'],
  // extension only in the tool-name prefix
  ['computer-use__type_text', undefined, 'control'],
  ['computer-use__get_window_state', undefined, 'observe'],
  // unknown desktop tools: control only when the name says it moves input
  ['computer-use__focus_field', 'computer-use', 'control'],
  ['computer-use__describe_screen', 'computer-use', 'observe'],
  // not desktop tools at all
  ['developer__shell', 'developer', null],
  ['developer__write', 'developer', null],
  ['click', 'browser', null],
  ['type_text', undefined, null],
];

describe('S20-G classifyComputerTool', () => {
  it.each(TABLE)('%s (%s) -> %s', (tool, ext, expected) => {
    expect(classifyComputerTool(tool, ext)).toBe(expected);
    expect(isComputerControlTool(tool, ext)).toBe(expected === 'control');
  });

  it('nothing to classify', () => {
    expect(classifyComputerTool(undefined, undefined)).toBeNull();
    expect(classifyComputerTool('', '')).toBeNull();
  });
});
