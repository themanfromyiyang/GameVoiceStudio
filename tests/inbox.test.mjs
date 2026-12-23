import test from 'node:test'
import assert from 'node:assert/strict'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DownloadInbox } from '../src/inbox.mts'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gvs-downloads-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = name => join(dir, name)
  let ms = Date.now()
  t.mock.method(Date, 'now', () => ms)
  return {
    path, tick: (dt = 1000) => { ms += dt }, dir,
    put: (name, content = 'sample') => writeFileSync(path(name), content),
    inbox: new DownloadInbox(dir)
  }
}

test('one fresh completed download only, with stable size, no file edits or reuse', t => {
  const { dir, tick, path, put, inbox } = fixture(t)
  put('ElevenLabs_previous.wav')
  const { token, folder } = inbox.start()
  assert.equal(folder.toLowerCase(), dir.toLowerCase())
  put('ElevenLabs_previous.wav', 'replaced')
  put('irrelevant.mp3')
  put('other_ElevenLabs.mp3')
  put('ElevenLabs_edited_Clean_3185adeb (2).wav')
  put('ElevenLabs_pending.wav.crdownload')
  put('ElevenLabs_tmp.part.wav')
  put('ElevenLabs_bogus.wav.exe')
  put('ElevenLabs_hardlink.wav')
  linkSync(path('ElevenLabs_hardlink.wav'), path('target.txt'))
  mkdirSync(path('ElevenLabs_directory.mp3'))
  assert.equal(inbox.poll(token), null)
  tick()
  assert.equal(inbox.poll(token), null)
  const target = 'eLeVeNlAbS - Lauren 第一次 (1).WAV'
  put(target, '')
  assert.equal(inbox.poll(token), null)
  put(target + '.part')
  put(target, 'chunk')
  assert.equal(inbox.poll(token), null)
  tick()
  assert.equal(inbox.poll(token), null)
  renameSync(path(target + '.part'), path('done'))
  assert.equal(inbox.poll(token), null)
  tick()
  put(target, 'finished')
  assert.equal(inbox.poll(token), null)
  tick(999)
  assert.equal(inbox.poll(token), null)
  tick(1)
  assert.deepEqual(inbox.poll(token), { name: target, bytes: Buffer.from('finished') })
  assert.equal(readFileSync(path(target), 'utf8'), 'finished')
  assert.throws(() => inbox.poll(token), /已结束/)
})

test('all supported compressed formats are received after final rename', t => {
  const { inbox, path, put, tick } = fixture(t)
  for (const ext of ['mp3', 'm4a', 'flac', 'ogg']) {
    const { token } = inbox.start()
    const name = 'ElevenLabs_A.' + ext
    put(name + '.crdownload')
    assert.equal(inbox.poll(token), null)
    renameSync(path(name + '.crdownload'), path(name))
    assert.equal(inbox.poll(token), null)
    tick()
    assert.equal(inbox.poll(token)?.name, name)
    tick(-1000)
  }
})

test('rejects ambiguous and oversized candidates and stops receiving', t => {
  const { inbox, path, put } = fixture(t)
  const first = inbox.start()
  put('ElevenLabs_A.wav')
  assert.equal(inbox.poll(first.token), null)
  put('ElevenLabs_B.wav')
  assert.throws(() => inbox.poll(first.token), /多个/)
  assert.throws(() => inbox.poll(first.token), /已结束/)
  const second = inbox.start()
  put('ElevenLabs_C.wav')
  truncateSync(path('ElevenLabs_C.wav'), 32_000_001)
  assert.throws(() => inbox.poll(second.token), /超过 32 MB/)
  assert.throws(() => inbox.poll(second.token), /已结束/)
})

test('expiry, cancellation, and stale requests cannot consume a different take', t => {
  const { inbox, path, tick } = fixture(t)
  assert.throws(() => new DownloadInbox(path('absent')).start(), /无法访问下载目录/)
  const first = inbox.start()
  const second = inbox.start()
  assert.notEqual(first.token, second.token)
  assert.throws(() => inbox.poll(first.token), /已结束/)
  inbox.cancel(first.token)
  assert.equal(inbox.poll(second.token), null)
  inbox.cancel(second.token)
  inbox.cancel(second.token)
  assert.throws(() => inbox.poll(second.token), /已结束/)
  const third = inbox.start()
  tick(600000)
  assert.throws(() => inbox.poll(third.token), /超时/)
})
