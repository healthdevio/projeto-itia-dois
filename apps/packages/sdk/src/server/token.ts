import { createHmac, randomUUID } from 'node:crypto';

export type EmbedClaims = {
  system: string;
  tenant: string;
  subject: string;
  session: string;
  origin: string;
  kid: string;
  page?: string;
  /** Approved by the Host server. Never copy a browser-supplied ID into a signed claim. */
  agentId?: string;
  purpose?: 'widget-installation';
};

// Only call after resolving the active session and approving the page on the server.
export function issueEmbedToken(claims: EmbedClaims, secret: string) {
  if (secret.trim().length < 32) throw new Error('Invalid signing key');
  const origin = new URL(claims.origin);
  if (
    origin.origin !== claims.origin ||
    (origin.protocol !== 'https:' &&
      (claims.agentId ||
        process.env.NODE_ENV === 'production' ||
        origin.protocol !== 'http:' ||
        !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))
  )
    throw new Error('Invalid embed origin');
  const iat = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      ...claims,
      aud: 'omnia',
      iat,
      exp: iat + 60,
      nonce: randomUUID(),
    }),
  ).toString('base64url');
  const body = 'v2.' + payload;
  return (
    body + '.' + createHmac('sha256', secret).update(body).digest('base64url')
  );
}
