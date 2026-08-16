import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, normalize, resolve } from 'node:path'
import { createInterface } from 'node:readline'

const SERVER_NAME = 'deepseek-harness-bridge'
const SERVER_VERSION = '0.1.0'
const MAX_TASKS = 20
const MAX_CONCURRENT_TASKS = 2
const MAX_OBJECTIVE_LENGTH = 20_000
const MAX_STDOUT_BYTES = 1_000_000
const MAX_STDERR_BYTES = 200_000
const DEFAULT_TIMEOUT_SECONDS = 1_800
const MIN_TIMEOUT_SECONDS = 30
const MAX_TIMEOUT_SECONDS = 7_200
const tasks = new Map()

function appendBounded(current, chunk, maximumBytes) {
  const next = current + chunk.toString('utf8')
  if (Buffer.byteLength(next, 'utf8') <= maximumBytes) {
    return { text: next, truncated: false }
  }
  const bytes = Buffer.from(next, 'utf8')
  return {
    text: bytes.subarray(bytes.length - maximumBytes).toString('utf8'),
    truncated: true,
  }
}

function publicTask(task, includeOutput = false) {
  const value = {
    taskId: task.id,
    status: task.status,
    workspace: task.workspace,
    permission: task.permission,
    startedAt: task.startedAt,
    endedAt: task.endedAt,
    elapsedMs: (task.endedAt === null ? Date.now() : Date.parse(task.endedAt)) - Date.parse(task.startedAt),
    pid: task.pid,
    exitCode: task.exitCode,
    signal: task.signal,
    timedOut: task.status === 'timed_out',
    cancelled: task.status === 'cancelled',
  }
  if (includeOutput) {
    value.stdout = task.stdout
    value.stderr = task.stderr
    value.stdoutTruncated = task.stdoutTruncated
    value.stderrTruncated = task.stderrTruncated
  }
  return value
}

function toolResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
    ...(isError ? { isError: true } : {}),
  }
}

function requireTask(taskId) {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw new TypeError('task_id must be a non-empty string')
  }
  const task = tasks.get(taskId)
  if (task === undefined) throw new Error(`Unknown DeepSeek Harness task: ${taskId}`)
  return task
}

function resolveWorkspace(input) {
  if (typeof input !== 'string' || input.trim().length === 0) {
    throw new TypeError('workspace must be a non-empty absolute directory path')
  }
  if (!isAbsolute(input)) throw new TypeError('workspace must be an absolute directory path')
  const candidate = normalize(resolve(input))
  if (!existsSync(candidate) || !statSync(candidate).isDirectory()) {
    throw new Error(`Workspace directory does not exist: ${candidate}`)
  }
  return realpathSync(candidate)
}

function harnessRepository() {
  const repository = process.env.DEEPSEEK_HARNESS_REPO
  if (typeof repository !== 'string' || repository.trim().length === 0) {
    throw new Error('DEEPSEEK_HARNESS_REPO is not configured')
  }
  return realpathSync(repository)
}

function harnessBin(repository) {
  const bin = join(repository, 'apps', 'cli', 'lib', 'bin.js')
  if (!existsSync(bin)) throw new Error(`Built DeepSeek Harness CLI was not found: ${bin}`)
  return bin
}

function prepareRuntimeFiles(taskId, permission, repository) {
  const sourceHome = resolve(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'))
  const sourceSettings = join(sourceHome, 'settings.yaml')
  const runtimeRoot = join(tmpdir(), SERVER_NAME)
  const runtimeDir = join(runtimeRoot, taskId)
  mkdirSync(runtimeDir, { recursive: true })
  const settingsPath = join(runtimeDir, 'settings.yaml')
  const overlayPath = join(runtimeDir, 'bridge.patch.yml')
  try {
    const requireFromHarness = createRequire(join(repository, 'package.json'))
    const yaml = requireFromHarness('js-yaml')
    const settings = existsSync(sourceSettings)
      ? (yaml.load(readFileSync(sourceSettings, 'utf8')) ?? {})
      : {}
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
      throw new Error(`DeepSeek Harness settings must be a YAML mapping: ${sourceSettings}`)
    }

    // Preserve model/provider choices but remove the persisted permission value;
    // this bridge pins permission independently for every new delegated session.
    delete settings.permission
    writeFileSync(settingsPath, yaml.dump(settings, { noRefs: true }), { encoding: 'utf8', mode: 0o600 })

    const overlay = [
      {
        id: 'settings',
        config: { path: settingsPath, watch: false },
      },
      {
        id: 'permission',
        config: {
          defaultPreset: permission,
          presets: {
            'read-only': { sandbox: 'read-only', approval: 'ask' },
            'workspace-write': { sandbox: 'workspace-write', approval: 'ask' },
          },
        },
      },
    ]
    writeFileSync(overlayPath, yaml.dump(overlay, { noRefs: true }), { encoding: 'utf8', mode: 0o600 })
    return { runtimeDir, settingsPath, overlayPath }
  } catch (error) {
    cleanupRuntimeFiles({ runtimeDir, settingsPath, overlayPath })
    throw error
  }
}

function cleanupRuntimeFiles(task) {
  for (const path of [task.overlayPath, task.settingsPath]) {
    if (typeof path !== 'string') continue
    try {
      if (existsSync(path)) unlinkSync(path)
    } catch {}
  }
  if (typeof task.runtimeDir === 'string') {
    try {
      if (existsSync(task.runtimeDir)) rmdirSync(task.runtimeDir)
    } catch {}
  }
}

function activeTasks() {
  return [...tasks.values()].filter(task => task.status === 'running')
}

function pruneTasks() {
  if (tasks.size < MAX_TASKS) return
  for (const task of tasks.values()) {
    if (task.status !== 'running') tasks.delete(task.id)
    if (tasks.size < MAX_TASKS) return
  }
}

function killTree(task) {
  if (task.child === null || task.child.exitCode !== null || task.pid === null) return Promise.resolve()
  if (process.platform !== 'win32') {
    task.child.kill('SIGTERM')
    setTimeout(() => {
      if (task.child !== null && task.child.exitCode === null) task.child.kill('SIGKILL')
    }, 2_000).unref()
    return Promise.resolve()
  }
  return new Promise(resolveKill => {
    const killer = spawn('taskkill.exe', ['/PID', String(task.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    })
    killer.once('error', () => resolveKill())
    killer.once('close', () => resolveKill())
  })
}

async function stopTask(task, status) {
  if (task.status !== 'running') return
  task.status = status
  task.endedAt = new Date().toISOString()
  if (task.timer !== null) clearTimeout(task.timer)
  await killTree(task)
  cleanupRuntimeFiles(task)
}

function startTask(args) {
  if (typeof args.objective !== 'string' || args.objective.trim().length === 0) {
    throw new TypeError('objective must be a non-empty string')
  }
  if (args.objective.length > MAX_OBJECTIVE_LENGTH) {
    throw new RangeError(`objective exceeds ${MAX_OBJECTIVE_LENGTH} characters`)
  }
  const workspace = resolveWorkspace(args.workspace)
  const permission = args.permission ?? 'read-only'
  if (permission !== 'read-only' && permission !== 'workspace-write') {
    throw new TypeError('permission must be read-only or workspace-write')
  }
  const timeoutSeconds = args.timeout_seconds ?? DEFAULT_TIMEOUT_SECONDS
  if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < MIN_TIMEOUT_SECONDS || timeoutSeconds > MAX_TIMEOUT_SECONDS) {
    throw new RangeError(`timeout_seconds must be an integer from ${MIN_TIMEOUT_SECONDS} to ${MAX_TIMEOUT_SECONDS}`)
  }
  const running = activeTasks()
  if (running.length >= MAX_CONCURRENT_TASKS) {
    throw new Error(`The bridge already has ${MAX_CONCURRENT_TASKS} running tasks`)
  }
  const workspaceConflict = running.some(task => (
    task.workspace.toLowerCase() === workspace.toLowerCase()
    && (task.permission === 'workspace-write' || permission === 'workspace-write')
  ))
  if (workspaceConflict) throw new Error('A conflicting task is already running in this workspace')

  pruneTasks()
  const repository = harnessRepository()
  const task = {
    id: randomUUID(),
    status: 'running',
    workspace,
    permission,
    startedAt: new Date().toISOString(),
    endedAt: null,
    pid: null,
    exitCode: null,
    signal: null,
    stdout: '',
    stderr: '',
    stdoutTruncated: false,
    stderrTruncated: false,
    child: null,
    timer: null,
    runtimeDir: null,
    settingsPath: null,
    overlayPath: null,
  }

  const runtime = prepareRuntimeFiles(task.id, permission, repository)
  task.runtimeDir = runtime.runtimeDir
  task.settingsPath = runtime.settingsPath
  task.overlayPath = runtime.overlayPath
  tasks.set(task.id, task)
  const child = spawn(process.execPath, [harnessBin(repository), '--profile', 'headless', '--patch', runtime.overlayPath, args.objective], {
    cwd: workspace,
    env: { ...process.env, DSH_PERMISSION_MODE: permission },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  task.child = child
  task.pid = child.pid ?? null
  task.timer = setTimeout(() => {
    void stopTask(task, 'timed_out')
  }, timeoutSeconds * 1_000)
  task.timer.unref()

  child.stdout.on('data', chunk => {
    const appended = appendBounded(task.stdout, chunk, MAX_STDOUT_BYTES)
    task.stdout = appended.text
    task.stdoutTruncated ||= appended.truncated
  })
  child.stderr.on('data', chunk => {
    const appended = appendBounded(task.stderr, chunk, MAX_STDERR_BYTES)
    task.stderr = appended.text
    task.stderrTruncated ||= appended.truncated
  })
  child.once('error', error => {
    task.stderr += `${task.stderr.length === 0 ? '' : '\n'}${error.message}`
    if (task.status === 'running') {
      task.status = 'failed'
      task.endedAt = new Date().toISOString()
    }
    if (task.timer !== null) clearTimeout(task.timer)
    cleanupRuntimeFiles(task)
  })
  child.once('close', (code, signal) => {
    task.exitCode = code
    task.signal = signal
    if (task.timer !== null) clearTimeout(task.timer)
    if (task.status === 'running') {
      task.status = code === 0 ? 'completed' : 'failed'
      task.endedAt = new Date().toISOString()
    }
    task.child = null
    cleanupRuntimeFiles(task)
  })

  return publicTask(task)
}

const tools = [
  {
    name: 'deepseek_harness_run',
    description: 'Start one bounded DeepSeek Harness coding task in the background. Defaults to read-only; select workspace-write only for user-authorized implementation.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['objective', 'workspace'],
      properties: {
        objective: { type: 'string', minLength: 1, maxLength: MAX_OBJECTIVE_LENGTH },
        workspace: { type: 'string', minLength: 1, description: 'Existing absolute workspace directory.' },
        permission: { type: 'string', enum: ['read-only', 'workspace-write'], default: 'read-only' },
        timeout_seconds: { type: 'integer', minimum: MIN_TIMEOUT_SECONDS, maximum: MAX_TIMEOUT_SECONDS, default: DEFAULT_TIMEOUT_SECONDS },
      },
    },
  },
  {
    name: 'deepseek_harness_status',
    description: 'Return lifecycle status and timing for a DeepSeek Harness task.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: { task_id: { type: 'string', minLength: 1 } } },
  },
  {
    name: 'deepseek_harness_result',
    description: 'Return current status plus captured stdout and stderr for a DeepSeek Harness task.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: { task_id: { type: 'string', minLength: 1 } } },
  },
  {
    name: 'deepseek_harness_cancel',
    description: 'Cancel one running DeepSeek Harness task and terminate its exact child process tree.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: { task_id: { type: 'string', minLength: 1 } } },
  },
]

async function callTool(name, args) {
  if (name === 'deepseek_harness_run') return toolResult(startTask(args ?? {}))
  const task = requireTask(args?.task_id)
  if (name === 'deepseek_harness_status') return toolResult(publicTask(task))
  if (name === 'deepseek_harness_result') return toolResult(publicTask(task, true))
  if (name === 'deepseek_harness_cancel') {
    await stopTask(task, 'cancelled')
    return toolResult(publicTask(task, true))
  }
  throw new Error(`Unknown tool: ${name}`)
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

async function handleMessage(message) {
  if (typeof message !== 'object' || message === null || message.jsonrpc !== '2.0') return
  if (message.id === undefined) return
  try {
    if (message.method === 'initialize') {
      const requestedVersion = message.params?.protocolVersion
      send({
        jsonrpc: '2.0', id: message.id,
        result: {
          protocolVersion: typeof requestedVersion === 'string' ? requestedVersion : '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        },
      })
      return
    }
    if (message.method === 'ping') {
      send({ jsonrpc: '2.0', id: message.id, result: {} })
      return
    }
    if (message.method === 'tools/list') {
      send({ jsonrpc: '2.0', id: message.id, result: { tools } })
      return
    }
    if (message.method === 'tools/call') {
      const result = await callTool(message.params?.name, message.params?.arguments)
      send({ jsonrpc: '2.0', id: message.id, result })
      return
    }
    send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    if (message.method === 'tools/call') {
      send({ jsonrpc: '2.0', id: message.id, result: toolResult({ error: detail }, true) })
    } else {
      send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: detail } })
    }
  }
}

async function shutdown() {
  await Promise.all(activeTasks().map(task => stopTask(task, 'cancelled')))
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
lines.on('line', line => {
  if (line.trim().length === 0) return
  try {
    void handleMessage(JSON.parse(line))
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
  }
})
lines.on('close', () => {
  void shutdown().finally(() => process.exit(0))
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    void shutdown().finally(() => process.exit(0))
  })
}
