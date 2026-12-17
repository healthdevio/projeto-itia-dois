import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const CANONICAL_GUIDANCE_SOURCE_KEY = 'omnia/global/core-guidance';
export const CANONICAL_GUIDANCE_PATH = fileURLToPath(
  new URL('../sources/BASE-CONHECIMENTO-OMNIA-ATUALIZADA.md', import.meta.url),
);

export interface CanonicalGuidance {
  /** Original bytes as loaded; hash is computed before any decoding or parsing. */
  bytes: Buffer;
  text: string;
  sha256: string;
  sectionNumbers: number[];
  pillarNumbers: number[];
  goldenRuleNumbers: number[];
}

export function parseCanonicalGuidance(
  bytes: Buffer,
  options: { expectedSha256?: string } = {},
): CanonicalGuidance {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (
    options.expectedSha256 &&
    sha256 !== options.expectedSha256.toLowerCase()
  ) {
    throw new Error(
      `Hash SHA-256 inesperado para a Base Global obrigatória: ${sha256}`,
    );
  }
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) {
    throw new Error(
      'A fonte canônica não é UTF-8 válido e não pode ser preservada sem perda.',
    );
  }

  // Use both explicit semantic markers and numbered body references. Headings alone
  // are insufficient because exported Markdown may flatten heading levels.
  const sectionNumbers = [...text.matchAll(/^#{1,6}\s+(\d+)\.(?:\s|$)/gm)].map(
    (match) => Number(match[1]),
  );
  const pillarNumbers = [...text.matchAll(/^#\s+Pilar\s+(\d+)\s+---/gm)].map(
    (match) => Number(match[1]),
  );
  const goldenRuleNumbers = [...text.matchAll(/^#{1,6}\s+GR-(\d{2})\b/gm)].map(
    (match) => Number(match[1]),
  );

  assertSequence(sectionNumbers, 33, 'seções numeradas');
  const sectionTitles = [
    'Como utilizar este documento',
    'O que é o Omnia',
    'Finalidade do Omnia',
    'O papel da IA do Omnia',
    'O que o Omnia não é',
    'Conversação e compreensão de linguagem',
    'Raciocínio e planejamento',
    'Recuperação de conhecimento --- RAG',
    'Memória e contexto',
    'Ferramentas e integrações',
    'Interfaces e formas de integração',
    'Princípios gerais de interação',
    'Interpretação das solicitações',
    'Dúvidas e informações ausentes',
    'Incerteza e confiabilidade',
    'Condução de tarefas',
    'Comunicação de resultados',
    'Correção de erros',
    'O que a IA pode fazer',
    'O que a IA não pode fazer',
    'Condições para utilizar ferramentas',
    'Proposta da IA não é autorização',
    'Ações com efeitos externos',
    'Limites do conhecimento',
    'Princípio de interpretação dos participantes',
    'Usuário final',
    'Administrador do sistema hospedeiro',
    'Administrador global do Omnia',
    'Outros participantes e serviços',
    'Contexto prevalece sobre suposições',
    'Instruções diretas à IA do Omnia',
    'Regra de interpretação em caso de conflito',
    'Síntese da identidade e do comportamento esperado',
  ];
  if (
    !sectionTitles.every((title, index) =>
      text.includes(`${index + 1}. ${title}`),
    )
  ) {
    throw new Error(
      'A fonte não contém o índice textual completo das 33 seções esperadas.',
    );
  }
  assertSequence(pillarNumbers, 6, 'pilares');
  assertSequence(goldenRuleNumbers, 15, 'Golden Rules');

  return {
    bytes,
    text,
    sha256,
    sectionNumbers,
    pillarNumbers,
    goldenRuleNumbers,
  };
}

function assertSequence(actual: number[], count: number, label: string): void {
  const expected = Array.from({ length: count }, (_, i) => i + 1);
  if (
    actual.length !== count ||
    actual.some((value, index) => value !== expected[index])
  ) {
    throw new Error(
      `Estrutura inválida: esperados ${count} ${label} sequenciais; encontrados ${actual.join(',')}.`,
    );
  }
}

export async function loadCanonicalGuidance(
  sourcePath = CANONICAL_GUIDANCE_PATH,
  options: { expectedSha256?: string } = {},
): Promise<CanonicalGuidance> {
  return parseCanonicalGuidance(await readFile(sourcePath), options);
}
