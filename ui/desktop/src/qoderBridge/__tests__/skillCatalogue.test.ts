import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ModelProxy, type ProxyProtocol } from '../modelProxy';
import { compactSkillCatalogue, compactSkillsInBody, shortenSkillDescription } from '../skillCatalogue';

const LONG = `Reviews things in great depth. ${'Covers many details of the subject. '.repeat(8)}Use when the user asks for a review of a pull request.`;
const names = Array.from({ length: 80 }, (_, i) => (i % 5 === 0 ? `plugin:skill-${i}` : `skill-${i}`));
const catalogue = (description: string) =>
  `# Skills\n\nYou have these skills at your disposal.\n${names.map((n) => `- ${n}: ${description}`).join('\n')}\n`;
const prompt = (description: string) => `# Intro\n- keep: ${LONG}\n${catalogue(description)}\n# Extensions\n- tail: ${LONG}`;

describe('shortenSkillDescription', () => {
  it('keeps the purpose and the trigger of a long description', () => {
    const short = shortenSkillDescription(LONG);
    expect(short).toMatch(/^Reviews things in great depth\./);
    expect(short).toContain('Use when the user asks for a review of a pull request.');
    expect(short.length).toBeLessThan(250);
  });

  it('leaves a short description alone and never splits a surrogate pair', () => {
    expect(shortenSkillDescription('Runs the tests.')).toBe('Runs the tests.');
    expect(() => encodeURIComponent(shortenSkillDescription('😀'.repeat(300)))).not.toThrow();
    expect(() => encodeURIComponent(shortenSkillDescription(`x${'😀'.repeat(300)}`))).not.toThrow();
  });
});

describe('compactSkillCatalogue', () => {
  it('keeps browser rules, names, tools and user content while shrinking only the desktop catalogue', () => {
    const rows = Array.from({ length: 160 }, (_, i) => '- task-' + i + ': ' + LONG);
    const system = '# Skills\n- core: MUST check permissions.\n' + rows.join('\n') + '\n# Rules\ncustom';
    const tools = [{ name: 'connector_read_tab' }];
    const raw = JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: system }], tools });
    const out = JSON.parse(compactSkillsInBody(raw, true)!);
    expect(out.messages[0].content).toContain('- task-159\n# Rules\ncustom');
    expect(out.messages[0].content).toContain('MUST check permissions.');
    expect(out.messages[1].content).toBe(system);
    expect(out.tools).toEqual(tools);
    expect(compactSkillsInBody(raw)).toContain('- task-159: Reviews');
  });
  it('bounds large catalogues without dropping names or mandatory activation rules', () => {
    const rows = Array.from({ length: 450 }, (_, i) => '- task-' + i + ': ' + LONG);
    const input = '# Skills\n- core: ALWAYS use this before tasks.\n' + rows.join('\n') + '\n# Other\nunchanged';
    const output = compactSkillCatalogue(input);
    expect(output.length).toBeLessThan(32_000);
    expect(output).toContain('ALWAYS use this before tasks.');
    expect(output.endsWith('# Other\nunchanged')).toBe(true);
    for (let i = 0; i < 450; i++) expect(output).toContain('- task-' + i + ': Reviews things');
    expect(compactSkillCatalogue(output)).toBe(output);
  });

  it('keeps every name, touches nothing outside the section and is stable', () => {
    const before = prompt(LONG);
    const after = compactSkillCatalogue(before);
    for (const name of names) expect(after).toContain(`\n- ${name}: Reviews things`);
    expect(after.startsWith(`# Intro\n- keep: ${LONG}\n`)).toBe(true);
    expect(after.endsWith(`\n# Extensions\n- tail: ${LONG}`)).toBe(true);
    expect(after.length).toBeLessThan(before.length * 0.75);
    expect(compactSkillCatalogue(after)).toBe(after);
  });

  it('leaves a small catalogue and a prompt without skills as they are', () => {
    const small = `# Skills\n- one: ${LONG}\n`;
    expect(compactSkillCatalogue(small)).toBe(small);
    const none = `# Other\n${'x'.repeat(20_000)}`;
    expect(compactSkillCatalogue(none)).toBe(none);
  });
});

describe('compactSkillsInBody', () => {
  it('does not touch what the user wrote', () => {
    const body = { model: 'm', messages: [{ role: 'user', content: prompt(LONG) }] };
    expect(compactSkillsInBody(JSON.stringify(body))).toBeNull();
  });

  it('returns null for a body that is not JSON', () => {
    expect(compactSkillsInBody(`# Skills${'x'.repeat(20_000)}`)).toBeNull();
  });
});

describe('model proxy', () => {
  let cleanup: () => void = () => undefined;
  afterEach(() => cleanup());

  const cases: Array<[ProxyProtocol, string, (text: string) => object, (b: Record<string, never>) => string]> = [
    ['openai', 'v1/chat/completions', (t) => ({ messages: [{ role: 'system', content: t }] }), (b) => (b.messages[0] as { content: string }).content],
    ['openai-responses', 'v1/responses', (t) => ({ instructions: t, input: [] }), (b) => b.instructions],
    ['anthropic', 'v1/messages', (t) => ({ system: [{ type: 'text', text: t }], messages: [] }), (b) => (b.system[0] as { text: string }).text],
  ];

  it.each(cases)('sends the short catalogue upstream over %s', async (protocol, path, make, pick) => {
    let received = '';
    const server = http.createServer((req, res) => {
      req.on('data', (c) => (received += c));
      req.on('end', () => res.end('{}'));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const proxy = new ModelProxy({ resolve: () => ({ baseUrl, apiKey: 'k', protocol }) });
    await proxy.start();
    cleanup = () => {
      proxy.stop();
      server.closeAllConnections();
      server.close();
    };
    const endpoint = proxy.endpointFor('p', protocol);
    const token = endpoint.basePath.split('/p/')[0];
    const response = await fetch(`${endpoint.apiUrl}/${token}/p/p/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', ...make(prompt(LONG)) }),
    });
    expect(response.status).toBe(200);
    expect(pick(JSON.parse(received) as Record<string, never>)).toBe(compactSkillCatalogue(prompt(LONG)));
  });
});
