const rate = 24000
const maxFrames = rate * 240
const invalid = '音频损坏或浏览器不支持此格式，请重新下载 WAV 或 MP3。'

// Only trim the outer edges of a capture. Do not gate breaths or pauses inside a take.
function trimEdges(samples: Float32Array) {
  const hop = rate / 100
  function quiet(i: number) {
    let sum = 0
    for (let j = i; j < i + hop; j++) sum += samples[j] ** 2
    return sum / hop < 1e-8
  }
  let start = 0, end = samples.length
  while (start + hop <= end && quiet(start)) start += hop
  while (end - hop >= start && quiet(end - hop)) end -= hop
  if (start >= end) return samples
  return samples.subarray(
    start < rate * .4 ? 0 : start - rate * .15,
    samples.length - end < rate * .4 ? samples.length : end + rate * .25,
  )
}

function pcmWave(samples: Float32Array): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '))
  bytes.set(new TextEncoder().encode('data'), 36)
  view.setUint32(4, buffer.byteLength - 8, true)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  view.setUint32(40, buffer.byteLength - 44, true)
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]
    if (!Number.isFinite(sample)) throw Error(invalid)
    const pcm = Math.round(Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767))
    peak = Math.max(peak, Math.abs(pcm))
    view.setInt16(44 + i * 2, pcm, true)
  }
  if (peak <= 32) throw Error('音频接近静音，请检查是否勾选了共享音频，并在开始录制后播放配音。')
  return new Blob([buffer], {type: 'audio/wav'})
}

export async function prepareWebAudio(input: Blob, trim: boolean): Promise<Blob> {
  if (!input.size) throw Error('未收到音频，请重新录制或选择其他文件。')
  const bytes = await input.arrayBuffer()
  // Some decoders accept a partial WAV while the browser is still downloading it.
  if (bytes.byteLength >= 12) {
    const head = new DataView(bytes)
    if (head.getUint32(0) === 0x52494646 && head.getUint32(4, true) + 8 > bytes.byteLength)
      throw Error('WAV 文件不完整，请等待下载完成。')
  }
  // decodeAudioData resamples to the context rate without opening an audio device.
  let decoded: AudioBuffer
  try {
    decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes)
  } catch {
    throw Error(invalid)
  }
  if (!decoded.numberOfChannels || !decoded.length) throw Error('文件没有可用的音轨。')
  if (decoded.length > maxFrames) throw Error('音频超过 4 分钟，请分段录制或导入。')
  if (decoded.length < rate * .04) throw Error('音频过短，请至少录制 0.04 秒。')
  const mono = decoded.getChannelData(0)
  for (let c = 1; c < decoded.numberOfChannels; c++) {
    const next = decoded.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] * c + next[i]) / (c + 1)
  }
  // Preserve canonical 16-bit files bit-for-bit after validation rather than
  // applying a second quantization step to imported studio WAVs.
  const converted=pcmWave(trim ? trimEdges(mono) : mono)
  if(!trim&&bytes.byteLength===44+mono.length*2){
    const header=new DataView(bytes)
    if(header.getUint32(0)===0x52494646&&header.getUint32(8)===0x57415645&&
       header.getUint32(12)===0x666d7420&&header.getUint32(16,true)===16&&
       header.getUint16(20,true)===1&&header.getUint16(22,true)===1&&
       header.getUint32(24,true)===rate&&header.getUint32(28,true)===rate*2&&
       header.getUint16(32,true)===2&&header.getUint16(34,true)===16&&
       header.getUint32(36)===0x64617461&&header.getUint32(40,true)===mono.length*2&&
       header.getUint32(4,true)===bytes.byteLength-8)return new Blob([bytes],{type:'audio/wav'})
  }
  return converted
}
