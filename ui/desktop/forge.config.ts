const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');
const { resolve, dirname, join } = require('path');
const fs = require('fs');

// Skein: node-pty is external to the main bundle (native ConPTY addon) and must ship next to it.
function nodePtyDir() {
  return dirname(require.resolve('node-pty/package.json', { paths: [__dirname] }));
}

const isLinuxVulkanBuild = process.env.GOOSE_DESKTOP_LINUX_VARIANT === 'vulkan';

let cfg = {
  // The .node addon cannot load from inside app.asar.
  asar: { unpack: '**/node_modules/node-pty/**' },
  // Skein MCP servers, starter skills and the plugin template are run or copied from process.resourcesPath.
  extraResource: [
    'src/bin',
    'src/images',
    'src/app-update.yml',
    'resources/mcp-servers',
    'resources/starter-skills',
    'resources/plugin-template',
    'resources/browser-companion',
    'resources/native-messaging-host',
  ],
  // The Vite plugin keeps only .vite; Skein also needs node-pty (copied in packageAfterCopy).
  ignore: (file) => !!file && !file.startsWith('/.vite'),
  icon: 'src/images/icon',
  appCopyright: 'Copyright © 2026 Bbotirov',
  win32metadata: {
    CompanyName: 'Bbotirov',
    FileDescription: 'Skein: local desktop agent workbench on the Goose engine',
    ProductName: 'Skein',
    InternalName: 'Skein',
    OriginalFilename: 'Skein.exe',
  },
  // Windows specific configuration
  win32: {
    icon: 'src/images/icon.ico',
    certificateFile: process.env.WINDOWS_CERTIFICATE_FILE,
    signingRole: process.env.WINDOW_SIGNING_ROLE,
    rfc3161TimeStampServer: 'http://timestamp.digicert.com',
    signWithParams: '/fd sha256 /tr http://timestamp.digicert.com /td sha256',
  },
  // Protocol registration
  protocols: [
    {
      name: 'GooseProtocol',
      schemes: ['goose'],
    },
  ],
  // macOS Info.plist extensions for drag-and-drop support
  extendInfo: {
    // Document types for drag-and-drop support onto dock icon
    CFBundleDocumentTypes: [
      {
        CFBundleTypeName: 'Folders',
        CFBundleTypeRole: 'Viewer',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: ['public.directory', 'public.folder'],
      },
    ],
    // Usage descriptions for macOS TCC (Transparency, Consent, and Control)
    NSMicrophoneUsageDescription:
      'Goose needs access to your microphone for voice dictation.',
    NSAppleEventsUsageDescription:
      'Goose needs access to send Apple Events to control other apps on your behalf.',
  },
};

// macOS code signing and notarization via Electron Forge
// Activated when APPLE_TEAM_ID is set (CI signing builds)
if (process.env.APPLE_TEAM_ID) {
  cfg.osxSign = {
    keychain: process.env.KEYCHAIN_PATH || undefined,
    entitlements: 'entitlements.plist',
    'entitlements-inherit': 'entitlements.plist',
  };
  cfg.osxNotarize = {
    appleId: process.env.APPLE_ID,
    appleIdPassword: process.env.APPLE_ID_PASSWORD,
    teamId: process.env.APPLE_TEAM_ID,
  };
}

module.exports = {
  packagerConfig: cfg,
  rebuildConfig: {},
  hooks: {
    packageAfterCopy: async (_forgeConfig, buildPath) => {
      const src = nodePtyDir();
      const dest = join(buildPath, 'node_modules', 'node-pty');
      fs.cpSync(src, dest, {
        recursive: true,
        dereference: true,
        // Only the runtime: lib + the prebuild for this platform; no sources, deps or other platforms.
        filter: (p) => {
          const rel = p.slice(src.length).replace(/\\/g, '/');
          if (rel === '' || rel === '/package.json' || rel === '/LICENSE') return true;
          if (rel.startsWith('/lib')) return !rel.includes('.test.');
          if (rel === '/prebuilds') return true;
          if (rel.startsWith('/prebuilds/')) return rel.startsWith(`/prebuilds/${process.platform}-${process.arch}`);
          return false;
        },
      });
    },
    // extraResource copies src/bin as is; its upstream vitest file must not ship (S19-D).
    postPackage: async (_forgeConfig, { outputPaths }) => {
      for (const out of outputPaths) {
        const binDirs = [join(out, 'resources', 'bin'), join(out, `${cfg.name}.app`, 'Contents', 'Resources', 'bin')];
        for (const dir of binDirs) {
          if (!fs.existsSync(dir)) continue;
          for (const f of fs.readdirSync(dir)) if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(f)) fs.rmSync(join(dir, f), { force: true });
        }
      }
    },
    // Workaround for electron/forge#4444 (q leaves Electron running); remove once Forge releases #4437.
    postStart: async (_forgeConfig, appProcess) => {
      const forwardSigint = () => appProcess.kill('SIGINT');
      process.prependListener('SIGINT', forwardSigint);
      appProcess.once('exit', () => process.off('SIGINT', forwardSigint));
    },
  },
  publishers: [
    {
      name: '@electron-forge/publisher-github',
      config: {
        repository: {
          owner: process.env.GITHUB_OWNER || 'aaif-goose',
          name: process.env.GITHUB_REPO || 'goose',
        },
        prerelease: false,
        draft: true,
      },
    },
  ],
  makers: [
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin', 'win32', 'linux'],
      config: {
        arch: process.env.ELECTRON_ARCH === 'x64' ? ['x64'] : ['arm64'],
        options: {
          icon: 'src/images/icon.ico',
        },
      },
    },
    {
      name: '@electron-forge/maker-deb',
      config: {
        name: 'Goose',
        bin: 'Goose',
        maintainer: 'AAIF (Agentic AI Foundation)',
        homepage: 'https://goose-docs.ai/',
        categories: ['Development'],
        desktopTemplate: './forge.deb.desktop',
        options: {
          icon: 'src/images/icon.png',
          prefix: '/opt',
          ...(isLinuxVulkanBuild ? { depends: ['libvulkan1'] } : {}),
        },
      },
    },
    {
      name: '@electron-forge/maker-rpm',
      config: {
        name: 'Goose',
        bin: 'Goose',
        maintainer: 'AAIF (Agentic AI Foundation)',
        homepage: 'https://goose-docs.ai/',
        categories: ['Development'],
        desktopTemplate: './forge.rpm.desktop',
        options: {
          icon: 'src/images/icon.png',
          prefix: '/opt',
          ...(isLinuxVulkanBuild ? { requires: ['vulkan-loader'] } : {}),
        },
      },
    },
    {
      name: '@electron-forge/maker-flatpak',
      config: {
        options: {
          id: 'io.github.block.Goose', // NOTE: kept for backwards compat with existing installs
          categories: ['Development'],
          mimeType: ['x-scheme-handler/goose'],
          icon: {
            scalable: 'src/images/icon.svg',
            '512x512': 'src/images/icon-512.png',
          },
          homepage: 'https://goose-docs.ai/',
          runtimeVersion: '25.08',
          baseVersion: '25.08',
          bin: 'Goose',
          modules: [
            {
              name: 'libbz2-shim',
              buildsystem: 'simple',
              'build-commands': [
                // Create the lib directory in the app bundle
                'mkdir -p /app/lib',
                // Point to the actual library in the 25.08 runtime
                // We use a wildcard to handle multi-arch paths (x86_64-linux-gnu, etc)
                'ln -s $(find /usr/lib -name "libbz2.so.1" | head -n 1) /app/lib/libbz2.so.1.0',
              ],
            },
            {
              name: 'git',
              buildsystem: 'simple',
              'build-commands': [
                'mkdir -p /app/bin /app/libexec/git-core',
                'cp /usr/bin/git /app/bin/git',
                'cp /usr/libexec/git-core/git-remote-https /app/libexec/git-core/git-remote-https 2>/dev/null || true',
              ],
            },
          ],
          finishArgs: [
            '--share=ipc',
            '--socket=x11',
            '--socket=wayland',
            '--device=dri',
            '--share=network',
            '--filesystem=home',
            '--talk-name=org.freedesktop.Notifications',
            '--socket=session-bus',
            '--socket=system-bus',
            // This ensures the app looks in our shim folder first
            '--env=LD_LIBRARY_PATH=/app/lib',
            '--env=GIT_EXEC_PATH=/app/libexec/git-core',
          ],
        },
      },
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-vite',
      config: {
        build: [
          {
            entry: 'src/main.ts',
            config: 'vite.main.config.mts',
          },
          {
            entry: 'src/preload.ts',
            config: 'vite.preload.config.mts',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.renderer.config.mts',
          },
        ],
      },
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      // Skein runs its bundled MCP servers, hooks and plugin MCPs with the app binary as Node
      // (ELECTRON_RUN_AS_NODE=1) so a machine without Node.js still has them.
      [FuseV1Options.RunAsNode]: true,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
