import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { type Scope, transaction, audit, base } from './draft.js';
export function nameOf(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 100)
    throw new BadRequestException('Informe um nome de até 100 caracteres.');
  return value.trim();
}
export function dailyLimit() {
  const n = Number(process.env.KNOWLEDGE_UPLOAD_MAX_DAILY || 20);
  return Number.isInteger(n) && n > 0 && n <= 1000 ? n : 20;
}
export function account(s: Scope) {
  return transaction(async (c) => {
    if (s.registryHost) {
      if (s.role === 'admin')
        await c.query(
          "insert into knowledge_bases(name,scope,host_id) values($1,'host',$1) on conflict do nothing",
          [s.registryHost],
        );
      // Only the signed Registry binding may enroll a pre-existing private base.
      await c.query(
        `insert into knowledge_hosts(host_id,tenant_id,name,base_id) select host_id,$1,name,id from knowledge_bases where scope='host' and host_id=$2 on conflict do nothing`,
        [s.tenant, s.registryHost],
      );
      const mismatch = await c.query(
        'select from knowledge_hosts where host_id=$1 and tenant_id<>$2',
        [s.registryHost, s.tenant],
      );
      if (mismatch.rowCount)
        throw new ConflictException('Vínculo de sistema inconsistente.');
    }
    const hosts = await c.query(
      `select h.host_id as id,h.name,h.base_id as "baseId",coalesce(h.host_id=$2,false) as integrated,
 (select count(*)::int from knowledge_documents d join knowledge_base_releases r on r.id=d.release_id where r.knowledge_base_id=h.base_id and r.status='published') as documents,
 (select count(*)::int from knowledge_uploads where knowledge_base_id=h.base_id and tenant_id=$1 and status='failed' and metadata->>'stage' is distinct from 'discarded') as errors,
 exists(select from knowledge_base_releases where knowledge_base_id=h.base_id and status='published') as published
 from knowledge_hosts h where h.tenant_id=$1 order by integrated desc,h.name`,
      [s.tenant, s.registryHost],
    );
    const agents = await c.query(
      'select a.id,a.name,a.host_id as "hostId" from knowledge_agents a join knowledge_hosts h using(host_id) where h.tenant_id=$1 order by a.name',
      [s.tenant],
    );
    return {
      dailyLimit: dailyLimit(),
      hosts: hosts.rows,
      agents: agents.rows,
      role: s.role,
      actor: s.actor,
    };
  });
}
export function findAgent(s: Scope, id: string) {
  return transaction(async (c) => {
    const result = await c.query<{ id: string; hostId: string; name: string }>(
      `select a.id,a.name,a.host_id as "hostId" from knowledge_agents a
       join knowledge_hosts h using(host_id)
       where h.tenant_id=$1 and a.host_id=$2 and a.id=$3`,
      [s.tenant, s.host, id],
    );
    if (!result.rows[0]) throw new NotFoundException('Agente não encontrado.');
    return result.rows[0];
  });
}
export function register(s: Scope, name: string, agent: boolean) {
  return transaction(async (c) => {
    const id = agent ? s.host : 'host_' + randomUUID();
    if (agent) {
      await base(c, s);
      const result = await c.query(
        'insert into knowledge_agents(host_id,name) values($1,$2) on conflict do nothing returning id',
        [id, name],
      );
      if (!result.rowCount)
        throw new ConflictException('Este agente já existe.');
      const agentId = String(result.rows[0].id);
      await audit(c, s, 'agent', agentId);
      return { id: agentId };
    } else {
      await c.query(
        `with b as (insert into knowledge_bases(name,scope,host_id) values($1,'host',$2) returning id) insert into knowledge_hosts select $2,$3,$1,id from b`,
        [name, id, s.tenant],
      );
      await audit(c, { ...s, host: id }, 'host', id);
    }
    return { id };
  });
}
