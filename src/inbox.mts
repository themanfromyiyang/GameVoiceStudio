import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync, realpathSync, type BigIntStats } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { effects } from './shared.ts'

const lifetime = 10 * 60 * 1000
const maxBytes = 32_000_000
const audio = /^ElevenLabs[^\\/:]*\.(wav|mp3|m4a|flac|ogg)$/i
const temporary = /\.(part|tmp|crdownload|download)(?:\.|$)/i
const exported = new RegExp('_(?:' + Object.keys(effects).join('|') + ')_[a-f0-9]{8}(?: [(][0-9]+[)])?[.]wav$', 'i')

// Windows users can move Downloads independently of their profile folder.
function downloads() {
  if (process.env.GVS_DOWNLOADS) return process.env.GVS_DOWNLOADS
  if (process.platform === 'win32' && process.env.SystemRoot) {
    const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const script = String.raw`[Console]::OutputEncoding = [Text.Encoding]::UTF8
      [Console]::Write([Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders').GetValue('{374DE290-123F-4565-9164-39C4925E467B}'))`
    try {
      const { ELEVENLABS_API_KEY, OPENAI_API_KEY, ...env } = process.env
      const path = execFileSync(ps, ['-NoProfile','-NonInteractive','-Command',script], {
        env, windowsHide: true, timeout: 2500, encoding: 'utf8', stdio: ['ignore','pipe','ignore']
      }).trim()
      if (/^[A-Za-z]:[\\/]/.test(path)) return path
    } catch { /* Normal profile location below. */ }
  }
  return join(homedir(), 'Downloads')
}

function matching(folder: string) {
  return readdirSync(folder).filter(n => audio.test(n) && !temporary.test(n) && !exported.test(n))
}

function signature(s: BigIntStats) {
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/')
}

type Session = {
  token: string, folder: string, started: number, directoryId: string,
  existing: Set<string>, timer: NodeJS.Timeout,
  pending?: { name: string, signature: string, since: number }
}

// The HTTP client supplies only a token. Neither paths nor filenames from the client are opened.
export class DownloadInbox {
  private active?: Session
  private readonly configured?: string

  constructor(folder?: string) { this.configured = folder }

  start() {
    if (this.active) this.cancel(this.active.token)
    try {
      const path = resolve(this.configured || downloads())
      if (process.platform === 'win32' && !/^[A-Za-z]:\\/.test(path)) throw Error()
      const folder = realpathSync.native(path)
      const dir = lstatSync(folder, { bigint: true })
      if (!dir.isDirectory()) throw Error()
      const existing = new Set(matching(folder).map(n => n.toLowerCase()))
      const token = randomUUID()
      const timer = setTimeout(() => this.cancel(token), lifetime).unref()
      this.active = { token, folder, timer, existing, started: Date.now(), directoryId: dir.dev + '/' + dir.ino }
      return { token, folder }
    } catch {
      throw Error('无法访问下载目录，请手动选择音频，或检查 GVS_DOWNLOADS 路径')
    }
  }

  cancel(token: string) {
    if (!this.active || token !== this.active.token) return
    clearTimeout(this.active.timer)
    this.active = undefined
  }

  poll(token: string): { name: string, bytes: Buffer } | null {
    const session = this.active
    if (!session || token !== session.token) throw Error('此次下载接收已结束，请重新开启')
    const { folder, started, existing } = session
    const now = Date.now()
    try {
      if (now - started >= lifetime) throw Error('下载接收已超时，请重新开启')
      const dir = lstatSync(folder, { bigint: true })
      if (!dir.isDirectory() || dir.dev + '/' + dir.ino !== session.directoryId) throw Error('下载目录已变更，请重新开启接收')
      let found: { name: string, path: string, stat: BigIntStats } | undefined
      for (const name of matching(folder)) {
        if (existing.has(name.toLowerCase())) continue
        const path = join(folder, name)
        const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false })
        if (!stat || !stat.isFile() || stat.nlink !== 1n) continue
        // Also exclude older files renamed into the folder. Allow filesystem clock rounding.
        if (stat.birthtimeMs > 0n && Number(stat.birthtimeMs) < started - 1000) continue
        if (found) throw Error('检测到多个新下载，请手动选择本次配音')
        found = { name, path, stat }
      }
      if (!found) { session.pending = undefined; return null }
      const { name, path, stat } = found
      if (stat.size > maxBytes) throw Error('下载的音频超过 32 MB，请选择较小的文件')
      if (!stat.size || ['.part','.crdownload','.tmp','.download'].some(suffix => lstatSync(path + suffix, { throwIfNoEntry: false }))) {
        session.pending = undefined
        return null
      }
      const key = signature(stat)
      const pending = session.pending
      if (!pending || pending.name !== name || pending.signature !== key) {
        session.pending = { name, signature: key, since: now }
        return null
      }
      if (now - pending.since < 1000) return null
      // Read only from a verified handle, capped at the previously observed length.
      const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      try {
        const unchanged = () => {
          const s = fstatSync(fd, { bigint: true })
          return s.isFile() && s.nlink === 1n && signature(s) === key
        }
        if (!unchanged()) { session.pending = undefined; return null }
        const bytes = Buffer.alloc(Number(stat.size))
        if (readSync(fd, bytes) !== bytes.length || !unchanged()) { session.pending = undefined; return null }
        this.cancel(token)
        return { name, bytes }
      } finally { closeSync(fd) }
    } catch (error) {
      this.cancel(token)
      if (error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message)) throw error
      throw Error('无法读取下载，等文件保存完成后请手动选择')
    }
  }
}
