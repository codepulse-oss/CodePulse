import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveCodePulsePaths } from '../utils/app-paths.js';

export interface BundleAttestationRequest {
  artifactName: string;
  payload: string | Buffer;
  airGapMode?: boolean;
  useSigstoreOnline?: boolean;
  tufCachePath?: string;
}

export interface BundleAttestationResult {
  mode: 'sigstore-keyless' | 'local-sha256-envelope';
  artifactName: string;
  sha256: string;
  signedAt: string;
  tufCachePath: string;
  sigstoreBundle?: unknown;
  note: string;
}

export interface BundleVerificationResult {
  verified: boolean;
  mode: 'sigstore-keyless' | 'local-sha256-envelope';
  sha256Match: boolean;
  error?: string;
}

/**
 * Resolve writable Sigstore TUF cache path strictly inside user data (`~/.codepulse/sigstore-tuf`),
 * never inside read-only install directories such as `Program Files` or `node_modules`.
 */
export function resolveSigstoreTufCacheDir(explicitPath?: string): string {
  if (explicitPath && explicitPath.trim()) {
    return path.resolve(explicitPath.trim());
  }
  return resolveCodePulsePaths().sigstoreTuf;
}

/**
 * Sign a CodePulse export bundle (SARIF, SBOM, PR Receipt).
 * Defaults cleanly to local SHA-256 provenance envelope unless explicit Sigstore OIDC signing is enabled,
 * and strictly blocks Fulcio/Rekor network access when `airGapMode` is active.
 */
export async function signExportBundle(
  request: BundleAttestationRequest
): Promise<BundleAttestationResult> {
  const buf = typeof request.payload === 'string' ? Buffer.from(request.payload, 'utf8') : request.payload;
  const sha256Hex = crypto.createHash('sha256').update(buf).digest('hex');
  const tufCachePath = resolveSigstoreTufCacheDir(request.tufCachePath);
  const signedAt = new Date().toISOString();

  if (request.airGapMode || !request.useSigstoreOnline) {
    return {
      mode: 'local-sha256-envelope',
      artifactName: request.artifactName,
      sha256: sha256Hex,
      signedAt,
      tufCachePath,
      note: request.airGapMode
        ? 'Air-Gap mode active: produced local deterministic SHA-256 attestation without Fulcio/Rekor network requests.'
        : 'Local SHA-256 provenance envelope generated (opt-in keyless OIDC Sigstore disabled).'
    };
  }

  await fs.mkdir(tufCachePath, { recursive: true }).catch(() => undefined);
  const sigstore = await import('sigstore');
  const sigstoreBundle = await sigstore.sign(buf, { timeout: 10_000 });
  return {
    mode: 'sigstore-keyless',
    artifactName: request.artifactName,
    sha256: sha256Hex,
    signedAt,
    tufCachePath,
    sigstoreBundle,
    note: 'Signed via Sigstore keyless OIDC transparency log.'
  };
}

/**
 * Verify a CodePulse export attestation against the payload bytes (`tufCachePath` in user data).
 */
export async function verifyExportBundle(options: {
  payload: string | Buffer;
  attestation: BundleAttestationResult;
  airGapMode?: boolean;
}): Promise<BundleVerificationResult> {
  const buf = typeof options.payload === 'string' ? Buffer.from(options.payload, 'utf8') : options.payload;
  const computedSha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const sha256Match = computedSha256 === options.attestation.sha256;

  if (!sha256Match) {
    return {
      verified: false,
      mode: options.attestation.mode,
      sha256Match: false,
      error: 'Payload SHA-256 digest mismatch'
    };
  }

  if (options.attestation.mode === 'local-sha256-envelope') {
    return {
      verified: true,
      mode: 'local-sha256-envelope',
      sha256Match: true
    };
  }

  if (options.airGapMode) {
    return {
      verified: false,
      mode: 'sigstore-keyless',
      sha256Match: true,
      error: 'Cannot verify online Sigstore bundle while Air-Gap mode is enabled'
    };
  }

  try {
    const sigstore = await import('sigstore');
    await sigstore.verify(
      options.attestation.sigstoreBundle as Parameters<typeof sigstore.verify>[0],
      buf,
      { tufCachePath: resolveSigstoreTufCacheDir(options.attestation.tufCachePath) }
    );
    return {
      verified: true,
      mode: 'sigstore-keyless',
      sha256Match: true
    };
  } catch (err) {
    return {
      verified: false,
      mode: 'sigstore-keyless',
      sha256Match: true,
      error: (err as Error).message
    };
  }
}
