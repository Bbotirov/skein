// S22c-J Petdex host: import folder/zip, validate via shared/petdex, cache compiled appearance by sha256,
// list/remove installed pets and serve spritesheet data URLs to the pet surface.
import fs from 'node:fs';
import path from 'node:path';
import { writeUtf8NoBom, writeUtf8NoBomAtomic } from './providerConfig';
import { loadVendoredJSZip } from './officePreview';
import {
  compilePetdexPackage,
  PETDEX_ID_PREFIX,
  PETDEX_MAX_PET_JSON_BYTES,
  PETDEX_MAX_SPRITESHEET_BYTES,
  PETDEX_MAX_ZIP_BYTES,
  petdexSlug,
  type CompiledPetdex,
  type InstalledPetdex,
} from '../shared/petdex';

interface ZipEntry {
  name: string;
  dir: boolean;
  async(type: 'nodebuffer'): Promise<Buffer>;
  _data?: { uncompressedSize?: number };
}

interface ZipArchive {
  files: Record<string, ZipEntry | undefined>;
}

function cleanSlug(idOrSlug: string): string {
  const raw = String(idOrSlug ?? '').trim();
  const withoutPrefix = raw.startsWith(PETDEX_ID_PREFIX) ? raw.slice(PETDEX_ID_PREFIX.length) : raw;
  return petdexSlug(withoutPrefix);
}

function isInstalledPet(value: unknown): value is InstalledPetdex {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    p.id.startsWith(PETDEX_ID_PREFIX) &&
    typeof p.slug === 'string' &&
    typeof p.sha256 === 'string' &&
    typeof p.sheetFile === 'string' &&
    typeof p.name === 'string' &&
    (p.spriteVersionNumber === 1 || p.spriteVersionNumber === 2)
  );
}

export class PetdexHost {
  private readonly installedRoot: string;
  private readonly cacheRoot: string;
  private readonly now: () => Date;

  constructor(opts: { dataDir: string; now?: () => Date }) {
    const root = path.join(path.resolve(opts.dataDir), 'pets');
    this.installedRoot = path.join(root, 'installed');
    this.cacheRoot = path.join(root, 'cache');
    this.now = opts.now ?? (() => new Date());
  }

  public cacheDir(): string {
    return this.cacheRoot;
  }

  public listInstalled(): InstalledPetdex[] {
    if (!fs.existsSync(this.installedRoot)) return [];
    const out: InstalledPetdex[] = [];
    for (const ent of fs.readdirSync(this.installedRoot, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const manifestPath = path.join(this.installedRoot, ent.name, 'appearance.json');
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown;
        if (isInstalledPet(parsed)) out.push(parsed);
      } catch {
        // broken install folder: skip rather than break the whole catalog
      }
    }
    return out.sort((a, b) => a.displayName.localeCompare(b.displayName) || a.slug.localeCompare(b.slug));
  }

  private installCompiled(
    compiled: CompiledPetdex,
    sheetBytes: Buffer,
  ): { pet: InstalledPetdex; cached: boolean } {
    fs.mkdirSync(this.cacheRoot, { recursive: true });
    const cachePath = path.join(this.cacheRoot, `${compiled.sha256}.json`);
    let cached = false;
    if (fs.existsSync(cachePath)) {
      cached = true;
    } else {
      const record: CompiledPetdex = { ...compiled };
      writeUtf8NoBomAtomic(cachePath, `${JSON.stringify(record, null, 2)}\n`);
    }
    const dir = path.join(this.installedRoot, compiled.slug);
    fs.mkdirSync(dir, { recursive: true });
    writeUtf8NoBom(path.join(dir, 'pet.json'), `${JSON.stringify({ name: compiled.name, displayName: compiled.displayName, spriteVersionNumber: compiled.spriteVersionNumber }, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, compiled.sheetFile), sheetBytes);
    const pet: InstalledPetdex = {
      id: compiled.id,
      slug: compiled.slug,
      name: compiled.name,
      displayName: compiled.displayName,
      spriteVersionNumber: compiled.spriteVersionNumber,
      mime: compiled.mime,
      sheetFile: compiled.sheetFile,
      width: compiled.width,
      height: compiled.height,
      columns: compiled.columns,
      rows: compiled.rows,
      cellWidth: compiled.cellWidth,
      cellHeight: compiled.cellHeight,
      sha256: compiled.sha256,
      compiledAt: compiled.compiledAt,
      installedAt: this.now().toISOString(),
    };
    writeUtf8NoBomAtomic(path.join(dir, 'appearance.json'), `${JSON.stringify(pet, null, 2)}\n`);
    return { pet, cached };
  }

  public installFromFolder(folderPath: string): { pet: InstalledPetdex; cached: boolean } {
    const dir = path.resolve(String(folderPath ?? ''));
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      throw new Error('Invalid package: select a folder that contains pet.json and spritesheet.webp or spritesheet.png');
    }
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile());
    const byLower = new Map<string, string>();
    for (const e of entries) byLower.set(e.name.toLowerCase(), path.join(dir, e.name));
    const petJsonPath = byLower.get('pet.json');
    if (!petJsonPath) throw new Error('Invalid package: pet.json is missing');
    const sheets = [
      byLower.get('spritesheet.webp') ? { file: 'spritesheet.webp', abs: byLower.get('spritesheet.webp')! } : null,
      byLower.get('spritesheet.png') ? { file: 'spritesheet.png', abs: byLower.get('spritesheet.png')! } : null,
    ].filter((s): s is { file: string; abs: string } => Boolean(s));
    if (sheets.length === 0) throw new Error('Invalid package: spritesheet.webp or spritesheet.png is missing');
    if (sheets.length > 1) throw new Error('Invalid package: exactly one spritesheet (spritesheet.webp OR spritesheet.png) is allowed');
    const petStat = fs.statSync(petJsonPath);
    if (petStat.size > PETDEX_MAX_PET_JSON_BYTES) throw new Error('Invalid pet.json: file is too large');
    const sheetStat = fs.statSync(sheets[0].abs);
    if (sheetStat.size > PETDEX_MAX_SPRITESHEET_BYTES) throw new Error('Invalid spritesheet: file is too large');
    const petJson = fs.readFileSync(petJsonPath, 'utf8');
    const sheetBytes = fs.readFileSync(sheets[0].abs);
    const compiled = compilePetdexPackage({ petJson, sheetFile: sheets[0].file, sheetBytes, now: this.now() });
    return this.installCompiled(compiled, sheetBytes);
  }

  public async installFromZip(zipPath: string): Promise<{ pet: InstalledPetdex; cached: boolean }> {
    const file = path.resolve(String(zipPath ?? ''));
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new Error('Invalid package: select a .zip file that contains pet.json and one spritesheet');
    }
    const zipStat = fs.statSync(file);
    if (zipStat.size > PETDEX_MAX_ZIP_BYTES) {
      throw new Error(`Invalid package: archive is larger than ${Math.round(PETDEX_MAX_ZIP_BYTES / 1024 / 1024)} MB`);
    }
    const JSZip = loadVendoredJSZip() as unknown as { loadAsync(data: Buffer): Promise<ZipArchive> };
    let archive: ZipArchive;
    try {
      archive = await JSZip.loadAsync(fs.readFileSync(file));
    } catch {
      throw new Error('Invalid package: the file is not a readable zip archive');
    }
    const entries = Object.values(archive.files)
      .filter((e): e is ZipEntry => Boolean(e) && !e!.dir && !e!.name.startsWith('__MACOSX/'))
      .map((e) => ({ entry: e, norm: e.name.replace(/\\/g, '/') }));
    const petEntries = entries.filter((x) => x.norm.split('/').pop()!.toLowerCase() === 'pet.json');
    if (petEntries.length === 0) throw new Error('Invalid package: pet.json is missing in the archive');
    const chosen =
      petEntries.length === 1
        ? petEntries[0]
        : (petEntries.find((x) => x.norm === 'pet.json') ?? petEntries[0]);
    const parent = chosen.norm.includes('/') ? chosen.norm.slice(0, chosen.norm.lastIndexOf('/') + 1) : '';
    const inSameFolder = entries.filter((x) => {
      const slash = x.norm.lastIndexOf('/');
      const dir = slash >= 0 ? x.norm.slice(0, slash + 1) : '';
      return dir === parent;
    });
    const sheetEntries = inSameFolder.filter((x) => {
      const base = x.norm.split('/').pop()!.toLowerCase();
      return base === 'spritesheet.webp' || base === 'spritesheet.png';
    });
    if (sheetEntries.length === 0) throw new Error('Invalid package: spritesheet.webp or spritesheet.png is missing in the archive');
    if (sheetEntries.length > 1) throw new Error('Invalid package: exactly one spritesheet (spritesheet.webp OR spritesheet.png) is allowed');
    const sheetEntry = sheetEntries[0];
    const sheetBase = sheetEntry.norm.split('/').pop()!;
    const sheetName = sheetBase.toLowerCase() === 'spritesheet.png' ? 'spritesheet.png' : 'spritesheet.webp';
    const declaredSheet = sheetEntry.entry._data?.uncompressedSize;
    if (typeof declaredSheet === 'number' && declaredSheet > PETDEX_MAX_SPRITESHEET_BYTES) {
      throw new Error('Invalid spritesheet: file is too large');
    }
    const declaredPet = chosen.entry._data?.uncompressedSize;
    if (typeof declaredPet === 'number' && declaredPet > PETDEX_MAX_PET_JSON_BYTES) {
      throw new Error('Invalid pet.json: file is too large');
    }
    const petJson = (await chosen.entry.async('nodebuffer')).toString('utf8');
    const sheetBytes = await sheetEntry.entry.async('nodebuffer');
    if (sheetBytes.length > PETDEX_MAX_SPRITESHEET_BYTES) throw new Error('Invalid spritesheet: file is too large');
    const compiled = compilePetdexPackage({ petJson, sheetFile: sheetName, sheetBytes, now: this.now() });
    return this.installCompiled(compiled, sheetBytes);
  }

  public remove(idOrSlug: string): boolean {
    const slug = cleanSlug(idOrSlug);
    const dir = path.join(this.installedRoot, slug);
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  }

  public getInstalled(idOrSlug: string): InstalledPetdex | null {
    const slug = cleanSlug(idOrSlug);
    const manifestPath = path.join(this.installedRoot, slug, 'appearance.json');
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown;
      return isInstalledPet(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  public sheetDataUrl(idOrSlug: string): { pet: InstalledPetdex; dataUrl: string } | null {
    const pet = this.getInstalled(idOrSlug);
    if (!pet) return null;
    const sheetPath = path.join(this.installedRoot, pet.slug, pet.sheetFile);
    try {
      const bytes = fs.readFileSync(sheetPath);
      return { pet, dataUrl: `data:${pet.mime};base64,${bytes.toString('base64')}` };
    } catch {
      return null;
    }
  }
}
