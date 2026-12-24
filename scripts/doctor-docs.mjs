#!/usr/bin/env node
/**
 * `docs-notary doctor` — is the system switched on in this repository?
 *
 * `check` answers whether the documents are valid. It cannot answer whether
 * anything ever runs `check`, and installs where nothing did were the ones
 * found with a red gate nobody had seen. This reads the setup and changes
 * nothing.
 *
 * Exit 1 when something is missing that makes the gate or the index useless,
 * 0 otherwise. A `warn` is a thing to look at and never fails.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readArgs } from './docs-args.mjs'
import { loadConfig } from './docs-config.mjs'
import { repoRoot } from './docs-fs.mjs'
import { runDirect, runMain } from './docs-run.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const PACKAGE = '@puralex/docs-notary'

/** A command that runs the gate itself. */
const GATE = /docs-notary["',\s]+check\b|check-docs\.mjs/

/** The part of AUTOMATION that git runs on the author's machine. The rest needs a CI service. */
const GIT_HOOK = /^(\.husky|\.githooks|\.pre-commit-config|\.?lefthook)/

/** Files that something other than a person runs. */
const AUTOMATION = [
  '.github/workflows', '.gitlab-ci.yml', '.gitlab', 'bitbucket-pipelines.yml', 'azure-pipelines.yml',
  '.circleci', 'Jenkinsfile', '.husky', '.githooks', '.pre-commit-config.yaml',
  'lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.lefthook.yaml',
]

const read = (file) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/** Every file under `path`, or `path` itself, relative to `root`. `.husky/_` is husky's own. */
function filesUnder(root, path) {
  const full = join(root, path)
  if (!existsSync(full)) return []
  let entries
  try {
    entries = readdirSync(full, { withFileTypes: true })
  } catch {
    return [path] // a file, not a directory
  }
  return entries.flatMap((entry) => (entry.name === '_' ? [] : filesUnder(root, `${path}/${entry.name}`)))
}

/** `package.json` at the root and in each direct child: the places an install is normally found. */
function packages(root) {
  const dirs = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
    .map((entry) => `${entry.name}/`)
  const out = []
  for (const dir of ['', ...dirs]) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8'))
      out.push({ file: `${dir}package.json`, pkg })
    } catch {
      // Absent, or not JSON: neither can wire anything.
    }
  }
  return out
}

/** Names of the scripts that end up running the gate, followed through `npm run x` chains. */
function gateScripts(pkg) {
  const scripts = Object.entries(pkg.scripts ?? {}).filter(([, command]) => typeof command === 'string')
  const names = new Set(scripts.filter(([, command]) => GATE.test(command)).map(([name]) => name))
  for (let size = -1; size !== names.size; ) {
    size = names.size
    for (const [name, command] of scripts) if (callsScript(command, names)) names.add(name)
  }
  return names
}

function callsScript(text, names) {
  return [...names].some((name) =>
    new RegExp(`\\b(?:npm|pnpm|yarn|bun)\\b[^\\n;&|]*\\s${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w:-])`).test(text),
  )
}

/** Lines that run something. A comment naming the gate is not a wire. */
const code = (text) => text.split('\n').filter((line) => !/^\s*(#|\/\/)/.test(line)).join('\n')

/**
 * @returns {{level: 'ok'|'warn'|'fail', topic: string, message: string}[]}
 */
export async function doctor(root, config = loadConfig(root)) {
  const findings = []
  const report = (level, topic, message) => findings.push({ level, topic, message })

  // 1. The tree is where the config says it is.
  const index = `${config.docsDir}/index.json`
  if (existsSync(join(root, index))) report('ok', 'docs', `${index} exists`)
  else {
    const others = otherIndexes(root, index)
    report(
      'fail',
      'docs',
      others.length > 0
        ? `no ${index}, but ${others.join(', ')} exists — set "docsDir" in docs-system.config.json`
        : `no ${index} — run \`docs-notary init\``,
    )
  }

  // 2. Something runs the gate without being asked.
  const found = packages(root)
  const names = new Set(found.flatMap(({ pkg }) => [...gateScripts(pkg)]))
  const automated = AUTOMATION.flatMap((path) => filesUnder(root, path))
  const wired = automated.filter((path) => {
    const text = code(read(join(root, path)))
    return GATE.test(text) || callsScript(text, names)
  })
  const chained = [...names].filter((name) => found.some(({ pkg }) => pkg.scripts?.[name] && !GATE.test(pkg.scripts[name])))
  const indirect = wired.length > 0 ? [] : runnersNaming(root, automated)
  if (wired.some((path) => GIT_HOOK.test(path))) report('ok', 'gate', `runs from ${wired.join(', ')}`)
  // A CI file is in the repository; whether the service runs it is not.
  else if (wired.length > 0) report('warn', 'gate', `runs from ${wired.join(', ')} — confirm CI is enabled for this project, or add a git hook`)
  else if (indirect.length > 0) report('warn', 'gate', `named in ${indirect.join(', ')}, but no CI file or git hook calls it directly — confirm something does`)
  else if (chained.length > 0) report('warn', 'gate', `runs only when someone runs ${chained.join(', ')} — add it to CI or a git hook`)
  else report('fail', 'gate', 'nothing runs `docs-notary check` — add it to CI or a git hook; a script alone enforces nothing')

  // 3. Which engine, and is a vendored copy behind this one.
  const vendored = join(root, 'scripts', 'check-docs.mjs')
  const self = found.some(({ file, pkg }) => file === 'package.json' && pkg.name === PACKAGE)
  if (existsSync(vendored) && !self) {
    if (HERE === join(root, 'scripts')) {
      report('warn', 'engine', `vendored in scripts/ — run \`npx ${PACKAGE} doctor\` to compare it with the published version`)
    } else {
      const behind = readdirSync(HERE)
        .filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))
        .filter((name) => read(join(root, 'scripts', name)) !== read(join(HERE, name)))
      if (behind.length === 0) report('ok', 'engine', 'the vendored copy in scripts/ matches this version')
      else report('warn', 'engine', `the vendored copy in scripts/ differs from this version in ${behind.length} file(s) — replace it with the package`)
    }
  } else if (!self) {
    const dependency = found.find(({ pkg }) => pkg.dependencies?.[PACKAGE] ?? pkg.devDependencies?.[PACKAGE])
    if (dependency) report('ok', 'engine', `${PACKAGE} is a dependency in ${dependency.file}`)
    else report('warn', 'engine', `${PACKAGE} is in no package.json, so every run may use a different version`)
  }

  // 4. The Claude Code hooks are silent, by design, when they find no engine.
  const engine = await hookEngine(root)
  if (engine) report('ok', 'hooks', `the plugin hooks run the installed ${JSON.parse(read(join(engine, 'package.json'))).version}`)
  else if (!self) report('warn', 'hooks', `the plugin hooks find no engine and stay silent — install ${PACKAGE} in this repository`)

  return findings
}

/** Tracked `index.json` files this system generated, other than the configured one. */
function otherIndexes(root, expected) {
  try {
    return execFileSync('git', ['ls-files', '--', '*/index.json'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      .split('\n')
      .filter((path) => path && path !== expected && read(join(root, path)).includes('"generated": "scripts/gen-docs-index.mjs"'))
  } catch {
    return []
  }
}

/** Tracked scripts that name the gate: a local runner CI may call under another name. */
function runnersNaming(root, automated) {
  try {
    return execFileSync(
      'git',
      ['grep', '-lE', 'docs-notary|lint:docs|check-docs\\.mjs', '--', '*.mjs', '*.cjs', '*.js', '*.ts', '*.sh', '*.py', 'Makefile', 'justfile'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )
      .split('\n')
      .filter((path) => path && !automated.includes(path))
      // A vendored copy names itself in its own comments.
      .filter((path) => !existsSync(join(HERE, path.replace(/^scripts\//, ''))))
      .slice(0, 3)
  } catch {
    return []
  }
}

/** The engine the plugin hooks would pick. `hooks/` is absent from a vendored copy. */
async function hookEngine(root) {
  try {
    const { hostEngine } = await import(new URL('../hooks/engine.mjs', import.meta.url))
    return hostEngine(root)
  } catch {
    return null
  }
}

export function printFindings(findings) {
  for (const { level, topic, message } of findings) console.log(`${level.padEnd(4)} ${topic}: ${message}`)
}

export async function main() {
  readArgs('doctor', 'doctor', {})
  const findings = await doctor(repoRoot())
  printFindings(findings)
  if (findings.some(({ level }) => level === 'fail')) process.exitCode = 1
}

if (runDirect(import.meta.url)) runMain(main)
