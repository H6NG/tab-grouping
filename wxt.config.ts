import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Not the default .output, because the Mac file picker hides folders that start with a dot.
  outDir: 'dist',
  manifest: {
    name: 'Tab cleanup',
    description: 'Shows what is in your tabs and groups, and moves or groups tabs across windows.',
    // Public key. It keeps the extension's ID the same if this folder moves.
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAo8IdYPtRybAVmWEikblEyGfvGmUFB8tOKPxD7ctzBfM7RReX1C2tC7CPUg859dHX5eZDqrhPHScYP77GjRfRN5itYAXuUjdrSBZL2NT+i/ve7o3SehK/qYG8WoeK27X6we+CBBNhNc7Y+2EQDUTdfeSCGmVdfhkHvkMgCHxpUgT4XjIHlThnNksSE4cRlggqBz/BBvu7WBJitV+p6bWhShqohOYRWrGtce5MrmT7MvVteC8CHexvslK6NXPT+Bgb0M+46FKnhYOsV9aVH6v6MSSp/5ihoUjexTms3JOGbFR3Fpa7DY8PJJ6N+uD+I0I5gAlCafiZ+2kjoCjmTS9UYQIDAQAB',
    minimum_chrome_version: '123',
    permissions: ['tabs', 'tabGroups', 'storage'],
    incognito: 'not_allowed',
    action: { default_title: 'Look at my tabs' },
    // Tab titles come from web pages, so block anything from loading. The only
    // place data can go is the Claude API, for Group with AI.
    content_security_policy: {
      extension_pages:
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src https://api.anthropic.com; base-uri 'none'; form-action 'none'; object-src 'none'",
    },
  },
  // The strict policy above would block live reload while developing.
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.command === 'serve') delete manifest.content_security_policy;
    },
  },
});
