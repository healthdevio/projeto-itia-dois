import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const MAX_REQUEST_BYTES = 32 * 1024;
const REPORTS = [
  { id: 'R-42', title: 'Relatório de atividade', status: 'available' },
  { id: 'R-77', title: 'Resumo operacional', status: 'available' },
];
const ADMIN_REPORTS = [
  { id: 'A-01', title: 'Auditoria de acessos', classification: 'restricted' },
  { id: 'A-02', title: 'Resumo administrativo', classification: 'restricted' },
];

const TOOLS = [
  {
    name: 'explain_module',
    description:
      'Explica como funciona um módulo ou funcionalidade do sistema.',
    input_schema: {
      type: 'object',
      properties: {
        module: { type: 'string', enum: ['relatórios', 'usuários'] },
      },
      required: ['module'],
      additionalProperties: false,
    },
    required_permissions: ['system.help'],
  },
  {
    name: 'get_report',
    description: 'Consulta um relatório disponível pelo identificador.',
    input_schema: {
      type: 'object',
      properties: {
        reportId: { type: 'string', enum: REPORTS.map(({ id }) => id) },
      },
      required: ['reportId'],
      additionalProperties: false,
    },
    required_permissions: ['reports.read'],
  },
  {
    name: 'list_admin_reports',
    description:
      'Lista relatórios administrativos restritos para administradores.',
    input_schema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    required_permissions: ['reports.admin_read'],
  },
];

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function equalSecret(candidate, expected) {
  const left = Buffer.from(candidate ?? '');
  const right = Buffer.from(expected ?? '');
  return (
    left.length > 0 &&
    left.length === right.length &&
    timingSafeEqual(left, right)
  );
}

function principalFrom(value) {
  if (
    !isPlainObject(value) ||
    typeof value.user_id !== 'string' ||
    !value.user_id.trim()
  ) {
    return null;
  }
  if (value.user_id.length > 128) return null;
  if (
    value.tenant_id !== undefined &&
    (typeof value.tenant_id !== 'string' || value.tenant_id.length > 128)
  ) {
    return null;
  }
  return {
    user_id: value.user_id,
    ...(value.tenant_id ? { tenant_id: value.tenant_id } : {}),
  };
}

function roleFor(principal, env) {
  const configuredAdmin = env.HOST_REFERENCE_ADMIN_USER_ID?.trim();
  return configuredAdmin && principal.user_id === configuredAdmin
    ? 'admin'
    : 'user';
}

function permissionsFor(role) {
  return role === 'admin'
    ? ['system.help', 'reports.read', 'reports.admin_read']
    : ['system.help', 'reports.read'];
}

function contextFor(principal, env) {
  const role = roleFor(principal, env);
  return {
    chat_context: {
      user: {
        display_name:
          role === 'admin' ? 'Usuário administrador' : 'Usuário comum',
      },
      profile: { role },
      current_page: 'relatórios',
      system_context:
        'Host de referência do Chat Omnia; dados sintéticos para demonstração.',
      permissions: permissionsFor(role),
    },
    tools: TOOLS,
  };
}

function validateArguments(tool, value) {
  if (!isPlainObject(value)) return false;
  if (tool.name === 'explain_module') {
    return (
      Object.keys(value).length === 1 &&
      ['relatórios', 'usuários'].includes(value.module)
    );
  }
  if (tool.name === 'get_report') {
    return (
      Object.keys(value).length === 1 &&
      REPORTS.some(({ id }) => id === value.reportId)
    );
  }
  return tool.name === 'list_admin_reports' && Object.keys(value).length === 0;
}

function execute(principal, call, env) {
  if (
    !isPlainObject(call) ||
    typeof call.id !== 'string' ||
    !call.id.trim() ||
    typeof call.tool_name !== 'string' ||
    !isPlainObject(call.arguments)
  ) {
    return {
      status: 400,
      body: { code: 'invalid_arguments', message: 'ToolCall inválida.' },
    };
  }

  const tool = TOOLS.find(({ name }) => name === call.tool_name);
  if (!tool)
    return {
      status: 404,
      body: { code: 'not_found', message: 'Ferramenta inexistente.' },
    };
  const role = roleFor(principal, env);
  const permissions = permissionsFor(role);
  if (
    !tool.required_permissions.every((permission) =>
      permissions.includes(permission),
    )
  ) {
    return {
      status: 403,
      body: { code: 'forbidden', message: 'Acesso não autorizado.' },
    };
  }
  if (!validateArguments(tool, call.arguments)) {
    return {
      status: 422,
      body: { code: 'invalid_arguments', message: 'Argumentos inválidos.' },
    };
  }

  if (tool.name === 'explain_module') {
    const text =
      call.arguments.module === 'relatórios'
        ? 'O módulo de relatórios apresenta dados sintéticos e permite consultar relatórios autorizados.'
        : 'O módulo de usuários apresenta informações de perfil permitidas pelo Host.';
    return {
      status: 200,
      body: { module: call.arguments.module, explanation: text },
    };
  }
  if (tool.name === 'get_report') {
    return {
      status: 200,
      body: REPORTS.find(({ id }) => id === call.arguments.reportId),
    };
  }
  return { status: 200, body: { reports: ADMIN_REPORTS } };
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_REQUEST_BYTES) {
      const error = new Error('Request body too large');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Invalid JSON');
    error.status = 400;
    throw error;
  }
}

function writeJson(res, status, body) {
  const serialized = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(serialized),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(serialized);
}

export function createReferenceHostServer(env = process.env) {
  return createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') {
      return writeJson(res, 200, { status: 'ok' });
    }
    if (
      req.method !== 'POST' ||
      !['/api/omnia/context', '/api/omnia/tools/execute'].includes(
        req.url ?? '',
      )
    ) {
      return writeJson(res, 404, {
        code: 'not_found',
        message: 'Rota inexistente.',
      });
    }
    const expectedKey = env.HOST_REFERENCE_API_KEY?.trim();
    const authorization = req.headers.authorization ?? '';
    const providedKey = authorization.startsWith('Bearer ')
      ? authorization.slice(7)
      : '';
    if (!equalSecret(providedKey, expectedKey)) {
      return writeJson(res, 401, {
        code: 'unauthorized',
        message: 'Autenticação do serviço inválida.',
      });
    }

    try {
      const input = await readJson(req);
      const principal = principalFrom(input?.principal);
      if (!principal)
        return writeJson(res, 401, {
          code: 'unauthorized',
          message: 'Identidade inválida.',
        });
      if (req.url === '/api/omnia/context') {
        return writeJson(res, 200, contextFor(principal, env));
      }
      const result = execute(principal, input?.tool_call, env);
      return writeJson(res, result.status, result.body);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 400;
      return writeJson(res, status, {
        code: status === 413 ? 'invalid_arguments' : 'invalid_arguments',
        message:
          status === 413
            ? 'Corpo excede o limite permitido.'
            : 'JSON inválido.',
      });
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const server = createReferenceHostServer();
  const port = Number(process.env.HOST_REFERENCE_PORT ?? 4319);
  const host = process.env.HOST_REFERENCE_BIND ?? '127.0.0.1';
  server.listen(port, host, () => {
    const address = server.address();
    const actualPort =
      typeof address === 'object' && address ? address.port : port;
    process.stdout.write(
      `HOST_REFERENCE_LISTENING=http://${host}:${actualPort}\n`,
    );
  });
  const close = () => server.close(() => process.exit(0));
  process.on('SIGINT', close);
  process.on('SIGTERM', close);
}
