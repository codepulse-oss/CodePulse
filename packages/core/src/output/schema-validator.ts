import Ajv, { type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import YAML from 'yaml';

export interface SchemaValidationResult {
  valid: boolean;
  schema: 'sarif-2.1.0' | 'cyclonedx-1.5' | 'spdx-2.3' | 'codepulse-config';
  errors: string[];
}

const SARIF_SCHEMA = {
  type: 'object',
  required: ['$schema', 'version', 'runs'],
  properties: {
    $schema: { type: 'string', format: 'uri' },
    version: { const: '2.1.0' },
    runs: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['tool', 'results'],
        properties: {
          tool: {
            type: 'object',
            required: ['driver'],
            properties: {
              driver: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', minLength: 1 },
                  version: { type: 'string' },
                  informationUri: { type: 'string', format: 'uri' },
                  rules: { type: 'array' }
                }
              }
            }
          },
          results: {
            type: 'array',
            items: {
              type: 'object',
              required: ['ruleId', 'message'],
              properties: {
                ruleId: { type: 'string', minLength: 1 },
                level: { enum: ['error', 'warning', 'note', 'none'] },
                message: {
                  type: 'object',
                  required: ['text'],
                  properties: { text: { type: 'string' } }
                },
                locations: { type: 'array' }
              }
            }
          }
        }
      }
    }
  }
};

const CYCLONEDX_SCHEMA = {
  type: 'object',
  required: ['bomFormat', 'specVersion', 'version', 'components'],
  properties: {
    bomFormat: { const: 'CycloneDX' },
    specVersion: { type: 'string', enum: ['1.4', '1.5', '1.6'] },
    serialNumber: { type: 'string' },
    version: { type: 'integer', minimum: 1 },
    metadata: {
      type: 'object',
      properties: {
        timestamp: { type: 'string', format: 'date-time' }
      }
    },
    components: {
      type: 'array',
      items: {
        type: 'object',
        required: ['type', 'name', 'version'],
        properties: {
          type: { type: 'string', minLength: 1 },
          name: { type: 'string', minLength: 1 },
          version: { type: 'string' },
          purl: { type: 'string' }
        }
      }
    }
  }
};

const SPDX_SCHEMA = {
  type: 'object',
  required: ['spdxVersion', 'dataLicense', 'SPDXID', 'name', 'documentNamespace', 'packages'],
  properties: {
    spdxVersion: { type: 'string', pattern: '^SPDX-2\\.[23]$' },
    dataLicense: { const: 'CC0-1.0' },
    SPDXID: { const: 'SPDXRef-DOCUMENT' },
    name: { type: 'string', minLength: 1 },
    documentNamespace: { type: 'string', format: 'uri' },
    creationInfo: {
      type: 'object',
      required: ['created', 'creators'],
      properties: {
        created: { type: 'string', format: 'date-time' },
        creators: { type: 'array', items: { type: 'string' }, minItems: 1 }
      }
    },
    packages: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'SPDXID', 'downloadLocation'],
        properties: {
          name: { type: 'string', minLength: 1 },
          SPDXID: { type: 'string', pattern: '^SPDXRef-' },
          downloadLocation: { type: 'string', minLength: 1 }
        }
      }
    }
  }
};

const CODEPULSE_CONFIG_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {
    privacy_firewall: { type: 'boolean' },
    risk_formula: { type: 'string', maxLength: 180 },
    attribution: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        show_token_savings: { type: 'boolean' },
        repo_url: { type: 'string', format: 'uri' }
      }
    },
    pr_review: {
      type: 'object',
      properties: {
        inline_limit: { type: 'integer', minimum: 1, maximum: 200 },
        incremental: { type: 'boolean' }
      }
    },
    architecture: {
      type: 'object',
      properties: {
        forbid_circular: { type: 'boolean' },
        forbidCircular: { type: 'boolean' },
        rules: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name', 'from', 'to'],
            properties: {
              name: { type: 'string', minLength: 1 },
              type: { enum: ['forbidden', 'orphan', 'reachable', 'moreUnstable', 'viaOnly', 'circular'] },
              from: { type: 'string' },
              to: { type: 'string' },
              via: { type: 'string' },
              viaNot: { type: 'string' },
              message: { type: 'string' }
            }
          }
        }
      }
    }
  }
};

interface CompiledValidators {
  sarif: ValidateFunction;
  cyclonedx: ValidateFunction;
  spdx: ValidateFunction;
  config: ValidateFunction;
}

let cachedValidators: CompiledValidators | null = null;

function getValidators(): CompiledValidators {
  if (cachedValidators) return cachedValidators;
  const AjvCtor = Ajv as unknown as new (opts?: Record<string, unknown>) => {
    compile: (schema: object) => ValidateFunction;
  };
  const ajv = new AjvCtor({ allErrors: true, strict: false });
  (addFormats as unknown as (instance: unknown) => void)(ajv);
  cachedValidators = {
    sarif: ajv.compile(SARIF_SCHEMA),
    cyclonedx: ajv.compile(CYCLONEDX_SCHEMA),
    spdx: ajv.compile(SPDX_SCHEMA),
    config: ajv.compile(CODEPULSE_CONFIG_SCHEMA)
  };
  return cachedValidators;
}

function formatErrors(validate: ValidateFunction): string[] {
  return (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? 'invalid'}`);
}

export function validateSarifDocument(doc: Record<string, unknown>): SchemaValidationResult {
  const v = getValidators().sarif;
  const valid = Boolean(v(doc));
  return { valid, schema: 'sarif-2.1.0', errors: valid ? [] : formatErrors(v) };
}

export function validateSbomDocument(
  doc: Record<string, unknown>,
  format: 'cyclonedx' | 'spdx'
): SchemaValidationResult {
  const validators = getValidators();
  const v = format === 'spdx' ? validators.spdx : validators.cyclonedx;
  const valid = Boolean(v(doc));
  return {
    valid,
    schema: format === 'spdx' ? 'spdx-2.3' : 'cyclonedx-1.5',
    errors: valid ? [] : formatErrors(v)
  };
}

export function validateCodePulseYamlSchema(rawYamlOrObj: string | Record<string, unknown>): SchemaValidationResult {
  let obj: unknown = rawYamlOrObj;
  if (typeof rawYamlOrObj === 'string') {
    try {
      obj = YAML.parse(rawYamlOrObj) ?? {};
    } catch (err) {
      return {
        valid: false,
        schema: 'codepulse-config',
        errors: [`YAML syntax error: ${(err as Error).message}`]
      };
    }
  }
  const v = getValidators().config;
  const valid = Boolean(v(obj));
  return { valid, schema: 'codepulse-config', errors: valid ? [] : formatErrors(v) };
}
