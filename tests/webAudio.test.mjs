import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { chromium } from 'playwright-core'
import dsp from '../src/dsp.cjs'

const edge = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
test('Web Audio 文件与内录处理', {skip: !existsSync(edge) && '需安装 Edge 或指定 EDGE_PATH'}, async t => {
  const browser = await chromium.launch({executablePath: edge, headless: true})
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => route.abort())
  await page.evaluate(async src => {
    const url = URL.createObjectURL(new Blob([src], {type: 'text/javascript'}))
    const { prepareWebAudio } = await import(url)
    URL.revokeObjectURL(url)
    window.prepare = prepareWebAudio
    window.wave = (sec, rate = 44100, silent = false) => {
      // Stereo 16-bit. Two one-second bursts on the right with a pause in between.
      const frames = Math.round(rate * sec)
      const buf = new ArrayBuffer(44 + frames * 4), view = new DataView(buf)
      const text = (idx, str) => new Uint8Array(buf).set(new TextEncoder().encode(str), idx)
      text(0, 'RIFF')
      text(8, 'WAVEfmt ')
      text(36, 'data')
      for (const [index, value] of [[4, buf.byteLength - 8], [16, 16], [24, rate], [28, rate * 4], [40, frames * 4]]) view.setUint32(index, value, true)
      for (const [index, value] of [[20, 1], [22, 2], [32, 4], [34, 16]]) view.setUint16(index, value, true)
      if (!silent) for (let i = 0; i < frames; i++) {
        const s = i / rate
        if ((s >= 1 && s < 2) || (s >= 3 && s < 4))
          view.setInt16(46 + i * 4, Math.round((s < 2 ? 120 : 12000) * Math.sin(2 * Math.PI * 440 * s)), true)
      }
      return new Blob([buf], {type:'audio/wav'})
    }
  }, stripTypeScriptTypes(readFileSync(new URL('../src/webAudio.ts', import.meta.url), 'utf8')))

  await t.test('双声道混音、重采样、静音修剪与保护区', async () => {
    for (const trim of [false, true]) {
      const b64 = await page.evaluate(async trim => {
        const result = await window.prepare(window.wave(5), trim)
        return new Uint8Array(await result.arrayBuffer()).toBase64()
      }, trim)
      const file = Buffer.from(b64, 'base64')
      assert.equal(file.readUInt32LE(24), 24000)
      assert.equal(file.readUInt16LE(22), 1)
      assert.equal(file.readUInt16LE(34), 16)
      const a = dsp.read(file)
      assert.ok(Math.abs(a.length / 24000 - (trim ? 3.4 : 5)) < .03)
      const peakAt = s => Math.max(...a.slice(s * 24000, (s + .1) * 24000))
      const offset = trim ? .15 : 1
      assert.equal(peakAt(0), 0)
      assert.ok(Math.abs(peakAt(offset + .2) - 60 / 32768) < .0001)
      assert.equal(peakAt(offset + 1.3), 0)
      assert.ok(Math.abs(peakAt(offset + 2.2) - 6000 / 32768) < .001)
      assert.equal(peakAt(a.length / 24000 - .15), 0)
    }
  })
  await t.test('原始试音 WAV 在同采样率下逐样本保持不变', async () => {
    const original = readFileSync(new URL('../assets/island.wav', import.meta.url))
    const bytes = await page.evaluate(async b64 => {
      const result = await window.prepare(new Blob([Uint8Array.fromBase64(b64)]), false)
      return new Uint8Array(await result.arrayBuffer()).toBase64()
    }, original.toString('base64'))
    assert.deepEqual(dsp.read(Buffer.from(bytes, 'base64')), dsp.read(original))
  })
  await t.test('不写入空、损坏、静音、过短或超长录音', async () => {
    await assert.rejects(page.evaluate(() => window.prepare(new Blob(), false)), /未收到音频/)
    await assert.rejects(page.evaluate(() => window.prepare(new Blob(['invalid']), false)), /音频损坏/)
    await assert.rejects(page.evaluate(() => window.prepare(window.wave(1).slice(0, 100), false)), /不完整/)
    await assert.rejects(page.evaluate(() => window.prepare(window.wave(2, 48000, true), true)), /静音/)
    await assert.rejects(page.evaluate(() => window.prepare(window.wave(.02), true)), /过短/)
    await assert.rejects(page.evaluate(() => window.prepare(window.wave(241, 8000), true)), /超过 4 分钟/)
  })
})
