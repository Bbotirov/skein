# Third-Party Notices

This project builds on **Goose Desktop v1.62.0** (`ui/desktop`, `@aaif/goose-acp-client`, and the `goose` CLI binary), licensed under the **Apache License, Version 2.0**.

- Upstream repository: https://github.com/aaif-goose/goose (tag `v1.62.0`)
- License text: see [LICENSE](./LICENSE)
- Upstream `NOTICE`: not present in `aaif-goose/goose` at tag `v1.62.0`.

All modifications and additions for Qoder (vibe) UI integration (`src/renderer/**`, `src/shared/**`, `src/qoderBridge/**`) are maintained in this repository while preserving the original Apache-2.0 license notice.

## Office Preview Dependencies (`ui/desktop`)

- **mammoth** (`1.13.1`): DOCX-to-HTML conversion — **BSD-2-Clause**
- **xlsx / SheetJS** (`0.18.5`): XLSX/XLS workbook parsing — **Apache-2.0**
- **jszip** (`3.10.2`, vendored in `ui/desktop/resources/mcp-servers`): PPTX OOXML archive reading — **MIT** (dual-licensed `MIT OR GPL-3.0-or-later`)
