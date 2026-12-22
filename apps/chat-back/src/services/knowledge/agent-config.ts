import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { RequestIdentity } from '../../middleware/identity.js';
import { getPool } from '../../db/client.js';
import {
  DEFAULT_AGENT_CONFIG,
  defaultAgentConfig,
  pickPublicAgentConfig,
  readPublicAgentConfig,
  validateAgentConfigInput,
  type AgentConfigRecord,
  type AgentConfigValues,
  type PublicAgentConfig,
} from '../../../../packages/sdk/src/agent-config.js';
import { audit, transaction, type Scope } from './draft.js';

type ConfigRow = {
  agent_id: string;
  tenant_id: string;
  host_id: string;
  agent_name: string;
  name: string | null;
  description: string | null;
  welcome_message: string | null;
  widget_title: string | null;
  theme: string | null;
  custom_instructions: string | null;
  scope: string | null;
  boundaries: string | null;
  insufficient_evidence_message: string | null;
  version: number | null;
  updated_by: string | null;
  updated_at: Date | string | null;
};

const AGENT_CONFIG_SELECT = `
  select a.id as agent_id, h.tenant_id, h.host_id, a.name as agent_name,
    c.name, c.description, c.welcome_message, c.widget_title, c.theme,
    c.custom_instructions, c.scope, c.boundaries,
    c.insufficient_evidence_message, c.version, c.updated_by, c.updated_at
  from knowledge_agents a
  join knowledge_hosts h on h.host_id = a.host_id
  left join knowledge_agent_configs c
    on c.agent_id = a.id and c.host_id = h.host_id and c.tenant_id = h.tenant_id
`;

function timestampToString(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function valuesFromRow(row: ConfigRow): AgentConfigValues {
  if (row.name === null) return defaultAgentConfig(row.agent_name);
  const candidate = validateAgentConfigInput({
    name: row.name,
    description: row.description ?? '',
    welcomeMessage: row.welcome_message,
    widgetTitle: row.widget_title,
    theme: row.theme,
    customInstructions: row.custom_instructions ?? '',
    scope: row.scope ?? '',
    boundaries: row.boundaries ?? '',
    insufficientEvidenceMessage: row.insufficient_evidence_message,
  });
  if (candidate.ok) return candidate.value;
  return defaultAgentConfig(row.agent_name);
}

function recordFromRow(row: ConfigRow): AgentConfigRecord {
  return {
    agentId: row.agent_id,
    hostId: row.host_id,
    ...valuesFromRow(row),
    version: row.version ?? 0,
    updatedAt: timestampToString(row.updated_at),
  };
}

export function parseAgentConfigInput(input: unknown): AgentConfigValues {
  const validation = validateAgentConfigInput(input);
  if (!validation.ok) {
    const message =
      validation.errors.general ??
      Object.values(validation.errors).find(
        (error): error is string => typeof error === 'string' && !!error,
      ) ??
      'Configuração do agente inválida.';
    throw new BadRequestException(message);
  }
  return validation.value;
}

async function findAgentRow(
  execute: (text: string, values?: unknown[]) => Promise<{ rows: ConfigRow[] }>,
  tenantId: string,
  hostId: string,
  agentId: string,
  lock = false,
): Promise<ConfigRow | undefined> {
  const result = await execute(
    `${AGENT_CONFIG_SELECT}
     where a.id = $1 and h.host_id = $2 and h.tenant_id = $3
     ${lock ? 'for update of a' : ''}`,
    [agentId, hostId, tenantId],
  );
  return result.rows[0];
}

/**
 * Persistência e leitura da configuração de agente. A autorização de tenant e
 * host é sempre aplicada em SQL, inclusive para o runtime e o widget público.
 */
@Injectable()
export class AgentConfigService {
  async getForAdmin(scope: Scope, agentId: string): Promise<AgentConfigRecord> {
    const pool = getPool();
    const result = await pool.query<ConfigRow>(
      `${AGENT_CONFIG_SELECT}
       where a.id = $1 and h.host_id = $2 and h.tenant_id = $3`,
      [agentId, scope.host, scope.tenant],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Agente não encontrado.');
    return recordFromRow(row);
  }

  async updateForAdmin(
    scope: Scope,
    agentId: string,
    input: unknown,
  ): Promise<AgentConfigRecord> {
    const values = parseAgentConfigInput(input);
    try {
      return await transaction(async (client) => {
        const execute = (text: string, params?: unknown[]) =>
          client.query<ConfigRow>(text, params);
        const row = await findAgentRow(
          execute,
          scope.tenant,
          scope.host,
          agentId,
          true,
        );
        if (!row) throw new NotFoundException('Agente não encontrado.');

        const duplicate = await client.query(
          'select 1 from knowledge_agents where host_id=$1 and name=$2 and id<>$3',
          [scope.host, values.name, agentId],
        );
        if (duplicate.rowCount) {
          throw new ConflictException(
            'Já existe um agente com este nome neste sistema.',
          );
        }

        const saved = await client.query<{
          updated_at: Date | string;
          version: number;
        }>(
          `insert into knowledge_agent_configs(
             agent_id, tenant_id, host_id, name, description, welcome_message,
             widget_title, theme, custom_instructions, scope, boundaries,
             insufficient_evidence_message, version, updated_by, created_at, updated_at
           ) values (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1, $13, now(), now()
           )
           on conflict (agent_id) do update set
             tenant_id = excluded.tenant_id,
             host_id = excluded.host_id,
             name = excluded.name,
             description = excluded.description,
             welcome_message = excluded.welcome_message,
             widget_title = excluded.widget_title,
             theme = excluded.theme,
             custom_instructions = excluded.custom_instructions,
             scope = excluded.scope,
             boundaries = excluded.boundaries,
             insufficient_evidence_message = excluded.insufficient_evidence_message,
             version = knowledge_agent_configs.version + 1,
             updated_by = excluded.updated_by,
             updated_at = now()
           returning version, updated_at`,
          [
            agentId,
            scope.tenant,
            scope.host,
            values.name,
            values.description,
            values.welcomeMessage,
            values.widgetTitle,
            values.theme,
            values.customInstructions,
            values.scope,
            values.boundaries,
            values.insufficientEvidenceMessage,
            scope.actor,
          ],
        );
        await client.query(
          'update knowledge_agents set name=$1 where id=$2 and host_id=$3',
          [values.name, agentId, scope.host],
        );
        // A auditoria registra somente identidade e versão, nunca os textos privados.
        await audit(
          client,
          scope,
          `agent_config.update:v${saved.rows[0]?.version ?? 1}`,
          agentId,
        );
        const updated = await findAgentRow(
          execute,
          scope.tenant,
          scope.host,
          agentId,
        );
        if (!updated) throw new NotFoundException('Agente não encontrado.');
        return {
          ...recordFromRow(updated),
          version: Number(saved.rows[0]?.version ?? 1),
          updatedAt: timestampToString(saved.rows[0]?.updated_at ?? null),
        };
      });
    } catch (error) {
      const code = (error as { code?: string; cause?: { code?: string } })
        ?.code;
      const causeCode = (error as { cause?: { code?: string } })?.cause?.code;
      if (code === '23505' || causeCode === '23505') {
        throw new ConflictException(
          'Já existe um agente com este nome neste sistema.',
        );
      }
      throw error;
    }
  }

  async getRuntime(identity: RequestIdentity): Promise<AgentConfigValues> {
    const agentId = identity.widget?.agentId;
    if (!agentId) return defaultAgentConfig();
    if (!identity.tenantId || !identity.knowledgeHostId) {
      return defaultAgentConfig(identity.widget?.name);
    }
    try {
      const result = await getPool().query<ConfigRow>(
        `${AGENT_CONFIG_SELECT}
         where a.id = $1 and h.tenant_id = $2 and h.host_id = $3`,
        [agentId, identity.tenantId, identity.knowledgeHostId],
      );
      const row = result.rows[0];
      return row
        ? valuesFromRow(row)
        : defaultAgentConfig(identity.widget?.name);
    } catch {
      // A configuração editorial é opcional; uma indisponibilidade não pode
      // revelar dados de outro tenant nem impedir o turno com os padrões.
      return defaultAgentConfig(identity.widget?.name);
    }
  }

  async getPublic(identity: RequestIdentity): Promise<PublicAgentConfig> {
    if (!identity.widget?.agentId) {
      return readPublicAgentConfig(null, identity.widget?.name);
    }
    const config = await this.getRuntime(identity);
    return pickPublicAgentConfig(config);
  }
}

export async function resolverAgentConfig(
  identity: RequestIdentity,
): Promise<AgentConfigValues> {
  return new AgentConfigService().getRuntime(identity);
}

export async function resolverPublicAgentConfig(
  identity: RequestIdentity,
): Promise<PublicAgentConfig> {
  return new AgentConfigService().getPublic(identity);
}

export function defaultAgentConfigValues(): AgentConfigValues {
  return { ...DEFAULT_AGENT_CONFIG };
}
