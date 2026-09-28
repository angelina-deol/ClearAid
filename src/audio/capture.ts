/**
 * Microphone capture lifecycle: acquire, wire the audio graph, watch for interruptions,
 * and release everything exactly once.
 *
 * Graph: MediaStreamSource -> capture worklet (mono) -> destination (silent output).
 */
import workletUrl from './processor.worklet.ts?worker&url'
import type { MainToWorkletMessage, WorkletToMainMessage } from '../types/messages.ts'
import { CAPTURE_PROCESSOR_NAME } from './constants.ts'
import { captureLog, resetCaptureLog } from './captureLog.ts'
import { CaptureStartError, checkCaptureSupport, classifyMicrophoneError } from './captureErrors.ts'
import { buildAudioConstraints, checkProcessing, type CaptureReport } from './captureSettings.ts'
import { FlowMonitor, type FlowState } from './flowMonitor.ts'

export type StopReason =
  | 'user'
  | 'unmount'
  | 'track-ended'
  | 'context-interrupted'
  | 'page-hidden'
  | 'no-audio'

/** How often the flow monitor checks for silence. */
const FLOW_CHECK_INTERVAL_MS = 250

export interface CaptureHandlers {
  /**
   * Called once, synchronously, before any batch: the rate of the AudioContext, which is the rate
   * of every sample delivered (D23).
   */
  onSampleRate: (sampleRate: number) => void
  /**
   * A full batch of mono samples. The array is only valid during this call: afterwards it is
   * returned to the worklet's pool and reused (D39). Copy anything you need to keep.
   * `droppedSamples` is the worklet's running total of samples lost to an exhausted pool.
   */
  onBatch: (samples: Float32Array, startSample: number, droppedSamples: number) => void
  /** Capture ended by itself (not via stop()). Called once, after resources are released. */
  onAutoStop: (reason: StopReason) => void
  /** Audio stopped arriving ('stalled') or came back ('flowing'). Losing it stops the session instead. */
  onFlowChange: (state: Exclude<FlowState, 'lost'>) => void
}

export interface CaptureSession {
  readonly report: CaptureReport
  /** Releases all resources. Safe to call more than once; later calls return the same promise. */
  stop: (reason: StopReason) => Promise<void>
}

interface Cleanup {
  name: string
  run: () => void | Promise<void>
}

/**
 * Starts microphone capture.
 *
 * Call this directly from a user gesture (such as a click handler), not after an await:
 * the AudioContext is created before the first await so browsers that require a gesture
 * (notably Safari) allow it to run.
 *
 * Rejects with CaptureStartError. On failure, everything acquired so far is released.
 */
export async function startCapture(handlers: CaptureHandlers): Promise<CaptureSession> {
  const unsupported = checkCaptureSupport({
    isSecureContext: window.isSecureContext,
    hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
    hasAudioWorklet: typeof AudioWorkletNode === 'function',
  })
  if (unsupported) throw new CaptureStartError(unsupported)
  resetCaptureLog()
  captureLog('start requested')

  // Undo steps, run in reverse order of acquisition.
  const cleanups: Cleanup[] = []
  const releaseAll = async (): Promise<void> => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        captureLog(`cleanup: ${cleanup.name}`)
        await cleanup.run()
      } catch (error) {
        // Keep releasing the remaining resources even if one step fails.
        console.warn('ClearAid: a cleanup step failed', error)
      }
    }
  }

  // 1. Synchronously, inside the user gesture. Do not pass a sampleRate: the context
  //    must match the device rate (Firefox rejects connecting a mismatched stream).
  const context = new AudioContext()
  handlers.onSampleRate(context.sampleRate)
  cleanups.push({
    name: 'close context',
    run: () => (context.state === 'closed' ? undefined : context.close()),
  })
  const resumed = context.resume()

  try {
    // 2. Microphone permission and stream.
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: buildAudioConstraints() })
    } catch (error) {
      throw new CaptureStartError(classifyMicrophoneError(error), { cause: error })
    }
    // Stopping every track is what releases the device and turns off the browser's mic indicator.
    cleanups.push({ name: 'stop tracks', run: () => stream.getTracks().forEach((t) => t.stop()) })
    const track = stream.getAudioTracks()[0]
    if (track === undefined) throw new CaptureStartError('no-device')

    // 3. Load the worklet and wire the graph.
    let node: AudioWorkletNode
    // Created once recording starts (step 6); batches that arrive earlier are not monitored.
    let monitor: FlowMonitor | null = null
    try {
      await context.audioWorklet.addModule(workletUrl)
      await resumed

      const source = context.createMediaStreamSource(stream)
      cleanups.push({ name: 'disconnect source', run: () => source.disconnect() })

      node = new AudioWorkletNode(context, CAPTURE_PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        // Web Audio downmixes the input to one channel before process() runs.
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      })
      let lastBatchAt = 0
      let portOpen = true
      const workletNode = node
      // Sends a batch buffer back to the worklet's pool. Transferred, not copied: the main thread
      // gives up the buffer. After stop the port is closed and the buffer is simply dropped.
      const release = (samples: Float32Array) => {
        if (!portOpen) return
        const message: MainToWorkletMessage = { type: 'release', samples }
        workletNode.port.postMessage(message, [samples.buffer as ArrayBuffer])
      }
      node.port.onmessage = (event: MessageEvent<WorkletToMainMessage>) => {
        const now = performance.now()
        // A batch is due every ~43–46 ms; a long gap means audio stopped flowing.
        if (lastBatchAt > 0 && now - lastBatchAt > 200) {
          captureLog(`batches resumed after a ${(now - lastBatchAt).toFixed(0)} ms gap`)
        }
        lastBatchAt = now
        if (monitor?.recordBatch(now) === 'flowing') {
          captureLog('audio flow: flowing')
          handlers.onFlowChange('flowing')
        }
        const message = event.data
        switch (message.type) {
          case 'batch':
            try {
              handlers.onBatch(message.samples, message.startSample, message.droppedSamples)
            } finally {
              // Even if the handler throws: a buffer that never returns shrinks the pool for good.
              release(message.samples)
            }
            break
        }
      }
      cleanups.push({
        name: 'close worklet port',
        run: () => {
          captureLog('last batch received', { msAgo: Math.round(performance.now() - lastBatchAt) })
          portOpen = false
          node.port.onmessage = null
          node.port.close()
          node.disconnect()
        },
      })

      source.connect(node)
      // The worklet writes nothing to its output, so this is silent. It is connected so
      // the node is part of the rendered graph in every browser.
      node.connect(context.destination)
    } catch (error) {
      if (error instanceof CaptureStartError) throw error
      throw new CaptureStartError('audio-engine', { cause: error })
    }

    if (context.state !== 'running') {
      // For example, the browser refused to start audio without a fresh user gesture.
      throw new CaptureStartError('audio-engine')
    }

    // 4. Single stop path for user stop, unmount and interruptions.
    let stopping: Promise<void> | null = null
    const stop = (reason: StopReason): Promise<void> => {
      if (!stopping) captureLog(`stop requested: ${reason}`)
      stopping ??= releaseAll().then(() => {
        captureLog('stop complete')
        if (reason !== 'user' && reason !== 'unmount') handlers.onAutoStop(reason)
      })
      return stopping
    }

    // 5. Interruptions. Listeners are registered last, so they are removed first on stop.
    const onTrackEnded = () => {
      captureLog('track ended')
      void stop('track-ended')
    }
    track.addEventListener('ended', onTrackEnded)
    cleanups.push({
      name: 'remove track listener',
      run: () => track.removeEventListener('ended', onTrackEnded),
    })

    // Diagnostics only: possible early signs of a lost device, logged to compare with `ended`.
    const onMute = () => captureLog('track muted')
    const onUnmute = () => captureLog('track unmuted')
    const onDeviceChange = () => captureLog('media devices changed')
    track.addEventListener('mute', onMute)
    track.addEventListener('unmute', onUnmute)
    navigator.mediaDevices.addEventListener('devicechange', onDeviceChange)
    cleanups.push({
      name: 'remove diagnostic listeners',
      run: () => {
        track.removeEventListener('mute', onMute)
        track.removeEventListener('unmute', onUnmute)
        navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange)
      },
    })

    const onStateChange = () => {
      // 'interrupted' is Safari-specific and not in the TypeScript type, so compare as string.
      const state: string = context.state
      captureLog(`context state: ${state}`)
      if (state !== 'running') void stop('context-interrupted')
    }
    context.addEventListener('statechange', onStateChange)
    cleanups.push({
      name: 'remove context listener',
      run: () => context.removeEventListener('statechange', onStateChange),
    })

    const onPageHide = () => void stop('page-hidden')
    window.addEventListener('pagehide', onPageHide)
    cleanups.push({
      name: 'remove pagehide listener',
      run: () => window.removeEventListener('pagehide', onPageHide),
    })

    // 6. Silence detection: browsers can take many seconds to report a lost device.
    const flow = new FlowMonitor(performance.now())
    monitor = flow
    const flowTimer = window.setInterval(() => {
      const change = flow.check(performance.now())
      if (change === null) return
      captureLog(`audio flow: ${change}`)
      if (change === 'lost') void stop('no-audio')
      else handlers.onFlowChange(change)
    }, FLOW_CHECK_INTERVAL_MS)
    cleanups.push({ name: 'stop flow monitor', run: () => window.clearInterval(flowTimer) })

    const settings = track.getSettings()
    const report: CaptureReport = {
      sampleRate: context.sampleRate,
      deviceLabel: track.label || 'Unnamed microphone',
      channelCount: settings.channelCount,
      processing: checkProcessing(settings),
    }
    captureLog('recording', { sampleRate: report.sampleRate, device: report.deviceLabel })
    return { report, stop }
  } catch (error) {
    await releaseAll()
    throw error
  }
}
