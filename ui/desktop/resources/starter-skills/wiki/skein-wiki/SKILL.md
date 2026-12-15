---
name: skein-wiki
description: Search the local Repo Wiki pages and Knowledge Cards with the read-only wiki_search tool before exploring a repository from scratch. Use when you need repository architecture, module ownership, setup commands or known components.
allowed-tools: wiki_search
---

# Skein Repo Wiki

Use this skill when the task is about a repository that has a locally generated Repo Wiki (Settings/left rail → Repo Wiki).

## When to use

- The user asks how a module is organized, where a feature lives, or how the project is built.
- You need a quick, cited map of the repository before reading many files.

## How to search

1. Call `wiki_search` with a short topic query (module name, feature, file name):
   `wiki_search({ "query": "architecture module src", "limit": 5 })`.
2. Read the returned hits: `type` (`page` or `card`), `title`, `summary`, `snippet`, `tags`, `relatedFiles` and `citation`.
3. Open the relevant repository files directly when you need exact code; the Repo Wiki is a summary, not the source of truth.
4. Cite cards/pages in your answer with their `repo-wiki://<repo>/<pages|cards>/<id>` reference.

## Boundaries

- The Repo Wiki is read-only: never edit files in the app data folder from a task.
- Nothing is fetched from the network; hits come from the local wiki generated from the repository.
- If a search returns no hits, say the wiki has no card for that topic and inspect the files normally.
