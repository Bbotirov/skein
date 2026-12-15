import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSkill,
  ensureStarterSkills,
  getGooseConfigSkillsDir,
  getSkill,
  importSkillsFromFolder,
  listSkills,
  setSkillEnabled,
  syncSkillsToGooseRoot,
} from '../skillsHost';

describe('qoderBridge/skillsHost', () => {
  const tempDirs: string[] = [];

  const mkTmp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qoder-s16-skills-'));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('installs curated §7.3 starter pack without excluded skills and syncs to GOOSE_PATH_ROOT', () => {
    const root = mkTmp();
    const dataDir = path.join(root, 'data');
    const starterDir = path.resolve(__dirname, '..', '..', '..', 'resources', 'starter-skills');

    const count = ensureStarterSkills(dataDir, starterDir);
    expect(count).toBeGreaterThanOrEqual(30);

    const skills = listSkills(dataDir);
    const slugs = skills.map((s) => s.slug);

    // Must include key curated §7.3 skills across packs
    expect(slugs).toContain('code-review');
    expect(slugs).toContain('frontend-design');
    expect(slugs).toContain('backend-dev-guidelines');
    expect(slugs).toContain('playwright-frontend-testing');
    expect(slugs).toContain('brainstorming');
    expect(slugs).toContain('systematic-debugging');

    // Must NOT include excluded skills
    expect(slugs.some((s) => s.startsWith('threejs-'))).toBe(false);
    expect(slugs.some((s) => s.startsWith('video-'))).toBe(false);
    expect(slugs.some((s) => s.startsWith('cloudflare-'))).toBe(false);
    expect(slugs.some((s) => s.startsWith('cmd-'))).toBe(false);

    syncSkillsToGooseRoot(dataDir, root);
    const gooseSkillMd = path.join(getGooseConfigSkillsDir(root), 'code-review', 'SKILL.md');
    expect(fs.existsSync(gooseSkillMd)).toBe(true);
  });

  it('seeds the command pack once into a data dir seeded before it existed', () => {
    const root = mkTmp();
    const dataDir = path.join(root, 'data');
    const starterDir = path.resolve(__dirname, '..', '..', '..', 'resources', 'starter-skills');
    ensureStarterSkills(dataDir, starterDir);
    const skillsRoot = path.join(dataDir, 'skills');
    fs.rmSync(path.join(skillsRoot, 'commands'), { recursive: true, force: true });
    fs.rmSync(path.join(skillsRoot, '.starter-seeded-commands'), { force: true });
    fs.rmSync(path.join(skillsRoot, 'frontend', 'shadcn'), { recursive: true, force: true });

    expect(ensureStarterSkills(dataDir, starterDir)).toBe(15);
    const commands = listSkills(dataDir).filter((s) => s.pack === 'commands').map((s) => s.slug);
    expect(commands).toEqual(expect.arrayContaining(['plan', 'build', 'test', 'review', 'commit', 'pr', 'ship', 'deploy', 'debug', 'audit', 'checkpoint', 'handoff', 'docs', 'security-scan', 'deps']));
    expect(fs.existsSync(path.join(skillsRoot, 'frontend', 'shadcn'))).toBe(false);
    expect(ensureStarterSkills(dataDir, starterDir)).toBe(0);
  });

  it('migrates legacy late-pack markers once so newly added skills reach existing profiles', () => {
    const root = mkTmp();
    const dataDir = path.join(root, 'data');
    const starterDir = path.resolve(__dirname, '..', '..', '..', 'resources', 'starter-skills');
    ensureStarterSkills(dataDir, starterDir);
    const skillsRoot = path.join(dataDir, 'skills');
    const added = path.join(skillsRoot, 'browser', 'skein-browser-connector');
    fs.rmSync(added, { recursive: true, force: true });
    for (const p of ['browser', 'commands', 'office', 'wiki']) {
      fs.writeFileSync(path.join(skillsRoot, `.starter-seeded-${p}`), '2026-01-01T00:00:00.000Z\n');
    }

    expect(ensureStarterSkills(dataDir, starterDir)).toBe(1);
    expect(fs.existsSync(path.join(added, 'SKILL.md'))).toBe(true);
    expect(ensureStarterSkills(dataDir, starterDir)).toBe(0);

    // A skill deleted after the migration is not re-added.
    fs.rmSync(added, { recursive: true, force: true });
    expect(ensureStarterSkills(dataDir, starterDir)).toBe(0);
    expect(fs.existsSync(added)).toBe(false);
  });

  it('toggles skills on/off and removes disabled skills from Goose config/skills', () => {
    const root = mkTmp();
    const dataDir = path.join(root, 'data');

    createSkill(
      dataDir,
      {
        name: 'custom-audit',
        description: 'Run custom audit',
        body: '# Custom Audit\nCheck everything.',
      },
      root,
    );

    const gooseSkillDir = path.join(getGooseConfigSkillsDir(root), 'custom-audit');
    expect(fs.existsSync(path.join(gooseSkillDir, 'SKILL.md'))).toBe(true);

    const afterDisable = setSkillEnabled(dataDir, 'custom-audit', false, root);
    expect(afterDisable.find((s) => s.slug === 'custom-audit')?.enabled).toBe(false);
    expect(fs.existsSync(gooseSkillDir)).toBe(false);

    const afterEnable = setSkillEnabled(dataDir, 'custom-audit', true, root);
    expect(afterEnable.find((s) => s.slug === 'custom-audit')?.enabled).toBe(true);
    expect(fs.existsSync(path.join(gooseSkillDir, 'SKILL.md'))).toBe(true);
  });

  it('imports a skill folder (single or pack) and preserves UTF-8 without BOM', () => {
    const root = mkTmp();
    const dataDir = path.join(root, 'data');
    const importSrc = mkTmp();
    const singleSkillDir = path.join(importSrc, 'my-imported-skill');
    fs.mkdirSync(singleSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(singleSkillDir, 'SKILL.md'),
      'My Imported Skill\nAlways include S16_IMPORTED_MARKER.',
      'utf8',
    );

    const res = importSkillsFromFolder(dataDir, importSrc, root);
    expect(res.imported).toBe(1);

    const loaded = getSkill(dataDir, 'my-imported-skill');
    expect(loaded).not.toBeNull();
    expect(loaded?.pack).toBe('imported');
    expect(loaded?.enabled).toBe(true);
    expect(loaded?.body).toContain('S16_IMPORTED_MARKER');

    const syncedFile = path.join(getGooseConfigSkillsDir(root), 'my-imported-skill', 'SKILL.md');
    const rawBuf = fs.readFileSync(syncedFile);
    expect(rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf).toBe(false);
    expect(rawBuf.toString('utf8')).toContain('---');
  });
});
