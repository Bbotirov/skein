// S23.2: standalone in-Chrome agent tools - a copy of the connector_* MCP schemas minus web_search.
// build-browser-companion.mjs validates every name/description/inputSchema against browser-connector-mcp.mjs.

export const STANDALONE_TOOLS = [
  {
    "name": "connector_list_tabs",
    "description": "List tabs in the connected Chrome/Edge browser.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  },
  {
    "name": "connector_read_tab",
    "description": "Read the current (or given) tab: title, URL, visible text, markdown and links.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "tabId": {
          "type": "number",
          "description": "Tab id from connector_list_tabs; omit for the active tab"
        }
      }
    }
  },
  {
    "name": "connector_snapshot",
    "description": "Accessibility-style snapshot of interactive elements on the active tab with refs (e1, e2, …) for connector_click/connector_type/connector_extract. mode \"compact\" (default, 80 refs) or \"full\" (up to 250).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "tabId": {
          "type": "number"
        },
        "mode": {
          "type": "string",
          "enum": [
            "compact",
            "full"
          ],
          "description": "compact (default) or full"
        }
      }
    }
  },
  {
    "name": "connector_console",
    "description": "Read recent console messages and page errors from the active tab (read-only, captured from page load; no stack traces).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "limit": {
          "type": "number",
          "description": "Max entries, 1-200 (default 60)"
        },
        "level": {
          "type": "string",
          "enum": [
            "all",
            "log",
            "info",
            "warn",
            "error"
          ],
          "description": "Filter by level"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_network",
    "description": "Read recent network requests of the active tab: url, method, status, type, duration (read-only metadata from fetch/XHR wrappers and resource timing; no headers or bodies).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "limit": {
          "type": "number",
          "description": "Max entries, 1-200 (default 60)"
        },
        "type": {
          "type": "string",
          "description": "Optional filter: fetch, xhr, img, script, css, …"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_extract",
    "description": "Extract structured read-only data from the page or a selector/ref: visible text, links, tables and form fields (password values are never returned).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "selector": {
          "type": "string",
          "description": "CSS selector of a container; omit for the whole page"
        },
        "ref": {
          "type": "string",
          "description": "Element ref from connector_snapshot"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_screenshot",
    "description": "Screenshot the visible area of the active tab and save it as a PNG artifact.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  },
  {
    "name": "connector_navigate",
    "description": "Open a URL in the active tab or a new tab.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "url": {
          "type": "string"
        },
        "newTab": {
          "type": "boolean",
          "description": "Open in a new tab (default false)"
        }
      },
      "required": [
        "url"
      ]
    }
  },
  {
    "name": "connector_click",
    "description": "Click an element by ref, CSS selector or visible text. Submit/pay/login controls ask the user first.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string",
          "description": "Element ref from a page snapshot"
        },
        "selector": {
          "type": "string",
          "description": "CSS selector"
        },
        "text": {
          "type": "string",
          "description": "Visible link/button text"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_type",
    "description": "Type into a field by ref or CSS selector. Password fields ask the user first.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "text": {
          "type": "string",
          "description": "Text to type"
        },
        "submit": {
          "type": "boolean",
          "description": "Press Enter after typing"
        },
        "tabId": {
          "type": "number"
        }
      },
      "required": [
        "text"
      ]
    }
  },
  {
    "name": "connector_select",
    "description": "Choose an option in a <select> by ref or selector.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "value": {
          "type": "string"
        },
        "tabId": {
          "type": "number"
        }
      },
      "required": [
        "value"
      ]
    }
  },
  {
    "name": "connector_scroll",
    "description": "Scroll the active tab.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "deltaY": {
          "type": "number"
        },
        "deltaX": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_hover",
    "description": "Hover an element by ref, CSS selector or visible text (opens hover menus/tooltips).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_double_click",
    "description": "Double-click an element by ref, CSS selector or visible text. Submit/pay/login controls ask the user first.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_right_click",
    "description": "Dispatch a contextmenu (right-click) event on an element by ref, CSS selector or visible text without opening the native browser menu.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_drag",
    "description": "Drag from an element (ref/selector/text) to another element (toRef/toSelector/toText) or viewport coordinates (toX/toY); dispatches drag + mouse events.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "toRef": {
          "type": "string"
        },
        "toSelector": {
          "type": "string"
        },
        "toText": {
          "type": "string"
        },
        "toX": {
          "type": "number"
        },
        "toY": {
          "type": "number"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_press_key",
    "description": "Press a key or shortcut on the focused element (or a ref/selector target): Enter, Escape, Tab, ArrowDown, Ctrl+A, Ctrl+K, … Pressing Enter asks the user first.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "key": {
          "type": "string",
          "description": "Key name or shortcut, e.g. \"Enter\", \"Escape\", \"Tab\", \"Ctrl+A\""
        },
        "modifiers": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Optional modifiers: Ctrl, Alt, Shift, Meta"
        },
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "tabId": {
          "type": "number"
        }
      },
      "required": [
        "key"
      ]
    }
  },
  {
    "name": "connector_scroll_to",
    "description": "Scroll an element (ref/selector/text) into view without changing the page.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "selector": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "block": {
          "type": "string",
          "enum": [
            "start",
            "center",
            "end",
            "nearest"
          ]
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_wait_for",
    "description": "Wait until an element/text becomes visible or hidden (selector, ref or text; timeoutMs default 5000, max 25000).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "selector": {
          "type": "string"
        },
        "ref": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "state": {
          "type": "string",
          "enum": [
            "visible",
            "hidden"
          ],
          "description": "Wait for visible (default) or hidden"
        },
        "timeoutMs": {
          "type": "number"
        },
        "tabId": {
          "type": "number"
        }
      }
    }
  },
  {
    "name": "connector_back",
    "description": "Go back in the active tab.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  },
  {
    "name": "connector_forward",
    "description": "Go forward in the active tab.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  },
  {
    "name": "connector_reload",
    "description": "Reload the active tab.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  },
  {
    "name": "connector_switch_tab",
    "description": "Activate a tab by id.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "tabId": {
          "type": "number"
        }
      },
      "required": [
        "tabId"
      ]
    }
  },
  {
    "name": "connector_close_tab",
    "description": "Close a tab by id.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "tabId": {
          "type": "number"
        }
      },
      "required": [
        "tabId"
      ]
    }
  },
  {
    "name": "connector_search_site",
    "description": "Search on the current site from the page itself: finds the page's own search field, types the query and submits it (fast, stays on the page). Prefer this for finding something on the current site; read the results with connector_snapshot afterwards. For a general web search set web=true to use Chrome’s default search engine in a new tab.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "query": {
          "type": "string"
        },
        "web": { "type": "boolean" },
        "tabId": {
          "type": "number"
        }
      },
      "required": [
        "query"
      ]
    }
  }
];

export const STANDALONE_TOOL_NAMES = STANDALONE_TOOLS.map((tool) => tool.name);

const BROWSER_METHODS = {
  connector_list_tabs: "tabs/list",
  connector_read_tab: "tab/context",
  connector_snapshot: "page/snapshot",
  connector_console: "page/console",
  connector_network: "page/network",
  connector_extract: "page/extract",
  connector_screenshot: "tab/screenshot",
  connector_navigate: "tabs/open",
  connector_click: "page/click",
  connector_type: "page/type",
  connector_select: "page/select",
  connector_scroll: "page/scroll",
  connector_hover: "page/hover",
  connector_double_click: "page/double_click",
  connector_right_click: "page/right_click",
  connector_drag: "page/drag",
  connector_press_key: "page/press_key",
  connector_scroll_to: "page/scroll_to",
  connector_wait_for: "page/wait_for",
  connector_back: "tabs/back",
  connector_forward: "tabs/forward",
  connector_reload: "tabs/reload",
  connector_switch_tab: "tabs/activate",
  connector_close_tab: "tabs/close",
  connector_search_site: "page/search_site",
};

export function isStandaloneTool(name) {
  return STANDALONE_TOOL_NAMES.includes(String(name || ''));
}

export function browserMethodFor(name) {
  return BROWSER_METHODS[String(name || '')] || '';
}

export function openAiTools() {
  return STANDALONE_TOOLS.map((tool) => ({
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
  }));
}

export function anthropicTools() {
  return STANDALONE_TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
}
