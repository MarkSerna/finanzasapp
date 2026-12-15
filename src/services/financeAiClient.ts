import type {
  DeterministicAnalysis,
  FinanceAnalysisInput,
  LocalLlmModelId,
  WorkerRequest,
  WorkerResponse,
} from '../types/ai'

type PendingResolver = {
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
  onProgress?: (progress: { status: string; progress: number; file?: string }) => void
}

class FinanceAiClient {
  private worker: Worker | null = null
  private pending = new Map<string, PendingResolver>()

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL('../workers/financeAi.worker.ts', import.meta.url),
        { type: 'module' },
      )
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data
        const entry = this.pending.get(msg.requestId)
        if (!entry) return

        if (msg.type === 'model_progress') {
          entry.onProgress?.({
            status: msg.status,
            progress: msg.progress,
            file: msg.file,
          })
          return
        }

        this.pending.delete(msg.requestId)
        if (msg.type === 'error') {
          entry.reject(new Error(msg.message))
        } else {
          entry.resolve(msg)
        }
      }
      this.worker.onerror = (err) => {
        for (const [, entry] of this.pending) {
          entry.reject(new Error(err.message || 'Error interno en el Web Worker'))
        }
        this.pending.clear()
      }
    }
    return this.worker
  }

  private send<T extends WorkerResponse>(
    request: WorkerRequest,
    onProgress?: PendingResolver['onProgress'],
  ): Promise<T> {
    const worker = this.ensureWorker()
    return new Promise<T>((resolve, reject) => {
      this.pending.set(request.requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      })
      worker.postMessage(request)
    })
  }

  async analyze(input: FinanceAnalysisInput): Promise<DeterministicAnalysis> {
    const requestId = crypto.randomUUID()
    const res = await this.send<{
      type: 'analysis_result'
      requestId: string
      analysis: DeterministicAnalysis
    }>({
      type: 'analyze',
      requestId,
      input,
    })
    return res.analysis
  }

  async loadModel(
    modelId: LocalLlmModelId,
    onProgress?: PendingResolver['onProgress'],
  ): Promise<LocalLlmModelId> {
    const requestId = crypto.randomUUID()
    const res = await this.send<{
      type: 'model_ready'
      requestId: string
      modelId: LocalLlmModelId
    }>(
      {
        type: 'load_model',
        requestId,
        modelId,
      },
      onProgress,
    )
    return res.modelId
  }

  async generateAdvice(
    analysis: DeterministicAnalysis,
    userQuestion?: string,
  ): Promise<{ text: string; source: 'llm' | 'rules' }> {
    const requestId = crypto.randomUUID()
    const res = await this.send<{
      type: 'advice_result'
      requestId: string
      text: string
      source: 'llm' | 'rules'
    }>({
      type: 'generate_advice',
      requestId,
      analysis,
      userQuestion,
    })
    return { text: res.text, source: res.source }
  }
}

export const financeAiClient = new FinanceAiClient()
