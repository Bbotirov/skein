export function buildPdf(text: string): Buffer;
export function buildDocx(text: string): Promise<Buffer>;
export function buildPng(width?: number, height?: number, rgb?: number[]): Buffer;
export function writeFixture(dir: string, name: string, data: string | Buffer): string;
