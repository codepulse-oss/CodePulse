import { LRUCache } from 'lru-cache';

export interface GpuDeviceSummary {
  model: string;
  vendor: string;
  vramMB: number;
}

export interface HardwareCapabilitiesSummary {
  probedAt: string;
  platform: string;
  arch: string;
  cpuBrand: string;
  physicalCores: number;
  logicalCores: number;
  totalRamGB: number;
  freeRamGB: number;
  gpus: GpuDeviceSummary[];
  maxVramMB: number;
  recommendedTier: 'cloud_or_small_cpu' | 'webgpu_small_3b' | 'webgpu_medium_7b' | 'webgpu_large_14b';
  recommendedWebLlmModel: string;
  recommendedWebLlmLabel: string;
  supportsWebGpuRecommended: boolean;
}

const hwCache = new LRUCache<string, HardwareCapabilitiesSummary>({
  max: 2,
  ttl: 60_000
});

/**
 * Probe local CPU, system RAM, and GPU VRAM via `systeminformation` (cached 60s)
 * to recommend hardware-appropriate local AI / WebGPU models without bundling any weights.
 */
export async function probeHardwareCapabilities(forceRefresh = false): Promise<HardwareCapabilitiesSummary> {
  if (!forceRefresh) {
    const cached = hwCache.get('host');
    if (cached) return cached;
  }

  let cpuBrand = 'Generic CPU';
  let physicalCores = 4;
  let logicalCores = 4;
  let totalRamGB = 8;
  let freeRamGB = 4;
  let gpus: GpuDeviceSummary[] = [];

  try {
    const si = await import('systeminformation');
    const [cpuRes, memRes, gfxRes] = await Promise.allSettled([
      Promise.race([si.cpu(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]),
      Promise.race([si.mem(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]),
      Promise.race([si.graphics(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))])
    ]);

    if (cpuRes.status === 'fulfilled') {
      cpuBrand = `${cpuRes.value.manufacturer || ''} ${cpuRes.value.brand || ''}`.trim() || cpuBrand;
      physicalCores = Math.max(1, Number(cpuRes.value.physicalCores || 1));
      logicalCores = Math.max(1, Number(cpuRes.value.cores || physicalCores));
    }
    if (memRes.status === 'fulfilled') {
      totalRamGB = +((memRes.value.total || 0) / 1024 ** 3).toFixed(1);
      freeRamGB = +((memRes.value.available || memRes.value.free || 0) / 1024 ** 3).toFixed(1);
    }
    if (gfxRes.status === 'fulfilled') {
      gpus = (gfxRes.value.controllers ?? []).map((c) => ({
        model: c.model || 'Unknown GPU',
        vendor: c.vendor || 'Unknown',
        vramMB: Math.max(0, Number(c.vram || 0))
      }));
    }
  } catch {
    // Graceful host fallback under minimal container/sandbox environments
  }

  const maxVramMB = gpus.reduce((mx, g) => Math.max(mx, g.vramMB), 0);
  let recommendedTier: HardwareCapabilitiesSummary['recommendedTier'] = 'cloud_or_small_cpu';
  let recommendedWebLlmModel = 'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC';
  let recommendedWebLlmLabel = 'Qwen 2.5 Coder 1.5B (q4f16, ~1.1GB VRAM)';

  if (maxVramMB >= 10_000 || (process.platform === 'darwin' && totalRamGB >= 24)) {
    recommendedTier = 'webgpu_large_14b';
    recommendedWebLlmModel = 'Qwen2.5-Coder-7B-Instruct-q4f16_1-MLC';
    recommendedWebLlmLabel = 'Qwen 2.5 Coder 7B (q4f16, ~4.8GB VRAM)';
  } else if (maxVramMB >= 5_500 || (process.platform === 'darwin' && totalRamGB >= 16)) {
    recommendedTier = 'webgpu_medium_7b';
    recommendedWebLlmModel = 'Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC';
    recommendedWebLlmLabel = 'Qwen 2.5 Coder 3B (q4f16, ~2.2GB VRAM)';
  } else if (maxVramMB >= 2_000 || totalRamGB >= 12) {
    recommendedTier = 'webgpu_small_3b';
  }

  const summary: HardwareCapabilitiesSummary = {
    probedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    cpuBrand,
    physicalCores,
    logicalCores,
    totalRamGB,
    freeRamGB,
    gpus,
    maxVramMB,
    recommendedTier,
    recommendedWebLlmModel,
    recommendedWebLlmLabel,
    supportsWebGpuRecommended: maxVramMB >= 2000 || totalRamGB >= 12
  };
  hwCache.set('host', summary);
  return summary;
}
