import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { EXT_TO_LANGUAGE, TreeSitterGraphIndexer } from '../index.js';

const LANGUAGE_SAMPLES: Array<{ file: string; wasm?: string; code: string }> = [
  { file: 'app.ts', wasm: 'tree-sitter-typescript.wasm', code: 'import { z } from "zod";\nexport class Api { run(): void { helper(); } }\n' },
  { file: 'view.tsx', wasm: 'tree-sitter-tsx.wasm', code: 'import React from "react";\nexport function Btn() { return <button onClick={save}>OK</button>; }\n' },
  { file: 'mod.js', wasm: 'tree-sitter-javascript.wasm', code: 'import fs from "fs";\nfunction run() { return fs.readFileSync("a"); }\n' },
  { file: 'app.py', wasm: 'tree-sitter-python.wasm', code: 'import os\nclass Repo:\n    def run(self):\n        return os.getcwd()\n' },
  { file: 'main.go', wasm: 'tree-sitter-go.wasm', code: 'package main\nimport "fmt"\ntype Server struct{}\nfunc (s *Server) Start() { fmt.Println("ok") }\n' },
  { file: 'lib.rs', wasm: 'tree-sitter-rust.wasm', code: 'use std::fs;\nstruct Config { port: u16 }\nfn start() { println!("hi"); }\n' },
  { file: 'Pay.java', wasm: 'tree-sitter-java.wasm', code: 'import java.util.List;\npublic class Pay { public void charge() { log(); } }\n' },
  { file: 'Auth.cs', wasm: 'tree-sitter-c_sharp.wasm', code: 'using System;\npublic class Auth { public void Login() { Console.WriteLine("ok"); } }\n' },
  { file: 'Controller.php', wasm: 'tree-sitter-php.wasm', code: '<?php\nuse App\\Service;\nclass Controller { public function index() { return view(); } }\n' },
  { file: 'Repo.kt', wasm: 'tree-sitter-kotlin.wasm', code: 'import kotlin.math.max\nclass Repo { fun load() { println("ok") } }\n' },
  { file: 'Auth.swift', wasm: 'tree-sitter-swift.wasm', code: 'import Foundation\nprotocol AuthProto { func verify() }\nclass Auth: AuthProto { func verify() { print("ok") } }\n' },
  { file: 'repo.dart', wasm: 'tree-sitter-dart.wasm', code: 'import "package:app/main.dart";\nclass UserRepo { void fetchUser() { print("ok"); } }\n' },
  { file: 'worker.rb', wasm: 'tree-sitter-ruby.wasm', code: 'require "json"\nclass Worker\n  def perform(x)\n    puts JSON.generate(x)\n  end\nend\n' },
  { file: 'math.c', wasm: 'tree-sitter-c.wasm', code: '#include <stdio.h>\nstruct User { int id; };\nint add(int a, int b) { return printf("%d", a + b); }\n' },
  { file: 'svc.cpp', wasm: 'tree-sitter-cpp.wasm', code: '#include <vector>\nclass Service { public: int run() { return helper(); } };\n' },
  { file: 'auth.m', wasm: 'tree-sitter-objc.wasm', code: '#import <Foundation/Foundation.h>\n@implementation Auth\n- (void)login { [self check]; }\n@end\n' },
  { file: 'Card.vue', wasm: 'tree-sitter-vue.wasm', code: '<template><div class="card"><span>{{ msg }}</span></div></template><script>export default { name: "Card" }</script>\n' },
  { file: 'Vault.sol', wasm: 'tree-sitter-solidity.wasm', code: 'pragma solidity ^0.8.20;\nimport "./IERC20.sol";\ncontract Vault { function withdraw() public { check(); } }\n' },
  { file: 'App.scala', wasm: 'tree-sitter-scala.wasm', code: 'import scala.util.Try\nobject App { def main(args: Array[String]): Unit = println("hi") }\n' },
  { file: 'user.ex', wasm: 'tree-sitter-elixir.wasm', code: 'defmodule App.User do\n  import Enum\n  def greet(name), do: IO.puts(name)\nend\n' },
  { file: 'Main.elm', wasm: 'tree-sitter-elm.wasm', code: 'module Main exposing (main)\nimport Html exposing (text)\ngreet name = text name\n' },
  { file: 'lib.ml', wasm: 'tree-sitter-ocaml.wasm', code: 'open Printf\nlet greet name = printf "%s" name\n' },
  { file: 'init.lua', wasm: 'tree-sitter-lua.wasm', code: 'local function parse(x) return decode(x) end\n' },
  { file: 'init.el', wasm: 'tree-sitter-elisp.wasm', code: '(require \'cl-lib)\n(defun greet (name) (message "Hello %s" name))\n' },
  { file: 'Auth.res', wasm: 'tree-sitter-rescript.wasm', code: 'open Belt\nlet compute = (x) => Js.log(x)\nmodule Auth = { let check = () => true }\n' },
  { file: 'sink.ql', wasm: 'tree-sitter-ql.wasm', code: 'import javascript\npredicate isSink(Expr e) { e.toString() = "eval" }\n' },
  { file: 'Lock.tla', wasm: 'tree-sitter-tlaplus.wasm', code: '---- MODULE Lock ----\nEXTENDS Naturals\nVARIABLE x\nInit == x = 0\n====\n' },
  { file: 'top.rdl', wasm: 'tree-sitter-systemrdl.wasm', code: 'addrmap top_map {\n  reg ctrl_reg { field { sw = rw; } en[1]; };\n};\n' },
  { file: 'main.zig', wasm: 'tree-sitter-zig.wasm', code: 'const std = @import("std");\npub fn main() void { std.debug.print("hi", .{}); }\n' },
  { file: 'view.erb', wasm: 'tree-sitter-embedded_template.wasm', code: '<%= render_partial("header") %>\n' },
  { file: 'ci.yml', wasm: 'tree-sitter-yaml.wasm', code: 'name: ci\non:\n  push:\n    branches: [main]\njobs:\n  build:\n    runs-on: ubuntu-latest\n' },
  { file: 'deploy.sh', wasm: 'tree-sitter-bash.wasm', code: 'deploy_app() { echo "deploying"; }\ndeploy_app\n' },
  { file: 'index.html', wasm: 'tree-sitter-html.wasm', code: '<div class="app"><script src="app.js"></script><button id="save">Go</button></div>\n' },
  { file: 'site.css', wasm: 'tree-sitter-css.wasm', code: '@import "base.css";\n.btn-primary { color: red; }\n' },
  { file: 'pkg.json', wasm: 'tree-sitter-json.wasm', code: '{"name": "codepulse", "scripts": {"build": "tsc"}}\n' },
  { file: 'Cargo.toml', wasm: 'tree-sitter-toml.wasm', code: '[package]\nname = "codepulse"\nversion = "3.1.3"\n' },
  { file: 'schema.sql', code: 'CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL);\n' }
];

test('EXT_TO_LANGUAGE maps every bundled tree-sitter-wasms grammar without missing entries', async () => {
  const wasmDir = TreeSitterGraphIndexer.resolveWasmDir();
  assert.ok(wasmDir, 'tree-sitter-wasms out directory resolved');
  const onDiskWasms = (await fs.readdir(wasmDir)).filter((f) => f.endsWith('.wasm') && f !== 'tree-sitter.wasm');
  const mappedWasms = new Set(Object.values(EXT_TO_LANGUAGE).map((m) => m.wasm).filter(Boolean));
  for (const w of onDiskWasms) {
    assert.ok(mappedWasms.has(w), `Missing EXT_TO_LANGUAGE mapping for bundled grammar ${w}`);
  }
  assert.equal(onDiskWasms.length, 36);
});

test('TreeSitterGraphIndexer parses and extracts real symbols across all 36 WASM grammars + SQL', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-all-wasm-'));
  const dbDistUrl = new URL('../db/database.js', import.meta.url).href;
  const indexerDistUrl = new URL('../graph/tree-sitter-indexer.js', import.meta.url).href;

  try {
    // Run 1 WASM grammar per bounded child process so Node 24 Emscripten WASM Isolate teardown never accumulates cross-grammar Zones on Windows
    const batchSize = 1;
    for (let start = 0, idx = 0; start < LANGUAGE_SAMPLES.length; start += batchSize, idx++) {
      const batch = LANGUAGE_SAMPLES.slice(start, start + batchSize);
      const batchDir = path.join(tmpDir, `batch-${idx}`);
      await fs.mkdir(batchDir, { recursive: true });
      for (const s of batch) {
        await fs.writeFile(path.join(batchDir, s.file), s.code, 'utf8');
      }

      const runnerScript = path.join(tmpDir, `run-${idx}.mjs`);
      await fs.writeFile(
        runnerScript,
        `import assert from 'node:assert/strict';
import path from 'node:path';
import { CodePulseDatabase } from ${JSON.stringify(dbDistUrl)};
import { TreeSitterGraphIndexer } from ${JSON.stringify(indexerDistUrl)};

const batchDir = ${JSON.stringify(batchDir)};
const files = ${JSON.stringify(batch.map((b) => b.file))};
const db = new CodePulseDatabase(path.join(batchDir, 'cp.db'));
try {
  const repo = db.upsertRepo({ name: 'polyglot', localPath: batchDir });
  const indexer = new TreeSitterGraphIndexer(db);
  const summary = await indexer.indexRepository(repo.id, batchDir, files);
  assert.equal(summary.reindexedFiles, files.length);
  const nodes = db.getAstNodesForRepo(repo.id);
  for (const f of files) {
    const fileNodes = nodes.filter((n) => n.file === f);
    assert.ok(fileNodes.length > 1, \`Expected symbols beyond module node for \${f}, got \${fileNodes.length}\`);
  }
} finally {
  db.close();
}
`,
        'utf8'
      );

      const res = spawnSync(
        process.execPath,
        ['--liftoff-only', '--no-concurrent-recompilation', '--v8-pool-size=1', '--max-semi-space-size=2', '--max-old-space-size=512', runnerScript],
        { encoding: 'utf8' }
      );
      assert.equal(res.status, 0, `Batch ${idx} (${batch.map((b) => b.file).join(', ')}) failed:\nSTDOUT: ${res.stdout}\nSTDERR: ${res.stderr}`);
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Structural AST .scm queries flag real sinks across JS/TS/TSX/Python/Go and ignore comments', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-ast-scm-'));
  const runnerScript = path.join(tmpDir, 'ast-queries.mjs');
  const distIndexUrl = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../index.js')).href;
  try {
    await fs.writeFile(
      runnerScript,
      `import assert from 'node:assert/strict';
import { runAstQueryRules } from ${JSON.stringify(distIndexUrl)};

const tsBad = [
  '// Comment mentioning db.query(\`SELECT * FROM users WHERE id = \${id}\`) and innerHTML = bad',
  'async function handler(req, res, db) {',
  '  const rows = await db.query(\`SELECT * FROM users WHERE id = \${req.params.id}\`);',
  '  el.innerHTML = req.body.bio;',
  '  if (req.headers["x-sig"] === expectedSignature) {}',
  '  try { await db.save(rows); } catch (err) {}',
  '  db.update(rows);',
  '  return rows;',
  '}'
].join('\\n');

const tsDiags = await runAstQueryRules('routes/auth.ts', tsBad);
const ids = new Set(tsDiags.map((d) => d.ruleId));
assert.ok(ids.has('CP-AST-SQLI-TEMPLATE'), 'Expected CP-AST-SQLI-TEMPLATE');
assert.ok(ids.has('CP-AST-XSS-INNERHTML'), 'Expected CP-AST-XSS-INNERHTML');
assert.ok(ids.has('CP-AST-TIMING-COMPARE'), 'Expected CP-AST-TIMING-COMPARE');
assert.ok(ids.has('CP-AST-EMPTY-CATCH'), 'Expected CP-AST-EMPTY-CATCH');
assert.ok(ids.has('CP-AST-UNAWAITED-MUTATION'), 'Expected CP-AST-UNAWAITED-MUTATION');
assert.equal(tsDiags.some((d) => d.lineStart === 1), false, 'Comment line must never trigger AST queries');

const tsxBad = \`import React, { useEffect } from 'react';
export function Widget({ html }) {
  useEffect(() => { window.addEventListener('resize', () => {}); }, []);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}\`;
const tsxDiags = await runAstQueryRules('components/Widget.tsx', tsxBad);
assert.ok(tsxDiags.some((d) => d.ruleId === 'CP-AST-REACT-USEEFFECT'));
assert.ok(tsxDiags.some((d) => d.ruleId === 'CP-AST-XSS-DANGEROUSLY'));

const pyBad = \`import subprocess, yaml, pickle
def run_job(cmd, payload, cursor, user_id):
    cursor.execute(f"SELECT * FROM users WHERE id = {user_id}")
    subprocess.run(cmd, shell=True)
    yaml.load(payload)
    pickle.loads(payload)
    try:
        do_work()
    except Exception:
        pass
\`;
const pyDiags = await runAstQueryRules('jobs/worker.py', pyBad);
const pyIds = new Set(pyDiags.map((d) => d.ruleId));
assert.ok(pyIds.has('CP-AST-SQLI-PY-FSTRING'));
assert.ok(pyIds.has('CP-AST-CMD-PY-SHELL'));
assert.ok(pyIds.has('CP-AST-INSECURE-YAML'));
assert.ok(pyIds.has('CP-AST-PICKLE-LOADS'));
assert.ok(pyIds.has('CP-AST-PY-BARE-EXCEPT'));

const goBad = \`package main
import ("fmt"; "os/exec")
func handler(db any, id string) {
  q := fmt.Sprintf("SELECT * FROM accounts WHERE id = %s", id)
  _ = exec.Command("sh", "-c", q)
}\`;
const goDiags = await runAstQueryRules('cmd/server.go', goBad);
const goIds = new Set(goDiags.map((d) => d.ruleId));
assert.ok(goIds.has('CP-AST-SQLI-GO-SPRINTF'));
assert.ok(goIds.has('CP-AST-CMD-GO-SH'));
`,
      'utf8'
    );
    const res = spawnSync(
      process.execPath,
      ['--liftoff-only', '--no-concurrent-recompilation', '--v8-pool-size=1', '--max-semi-space-size=2', '--max-old-space-size=512', runnerScript],
      { encoding: 'utf8' }
    );
    assert.equal(res.status, 0, `Structural AST queries failed:\nSTDOUT: ${res.stdout}\nSTDERR: ${res.stderr}`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
