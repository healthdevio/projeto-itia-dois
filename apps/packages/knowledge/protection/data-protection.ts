import { computeHmac } from './hmac.js';
import type { Detection } from './types.js';

// ---------------------------------------------------------------------------
// Padrões de detecção
// Cada padrão tem âncoras de contexto para reduzir falsos positivos.
// Nenhum padrão sozinho garante detecção completa de dados pessoais.
// ---------------------------------------------------------------------------

const CPF_PATTERN = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const CNPJ_PATTERN = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_PATTERN = /\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}-?\d{4}\b/g;

const JWT_PATTERN = /\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const API_KEY_PATTERN = /\b(?:api[_-]?key|apikey|secret)[=:]\s*[^\s,;]+/gi;
const PASSWORD_PATTERN = /\b(?:senha|password|pass)[=:]\s*[^\s,;]+/gi;
const TOKEN_PATTERN = /\b(?:token|access[_-]?token)[=:]\s*[^\s,;]+/gi;
const URL_CREDENTIAL_PATTERN = /https?:\/\/[^:\s/@]+:[^@\s/]+@/g;

interface PatternRule {
  pattern: RegExp;
  type: Detection['type'];
  category: string;
}

const PATTERN_RULES: PatternRule[] = [
  { pattern: CPF_PATTERN, type: 'cpf', category: 'cpf' },
  { pattern: CNPJ_PATTERN, type: 'cnpj', category: 'cnpj' },
  { pattern: EMAIL_PATTERN, type: 'email', category: 'email' },
  { pattern: PHONE_PATTERN, type: 'phone', category: 'phone' },
  { pattern: JWT_PATTERN, type: 'token', category: 'jwt' },
  { pattern: BEARER_PATTERN, type: 'token', category: 'bearer' },
  { pattern: API_KEY_PATTERN, type: 'api_key', category: 'api_key' },
  { pattern: PASSWORD_PATTERN, type: 'senha', category: 'senha' },
  { pattern: TOKEN_PATTERN, type: 'token', category: 'token' },
  {
    pattern: URL_CREDENTIAL_PATTERN,
    type: 'credencial',
    category: 'url_credential',
  },
];

function collectMatches(text: string, rule: PatternRule): Detection[] {
  const results: Detection[] = [];
  rule.pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = rule.pattern.exec(text)) !== null) {
    results.push({
      type: rule.type,
      value: match[0],
      start: match.index,
      end: match.index + match[0].length,
      category: rule.category,
    });
  }
  return results;
}

/**
 * Resolve sobreposicoes entre detecções.
 * Ordena por posicao inicial e, para mesma posicao, pelo maior trecho primeiro.
 * Mantém apenas detecções que nao se sobrepoem a ja aceitas.
 */
function resolveOverlaps(detections: Detection[]): Detection[] {
  detections.sort((a, b) => a.start - b.start || b.end - a.end);
  const resolved: Detection[] = [];
  for (const detection of detections) {
    const last = resolved[resolved.length - 1];
    if (!last || detection.start >= last.end) {
      resolved.push(detection);
    }
    // Caso sobreponha: ignora (o trecho anterior, mais longo ou mais a esquerda, prevalece).
  }
  return resolved;
}

/**
 * Detecta dados sensíveis em um texto.
 *
 * Retorna uma lista de detecções com tipo, posicao e categoria.
 * Os valores detectados nao sao expostos fora deste modulo.
 *
 * Limitacao: a detecção por padroes nao identifica todos os dados pessoais
 * ou confidenciais. Ausência de detecção nao garante anonimização.
 */
export function detectSensitiveData(text: string): Detection[] {
  let all: Detection[] = [];
  for (const rule of PATTERN_RULES) {
    all = all.concat(collectMatches(text, rule));
  }
  return resolveOverlaps(all);
}

/**
 * Normaliza um valor detectado antes do calculo do HMAC.
 *
 * Regras:
 * - CPF/CNPJ/telefone: remove todos os caracteres não numéricos,
 *   de modo que `123.456.789-00` e `12345678900` produzam a mesma mascara.
 * - E-mail: caixa baixa.
 * - Token Bearer: remove o prefixo `Bearer `.
 */
export function normalizeValue(value: string, type: Detection['type']): string {
  let normalized = value;

  if (type === 'token') {
    normalized = normalized.replace(/^Bearer\s+/i, '');
  }

  if (type === 'cpf' || type === 'cnpj' || type === 'phone') {
    normalized = normalized.replace(/\D/g, '');
  }

  if (type === 'email') {
    normalized = normalized.toLowerCase();
  }

  return normalized.trim();
}

/**
 * Calcula a mascara HMAC para um valor normalizado.
 *
 * A mensagem assinada inclui a categoria, evitando colisoes semanticas
 * entre tipos diferentes (o mesmo valor como CPF e como telefone gera
 * mascaras distintas).
 */
export function maskValue(
  secretKey: string,
  category: string,
  normalizedValue: string,
): string {
  const message = `${category}|${normalizedValue}`;
  const hmac = computeHmac(secretKey, message);
  return hmac.slice(0, 16);
}

/**
 * Aplica mascara a todos os trechos detectados no texto.
 *
 * Substitui cada detecção por um placeholder do formato
 * `[TIPO_REDACTED:<hmac16>]`, onde o sufixo HMAC e determinístico
 * para o mesmo valor na mesma categoria.
 *
 * Processa da direita para a esquerda para preservar as posicoes originais.
 */
export function maskText(
  text: string,
  detections: Detection[],
  secretKey: string,
): string {
  if (detections.length === 0) {
    return text;
  }

  let result = text;
  const ordered = [...detections].sort((a, b) => b.start - a.start);

  for (const detection of ordered) {
    const normalized = normalizeValue(detection.value, detection.type);
    const hmac = maskValue(secretKey, detection.category, normalized);
    const placeholder = `[${detection.type.toUpperCase()}_REDACTED:${hmac}]`;
    result =
      result.slice(0, detection.start) +
      placeholder +
      result.slice(detection.end);
  }

  return result;
}
