/// <reference lib="webworker" />
import { runDeterministicFinanceAnalysis } from '../services/financeEngine'
import type {
  DeterministicAnalysis,
  LocalLlmModelId,
  WorkerRequest,
  WorkerResponse,
} from '../types/ai'

type TextGeneratorFn = (
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  options: Record<string, unknown>,
) => Promise<
  Array<{
    generated_text:
      | string
      | Array<{ role: string; content: string }>
  }>
>

let activeModelId: LocalLlmModelId | null = null
let generator: TextGeneratorFn | null = null

function post(msg: WorkerResponse) {
  self.postMessage(msg)
}

function buildCompactJsonContext(analysis: DeterministicAnalysis): string {
  const compact = {
    moneda: analysis.currency,
    ingresos_promedio_mensual: analysis.avgMonthlyIncome,
    gastos_esenciales_mensual: analysis.avgEssentialExpenses,
    cuotas_minimas_deudas: analysis.totalMinimumDebtPayments,
    flujo_libre_real: analysis.realFreeCashFlow,
    excedente_simulado: analysis.appliedExtraPayment,
    deuda_total_restante: analysis.totalRemainingDebt,
    deudas_activas: analysis.activeDebtsCount,
    avalancha: {
      meses: analysis.avalanche.monthsToDebtFree,
      fecha_libre: analysis.avalanche.projectedFreeDate,
      intereses_totales: analysis.avalanche.totalInterestPaid,
      intereses_ahorrados: analysis.avalanche.interestSavedVsMinimums,
      primera_deuda: analysis.avalanche.payoffOrder[0]?.debtName ?? null,
    },
    bola_de_nieve: {
      meses: analysis.snowball.monthsToDebtFree,
      fecha_libre: analysis.snowball.projectedFreeDate,
      intereses_totales: analysis.snowball.totalInterestPaid,
      intereses_ahorrados: analysis.snowball.interestSavedVsMinimums,
      primera_deuda: analysis.snowball.payoffOrder[0]?.debtName ?? null,
    },
    estrategia_recomendada: analysis.recommendedStrategy,
    desviaciones_presupuesto: analysis.budgetDeviations.slice(0, 3).map((d) => ({
      categoria: d.categoryName,
      usado_pct: Math.round(d.pctUsed),
      gastado: d.spentAmount,
      limite: d.limitAmount,
    })),
    gastos_hormiga: {
      total_mes: analysis.antExpenses.monthlyTotal,
      proyeccion_anual: analysis.antExpenses.annualizedTotal,
      ahorro_reduciendo_50_pct: analysis.antExpenses.potentialHalfSavings,
      principales: analysis.antExpenses.topClusters.slice(0, 3),
    },
  }
  return JSON.stringify(compact)
}

async function handleLoadModel(requestId: string, modelId: LocalLlmModelId) {
  if (generator && activeModelId === modelId) {
    post({ type: 'model_ready', requestId, modelId })
    return
  }

  try {
    post({
      type: 'model_progress',
      requestId,
      status: 'Inicializando motor ONNX local...',
      progress: 5,
    })

    const transformers = await import('@huggingface/transformers')
    transformers.env.allowLocalModels = false
    transformers.env.useBrowserCache = true

    const pipe = await transformers.pipeline('text-generation', modelId, {
      dtype: 'q4',
      progress_callback: (info: {
        status?: string
        progress?: number
        file?: string
      }) => {
        post({
          type: 'model_progress',
          requestId,
          status: info.status ?? 'Descargando modelo...',
          progress:
            typeof info.progress === 'number'
              ? Math.round(info.progress)
              : 0,
          file: info.file,
        })
      },
    })

    generator = pipe as unknown as TextGeneratorFn
    activeModelId = modelId
    post({ type: 'model_ready', requestId, modelId })
  } catch (err) {
    generator = null
    activeModelId = null
    post({
      type: 'error',
      requestId,
      message:
        err instanceof Error
          ? `No se pudo cargar el modelo local: ${err.message}`
          : 'No se pudo cargar el modelo local.',
    })
  }
}

async function handleGenerateAdvice(
  requestId: string,
  analysis: DeterministicAnalysis,
  userQuestion?: string,
) {
  const fallbackText = analysis.ruleBasedAdvice.map((line, i) => `${i + 1}. ${line}`).join('\n')

  if (!generator) {
    post({
      type: 'advice_result',
      requestId,
      text: fallbackText,
      source: 'rules',
    })
    return
  }

  try {
    const contextJson = buildCompactJsonContext(analysis)
    const questionPrompt = userQuestion?.trim()
      ? `Pregunta del usuario: "${userQuestion.trim()}". Responde directamente usando solo el JSON.`
      : 'Redacta 3 recomendaciones financieras breves, claras y accionables basadas únicamente en el JSON.'

    const output = await generator(
      [
        {
          role: 'system',
          content:
            'Eres un asesor financiero personal en español. Usa exclusivamente los números del JSON proporcionado sin inventar datos. Sé breve, claro y práctico.',
        },
        {
          role: 'user',
          content: `JSON_FINANCIERO: ${contextJson}\n\n${questionPrompt}`,
        },
      ],
      {
        max_new_tokens: 220,
        temperature: 0.3,
        do_sample: false,
      },
    )

    const first = output[0]?.generated_text
    let responseText = ''

    if (typeof first === 'string') {
      responseText = first.trim()
    } else if (Array.isArray(first)) {
      const assistantMsg = [...first]
        .reverse()
        .find((m) => m.role === 'assistant')
      responseText = assistantMsg?.content?.trim() ?? ''
    }

    if (!responseText) {
      post({
        type: 'advice_result',
        requestId,
        text: fallbackText,
        source: 'rules',
      })
      return
    }

    post({
      type: 'advice_result',
      requestId,
      text: responseText,
      source: 'llm',
    })
  } catch {
    post({
      type: 'advice_result',
      requestId,
      text: fallbackText,
      source: 'rules',
    })
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data

  if (msg.type === 'analyze') {
    try {
      const analysis = runDeterministicFinanceAnalysis(msg.input)
      post({ type: 'analysis_result', requestId: msg.requestId, analysis })
    } catch (err) {
      post({
        type: 'error',
        requestId: msg.requestId,
        message:
          err instanceof Error
            ? err.message
            : 'Error ejecutando el motor financiero.',
      })
    }
    return
  }

  if (msg.type === 'load_model') {
    void handleLoadModel(msg.requestId, msg.modelId)
    return
  }

  if (msg.type === 'generate_advice') {
    void handleGenerateAdvice(msg.requestId, msg.analysis, msg.userQuestion)
  }
}
