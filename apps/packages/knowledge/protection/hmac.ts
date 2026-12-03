import { createHmac } from 'node:crypto';

/**
 * Calcula um HMAC-SHA256 determinístico.
 *
 * A mesma entrada com a mesma chave produz sempre o mesmo output,
 * permitindo que um dado sensível receba a mesma mascara em documentos
 * e consultas, sem expor o valor original. A funcao e reversível apenas
 * para quem possua a chave secreta, que nunca deixa o ambiente local.
 */
export function computeHmac(secretKey: string, message: string): string {
  return createHmac('sha256', secretKey).update(message).digest('hex');
}
