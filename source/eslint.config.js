import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

// Futtatókörnyezeti globálisok a sima JS-fájlokra (a TS-fájlokon a no-undef ki van kapcsolva). A `globals` csomag nincs a
// függőségek között, ezért a használt neveket itt soroljuk fel (FELADAT#269, docs/specs/2026-11-29-eslint-figyelmeztetesek.md).
const readonly = (names) => Object.fromEntries(names.map((name) => [name, 'readonly']));
const webCommon = [
  'console', 'URL', 'URLSearchParams', 'fetch', 'Request', 'Response', 'Headers', 'AbortController', 'TextEncoder',
  'TextDecoder', 'atob', 'btoa', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask',
  'structuredClone', 'performance',
];
const nodeGlobals = readonly([
  ...webCommon, 'process', 'Buffer', 'global', 'setImmediate', 'clearImmediate', '__dirname', '__filename', 'require',
  'module', 'exports',
]);
const serviceWorkerGlobals = readonly([...webCommon, 'self', 'caches', 'clients', 'registration', 'indexedDB']);
const browserGlobals = readonly([
  'window', 'document', 'navigator', 'location', 'devicePixelRatio', 'matchMedia', 'requestAnimationFrame',
  'cancelAnimationFrame', 'PerformanceObserver', 'WebGLRenderingContext', 'WebGL2RenderingContext',
]);

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      // Leading underscore marks a binding that is deliberately unused
      // (Express `_req`/`_next`, destructuring-away a secret: `const { password: _, ...rest }`).
      '@typescript-eslint/no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
      }],
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'no-console': 'warn',
      'no-useless-assignment': 'warn',
      'no-useless-escape': 'warn',
      'no-constant-binary-expression': 'warn',
      // Vegyes destrukturálásnál (`let { s, t } = …`, ahol csak `s` kap új értéket) a const csak szétbontással érhető el;
      // ott a `let` marad (FELADAT#269).
      'prefer-const': ['warn', { destructuring: 'all' }],
      'preserve-caught-error': 'warn',
      // #310 class: hooks after an early return crash the page. exhaustive-deps
      // stays off — enabling it would flood the 0-warning gate without closing
      // the crash hole.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'off',
    }
  },
  {
    // CLI-szkriptek és tesztek: a konzolkimenet a termékük (táblázat, mérés, diagnosztika). A szerver-logger
    // (server/lib/logger.ts) a futó szerver naplója; ide cserélve a kimenet formája változna. A server/** és
    // client/src/** alatt a no-console figyelmeztetés marad (tests/eslint-config.test.ts őrzi).
    files: ['scripts/**', 'tests/**'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    ignores: ['client/**'],
    languageOptions: { globals: nodeGlobals },
  },
  {
    // A mérő a lapba injektált függvényeket is tartalmaz (page.evaluate), azok böngésző-globálisokat használnak.
    files: ['scripts/perf/measure-game-frames.mjs'],
    languageOptions: { globals: { ...nodeGlobals, ...browserGlobals } },
  },
  {
    files: ['client/public/service-worker.js'],
    languageOptions: { globals: serviceWorkerGlobals },
  }
);
