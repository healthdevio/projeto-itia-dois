import { RestApiError } from '../rest/restChatDataSource.ts';

export function getStreamFailureMessage(error: unknown): string {
  if (error instanceof RestApiError) {
    if (error.status === 401 || error.status === 403) {
      return 'A conexão com o chat não foi autorizada. Atualize a página e tente novamente.';
    }
    if (error.code === 'timeout') {
      return 'O canal do chat não abriu a tempo. Verifique a conexão e tente novamente.';
    }
    if (error.code === 'network') {
      return 'Não foi possível conectar ao serviço do chat. Verifique a conexão e tente novamente.';
    }
  }
  return 'Não foi possível concluir a resposta. O trecho recebido está incompleto.';
}
