'use strict';

const { execFileSync } = require('node:child_process');

function getInput(name, fallback = '') {
  const key = `INPUT_${name.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase()}`;
  return (process.env[key] || fallback).trim();
}

function run() {
  const mode = getInput('mode', 'debate');
  const aiProvider = getInput('aiProvider', 'pollinations-free');
  const aiApiKey = getInput('aiApiKey', '');
  const failOnBlocker = getInput('failOnBlocker', 'true') !== 'false';

  const env = {
    ...process.env,
    CODEPULSE_AI_PROVIDER: aiProvider,
    ...(aiApiKey ? { CODEPULSE_AI_API_KEY: aiApiKey } : {})
  };

  const base = process.env.SYSTEM_PULLREQUEST_TARGETBRANCH
    ? `origin/${process.env.SYSTEM_PULLREQUEST_TARGETBRANCH.replace(/^refs\/heads\//, '')}`
    : 'origin/main';

  const args = ['-y', '@codepulse-oss/cli@3.2.1', 'review', '--from', base, '--to', 'HEAD', '--mode', mode];
  if (failOnBlocker) args.push('--wait');

  execFileSync('npx', args, { stdio: 'inherit', env });
}

run();
