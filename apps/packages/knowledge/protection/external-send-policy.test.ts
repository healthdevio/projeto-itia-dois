import { describe, it, assert } from 'node:test';
import { strict as assertStrict } from 'node:assert';
import type { Detection } from './types.js';
import type { ExternalSendConfig } from './external-send-policy.js';
import {
  loadExternalSendConfig,
  decideExternalSend,
} from './external-send-policy.js';

// -------------------- Configuração --------------------

describe('external-send-policy: carregamento de configuração', () => {
  it('deve usar valores seguros por padrão (ausência de configuração)', () => {
    const config = loadExternalSendConfig({});
    assertStrict.equal(config.enabled, true);
    assertStrict.equal(config.defaultAction, 'mask');
    assertStrict.equal(config.hmacKey, undefined);
    assertStrict.equal(config.blockOnSensitive, false);
    assertStrict.equal(config.auditEnabled, true);
  });

  it('deve ler variáveis de ambiente personalizadas', () => {
    const config = loadExternalSendConfig({
      EMBEDDING_EXTERNAL_SEND_ENABLED: 'false',
      EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'block',
      EMBEDDING_PROTECTION_HMAC_KEY: 'chave-teste',
      EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE: 'true',
      EMBEDDING_PROTECTION_AUDIT_ENABLED: 'false',
    });
    assertStrict.equal(config.enabled, false);
    assertStrict.equal(config.defaultAction, 'block');
    assertStrict.equal(config.hmacKey, 'chave-teste');
    assertStrict.equal(config.blockOnSensitive, true);
    assertStrict.equal(config.auditEnabled, false);
  });

  it('deve normalizar ação inválida para mask', () => {
    const config = loadExternalSendConfig({
      EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'qualquercoisa',
    });
    assertStrict.equal(config.defaultAction, 'mask');
  });
});

// -------------------- Decisão --------------------

describe('external-send-policy: decisão de envio', () => {
  function makeConfig(
    overrides: Partial<ExternalSendConfig> = {},
  ): ExternalSendConfig {
    return {
      enabled: true,
      defaultAction: 'mask',
      hmacKey: 'chave-secreta',
      blockOnSensitive: false,
      auditEnabled: true,
      ...overrides,
    };
  }

  const semDetecoes: Detection[] = [];
  const comDetecoes: Detection[] = [
    {
      type: 'cpf',
      value: '123.456.789-00',
      start: 0,
      end: 14,
      category: 'cpf',
    },
  ];

  it('deve bloquear quando envio externo está desabilitado', () => {
    const config = makeConfig({ enabled: false });
    const resultado = decideExternalSend(config, semDetecoes);
    assertStrict.equal(resultado.decision, 'block');
  });

  it('deve bloquear quando defaultAction é block (sem detecções)', () => {
    const config = makeConfig({ defaultAction: 'block' });
    const resultado = decideExternalSend(config, semDetecoes);
    assertStrict.equal(resultado.decision, 'block');
  });

  it('deve permitir quando defaultAction é allow e sem detecções', () => {
    const config = makeConfig({ defaultAction: 'allow' });
    const resultado = decideExternalSend(config, semDetecoes);
    assertStrict.equal(resultado.decision, 'permit');
  });

  it('deve permitir quando defaultAction é allow e com detecções (config explícita)', () => {
    const config = makeConfig({ defaultAction: 'allow' });
    const resultado = decideExternalSend(config, comDetecoes);
    assertStrict.equal(resultado.decision, 'permit');
    assertStrict.equal(resultado.reason, 'default_action_allow');
  });

  it('deve mascarar quando defaultAction é mask, com detecções e chave presente', () => {
    const resultado = decideExternalSend(makeConfig(), comDetecoes);
    assertStrict.equal(resultado.decision, 'mask');
    assertStrict.equal(resultado.reason, 'mask_sensitive_data');
  });

  it('deve permitir quando defaultAction é mask, sem detecções', () => {
    const resultado = decideExternalSend(makeConfig(), semDetecoes);
    assertStrict.equal(resultado.decision, 'permit');
    assertStrict.equal(resultado.reason, 'no_sensitive_data');
  });

  it('deve bloquear quando defaultAction é mask, com detecções e sem chave HMAC', () => {
    const config = makeConfig({ hmacKey: undefined });
    const resultado = decideExternalSend(config, comDetecoes);
    assertStrict.equal(resultado.decision, 'block');
    assertStrict.equal(resultado.reason, 'hmac_key_missing_for_mask');
  });

  it('deve bloquear quando blockOnSensitive está ativo e há detecções', () => {
    const config = makeConfig({ blockOnSensitive: true });
    const resultado = decideExternalSend(config, comDetecoes);
    assertStrict.equal(resultado.decision, 'block');
    assertStrict.equal(
      resultado.reason,
      'sensitive_detected_block_on_sensitive',
    );
  });

  it('deve não bloquear por blockOnSensitive quando não há detecções', () => {
    const config = makeConfig({ blockOnSensitive: true });
    const resultado = decideExternalSend(config, semDetecoes);
    assertStrict.equal(resultado.decision, 'permit');
  });
});
