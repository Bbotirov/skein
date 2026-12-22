export function buildPdf(...texts: string[]): Buffer;
export function buildDocx(text: string): Promise<Buffer>;
export function buildPng(width?: number, height?: number, rgb?: number[]): Buffer;
export function writeFixture(dir: string, name: string, data: string | Buffer): string;
export function buildXlsx(sheets: Record<string, unknown[][]>): Buffer;
export function buildZip(files: Record<string, string | Buffer>): Promise<Buffer>;
export function buildPptx(slides: string[]): Promise<Buffer>;
