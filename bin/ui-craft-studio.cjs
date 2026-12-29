#!/usr/bin/env node
'use strict';

const { scanProjectCodebase } = require('../lib/project-scanner.cjs');
const { listDesignCatalog, researchDesignEcosystem } = require('../lib/craft-research.cjs');
const { DesignStore, defaultStudioHome } = require('../lib/store.cjs');
const { createDesignWebServer } = require('../lib/studio-web.cjs');
const { installStudioClients, checkStudioStatus } = require('../lib/installers.cjs');
const { version: PACKAGE_VERSION } = require('../package.json');

const VALUE_OPTIONS = {
  '--project': 'projectPath',
  '--name': 'appName',
  '--platforms': 'platforms',
  '--direction': 'direction',
  '--research': 'research',
  '--out': 'targetDir',
  '--port': 'port',
  '--clients': 'clients'
};

function parseArgs(argv) {
  const [cmd = 'help', ...rest] = argv;
  const opts = {
    cmd,
    positional: [],
    projectPath: null,
    appName: '',
    platforms: null,
    direction: null,
    research: null,
    targetDir: null,
    port: 4322,
    clients: null,
    offline: false,
    json: false
  };
  let positionalOnly = false;
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (positionalOnly) { opts.positional.push(a); continue; }
    if (a === '--') { positionalOnly = true; continue; }
    if (a === '--offline') { opts.offline = true; continue; }
    if (a === '--json') { opts.json = true; continue; }
    const eq = a.indexOf('=');
    const flag = eq > 0 ? a.slice(0, eq) : a;
    if (Object.hasOwn(VALUE_OPTIONS, flag)) {
      let value = eq > 0 ? a.slice(eq + 1) : rest[i + 1];
      if (value === undefined || value === '' || (eq < 0 && value.startsWith('--'))) {
        throw new Error(`Missing value for ${flag}.`);
      }
      if (eq < 0) i += 1;
      const key = VALUE_OPTIONS[flag];
      if (key === 'platforms' || key === 'clients') {
        opts[key] = value.split(',').map((v) => v.trim()).filter(Boolean);
        if (opts[key].length === 0) throw new Error(`Missing value for ${flag}.`);
      } else if (key === 'port') {
        const port = Number(value);
        if (!Number.isInteger(port) || port < 0 || port > 65535) {
          throw new Error(`Invalid --port value: ${value}. Expected an integer between 0 and 65535.`);
        }
        opts.port = port;
      } else {
        opts[key] = value;
      }
      continue;
    }
    if (a.startsWith('-')) throw new Error(`Unknown option: ${a}. Run "ui-craft-studio --help" for usage.`);
    opts.positional.push(a);
  }
  return opts;
}

function printUsage() {
  console.log([
    'Usage: ui-craft-studio <command> [options]',
    '',
    'Commands:',
    '  analyze <projectDir>     Inspect codebase stack, tokens, DESIGN.md, routes, and components',
    '  research <query>         Research UI/UX patterns, anti-slop rules, and GitHub skills/repos',
    '  design "<brief>"         Study project (--project), compile DESIGN.md + interactive prototype + code',
    '  variant <jobId>          Generate a fresh aesthetic/layout variant for an existing job',
    '  audit <jobId>            Inspect Anti-AI-Slop & WCAG contrast scorecard for a job',
    '  export <jobId>           Write DESIGN.md, prototype.html, and tokens.css to --out or project dir',
    '  catalog [category]       Browse directions | platforms | states | githubEcosystem | antiSlopBanList',
    '  web                      Launch Local Multi-Viewport Interactive Workbench (port 4322)',
    '  mcp                      Start stdio MCP Server',
    '  install                  Install MCP + SKILL.md across Codex, Gemini CLI, Claude Code, Claude Desktop',
    '  status                   Check MCP + Skill installation status',
    '  --version, -v            Print the package version',
    '  --help, -h               Show this usage'
  ].join('\n'));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.cmd === '--version' || opts.cmd === '-v' || opts.cmd === 'version') {
    console.log(PACKAGE_VERSION);
    return;
  }
  if (opts.cmd === 'help' || opts.cmd === '--help' || opts.cmd === '-h') {
    printUsage();
    return;
  }
  if (opts.cmd === 'mcp') {
    require('./mcp-server.cjs');
    return;
  }
  if (opts.cmd === 'status') {
    console.log(JSON.stringify(checkStudioStatus(), null, 2));
    return;
  }
  if (opts.cmd === 'install') {
    console.log(JSON.stringify(installStudioClients({ clientIds: opts.clients }), null, 2));
    return;
  }
  if (opts.cmd === 'catalog') {
    const cat = opts.positional[0] || 'all';
    console.log(JSON.stringify(listDesignCatalog({ category: cat }), null, 2));
    return;
  }
  if (opts.cmd === 'analyze') {
    const target = opts.positional[0] || opts.projectPath || '.';
    console.log(JSON.stringify(scanProjectCodebase(target), null, 2));
    return;
  }
  if (opts.cmd === 'research') {
    const query = opts.positional.join(' ').trim() || opts.research;
    const store = new DesignStore(defaultStudioHome());
    const res = await researchDesignEcosystem({ query, liveWeb: !opts.offline, studioHome: store.studioHome });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (opts.cmd === 'design') {
    const brief = opts.positional.join(' ').trim();
    if (!brief) throw new Error('Missing "<brief>". Usage: ui-craft-studio design "<brief>" [--project <dir>]');
    const store = new DesignStore(defaultStudioHome());
    const researchInsights = opts.research
      ? await researchDesignEcosystem({ query: opts.research, liveWeb: !opts.offline, studioHome: store.studioHome })
      : null;
    const job = store.createDesignJob({
      brief,
      appName: opts.appName,
      projectPath: opts.projectPath,
      platforms: opts.platforms,
      directionId: opts.direction,
      researchInsights
    });
    if (opts.json) {
      console.log(JSON.stringify(job, null, 2));
      return;
    }
    console.log(`Design Job ${job.id} | App: ${job.appName} | Direction: ${job.direction.name}`);
    console.log(`Anti-Slop Audit: ${job.audit.overallScore}/10 (${job.audit.verdict})`);
    console.log(`Artifacts: ${store.jobDir(job.id)}`);
    return;
  }
  if (opts.cmd === 'variant') {
    const jobId = opts.positional[0];
    if (!jobId) throw new Error('Missing <jobId>.');
    const store = new DesignStore(defaultStudioHome());
    const job = store.regenerateVariant(jobId, { directionId: opts.direction, platforms: opts.platforms });
    console.log(JSON.stringify({ jobId: job.id, directionId: job.directionId, audit: job.audit }, null, 2));
    return;
  }
  if (opts.cmd === 'audit') {
    const jobId = opts.positional[0];
    if (!jobId) throw new Error('Missing <jobId>.');
    const store = new DesignStore(defaultStudioHome());
    console.log(JSON.stringify(store.readJob(jobId).audit, null, 2));
    return;
  }
  if (opts.cmd === 'export') {
    const jobId = opts.positional[0];
    if (!jobId) throw new Error('Missing <jobId>.');
    const store = new DesignStore(defaultStudioHome());
    console.log(JSON.stringify(store.exportToProject(jobId, opts.targetDir), null, 2));
    return;
  }
  if (opts.cmd === 'web') {
    const store = new DesignStore(defaultStudioHome());
    const web = createDesignWebServer({ store, port: opts.port });
    const info = await web.listen();
    console.log(`UI Craft Studio Workbench running at ${info.url} (home: ${store.studioHome})`);
    return;
  }
  throw new Error(`Unknown command: ${opts.cmd}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
