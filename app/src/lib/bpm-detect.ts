import { sampleRate, type Rhythm } from "@/lib/rhythm"
import RhythmWorker from "@/lib/rhythm.worker?worker&inline"

// Анализирует BPM любого аудиофайла прямо в браузере (используя общий @hustle/shared/rhythm в воркере).
export async function detectBpmFromBlob(blob: Blob): Promise<{ bpm: number; weak: boolean }> {
  const bytes = await blob.arrayBuffer()
  const context = new OfflineAudioContext(1, 1, sampleRate)
  const buffer = await context.decodeAudioData(bytes)
  const mono = new Float32Array(buffer.length)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / buffer.numberOfChannels
  }

  return new Promise((resolve, reject) => {
    const worker = new RhythmWorker()
    worker.onmessage = ({ data }: MessageEvent<Rhythm>) => {
      worker.terminate()
      resolve({ bpm: Math.round(data.grid.bpm), weak: data.weak })
    }
    worker.onerror = (err) => {
      worker.terminate()
      reject(new Error(err.message || "Не удалось проанализировать ритм файла."))
    }
    worker.postMessage(mono, [mono.buffer])
  })
}
