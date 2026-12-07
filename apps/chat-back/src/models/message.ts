import { z } from 'zod';
export type { Message } from '../../../packages/sdk/src/contracts.js';

export const messageSchema = z.object({
  message_id: z.string().trim().min(1, 'message_id é obrigatório'),
  message: z.string().trim().min(1, 'message é obrigatório'),
  date: z.string().trim().min(1, 'date não pode ser vazio').optional(),
  metadata: z.string().optional(),
  origin: z.string().trim().min(1, 'origin é obrigatório'),
});
