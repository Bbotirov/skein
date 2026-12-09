import readline from 'node:readline';

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function reply(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

const inFlight = new Map();

function normalizeOptions(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const label = item.trim();
      if (label) out.push({ label });
    } else if (item && typeof item === 'object') {
      const label = typeof item.label === 'string' ? item.label.trim() : '';
      if (!label) continue;
      const description =
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim()
          : undefined;
      out.push(description ? { label, description } : { label });
    }
  }
  return out;
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  if (req.method === 'notifications/cancelled') {
    const cancelId = req.params?.requestId;
    if (cancelId !== undefined && cancelId !== null) {
      const ac = inFlight.get(String(cancelId));
      if (ac) {
        ac.abort();
      }
    }
    return;
  }

  if (req.id === undefined || req.id === null) {
    return;
  }

  switch (req.method) {
    case 'initialize': {
      reply(req.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'ask_user', version: '1.0.0' },
      });
      break;
    }
    case 'ping': {
      reply(req.id, {});
      break;
    }
    case 'tools/list': {
      reply(req.id, {
        tools: [
          {
            name: 'ask_user',
            description:
              'Ask the user a structured question with selectable options or custom text instead of guessing.',
            inputSchema: {
              type: 'object',
              properties: {
                question: {
                  type: 'string',
                  description: 'Clear question to ask the user.',
                },
                header: {
                  type: 'string',
                  description: 'Optional short section header/title.',
                },
                options: {
                  type: 'array',
                  minItems: 1,
                  description: 'Selectable answer options presented to the user.',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string', description: 'Short option label' },
                      description: { type: 'string', description: 'Optional explanation' },
                    },
                    required: ['label'],
                  },
                },
                multiSelect: {
                  type: 'boolean',
                  description: 'Allow choosing multiple options (default false).',
                },
                allowCustom: {
                  type: 'boolean',
                  description: 'Allow entering a custom free-text response (default true).',
                },
              },
              required: ['question', 'options'],
            },
          },
        ],
      });
      break;
    }
    case 'tools/call': {
      const toolName = String(req.params?.name ?? '');
      if (toolName !== 'ask_user') {
        replyError(req.id, -32601, `Unknown tool: ${toolName}`);
        break;
      }

      const args = req.params?.arguments ?? {};
      const question = typeof args.question === 'string' ? args.question.trim() : '';
      const header =
        typeof args.header === 'string' && args.header.trim() ? args.header.trim() : undefined;
      const options = normalizeOptions(args.options);
      const multiSelect = Boolean(args.multiSelect);
      const allowCustom = args.allowCustom !== false;

      if (!question || (options.length === 0 && !allowCustom)) {
        reply(req.id, {
          content: [
            {
              type: 'text',
              text: 'ask_user requires a non-empty question and at least one option (or allowCustom=true).',
            },
          ],
          isError: true,
        });
        break;
      }

      const port = Number(process.env.QODER_ASK_USER_PORT || '');
      const token = process.env.QODER_ASK_USER_TOKEN || '';
      if (!port || !token) {
        reply(req.id, {
          content: [
            {
              type: 'text',
              text: 'ask_user bridge is not configured in this session.',
            },
          ],
          isError: true,
        });
        break;
      }

      const reqKey = String(req.id);
      const ac = new AbortController();
      inFlight.set(reqKey, ac);

      void (async () => {
        try {
          const resp = await fetch(`http://127.0.0.1:${port}/ask`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              requestId: reqKey,
              question,
              header,
              options,
              multiSelect,
              allowCustom,
            }),
            signal: ac.signal,
          });

          if (!resp.ok) {
            const errText = await resp.text().catch(() => '');
            reply(req.id, {
              content: [
                {
                  type: 'text',
                  text: `ask_user HTTP ${resp.status}: ${errText || resp.statusText}`,
                },
              ],
              isError: true,
            });
            return;
          }

          const payload = await resp.json();
          const cancelled = Boolean(payload?.cancelled);
          const selectedOptions = Array.isArray(payload?.selectedOptions)
            ? payload.selectedOptions.map(String)
            : [];
          const customText =
            typeof payload?.customText === 'string' && payload.customText.trim()
              ? payload.customText.trim()
              : undefined;

          if (cancelled) {
            reply(req.id, {
              content: [
                {
                  type: 'text',
                  text: `User cancelled the question.\n${JSON.stringify({ cancelled: true, selectedOptions: [] })}`,
                },
              ],
            });
            return;
          }

          const lines = ['User answered:'];
          if (selectedOptions.length > 0) {
            lines.push(`Selected: ${selectedOptions.join(', ')}`);
          }
          if (customText) {
            lines.push(`Custom answer: ${customText}`);
          }
          lines.push(JSON.stringify({ cancelled: false, selectedOptions, ...(customText ? { customText } : {}) }));

          reply(req.id, {
            content: [{ type: 'text', text: lines.join('\n') }],
          });
        } catch (err) {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          reply(req.id, {
            content: [
              {
                type: 'text',
                text: isAbort
                  ? JSON.stringify({ cancelled: true, selectedOptions: [] })
                  : `ask_user failed: ${err instanceof Error ? err.message : String(err)}`,
              },
            ],
            isError: !isAbort,
          });
        } finally {
          inFlight.delete(reqKey);
        }
      })();
      break;
    }
    default: {
      replyError(req.id, -32601, `Method not found: ${req.method}`);
      break;
    }
  }
});

function abortAllAndExit() {
  for (const ac of inFlight.values()) {
    ac.abort();
  }
  inFlight.clear();
  process.exit(0);
}

rl.on('close', abortAllAndExit);
process.on('SIGTERM', abortAllAndExit);
