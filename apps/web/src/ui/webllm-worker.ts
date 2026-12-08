import { CreateMLCEngine, type MLCEngineInterface } from '@mlc-ai/web-llm';

let engine: MLCEngineInterface | null = null;
let loadedModelId: string | null = null;

type WorkerMsg =
  | { type: 'init'; modelId: string; airGapMode?: boolean }
  | { type: 'chat'; id: string; messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>; temperature?: number }
  | { type: 'unload' };

self.onmessage = async (event: MessageEvent<WorkerMsg>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'init') {
    if (msg.airGapMode) {
      self.postMessage({
        type: 'error',
        error: 'Air-Gap Mode is active: in-browser WebLLM model download from HuggingFace/CDN is blocked.'
      });
      return;
    }
    try {
      if (engine && loadedModelId === msg.modelId) {
        self.postMessage({ type: 'ready', modelId: msg.modelId });
        return;
      }
      if (engine) {
        await engine.unload().catch(() => undefined);
        engine = null;
      }
      engine = await CreateMLCEngine(msg.modelId, {
        initProgressCallback: (report) => {
          self.postMessage({
            type: 'progress',
            progress: Math.round((report.progress || 0) * 100),
            text: report.text || 'Loading WebGPU weights into browser cache...'
          });
        }
      });
      loadedModelId = msg.modelId;
      self.postMessage({ type: 'ready', modelId: msg.modelId });
    } catch (err) {
      self.postMessage({
        type: 'error',
        error: err instanceof Error ? err.message : String(err)
      });
    }
    return;
  }

  if (msg.type === 'chat') {
    if (!engine) {
      self.postMessage({ type: 'chat_error', id: msg.id, error: 'WebLLM engine not initialized' });
      return;
    }
    try {
      const completion = await engine.chat.completions.create({
        messages: msg.messages,
        temperature: msg.temperature ?? 0.2
      });
      const text = completion.choices[0]?.message?.content || '';
      self.postMessage({ type: 'chat_result', id: msg.id, text });
    } catch (err) {
      self.postMessage({
        type: 'chat_error',
        id: msg.id,
        error: err instanceof Error ? err.message : String(err)
      });
    }
    return;
  }

  if (msg.type === 'unload') {
    if (engine) {
      await engine.unload().catch(() => undefined);
      engine = null;
      loadedModelId = null;
    }
    self.postMessage({ type: 'unloaded' });
  }
};
