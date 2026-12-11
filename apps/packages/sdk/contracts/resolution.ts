import type { KnowledgeRequest } from './knowledge-request.js';
import type { KnowledgeSource } from './knowledge-response.js';

export type Capability = 'direct' | 'rag' | 'tool' | 'clarification';
export type ResolutionStatus = 'resolved' | 'partial' | 'unresolved';
export type ContinuationAction = 'finalize' | 'continue' | 'clarify' | 'stop';
export interface UserNeed {
  goal: string;
  context: string[];
  missingInformation: string[];
  ambiguous: boolean;
  objectives: string[];
}
export interface AvailableTool {
  name: string;
  description: string;
  input_schema: unknown;
}
export interface ToolCallRequest {
  id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  context: { conversation_id: string };
}
export interface ToolResult {
  tool_call_id: string;
  success: boolean;
  output?: unknown;
  error?: { code: string; message: string };
}
export interface CapabilityDecision {
  capability: Capability;
  reason: string;
  toolName?: string;
}
export interface KnowledgeRetrievalRequest extends KnowledgeRequest {
  requestId: string;
}
export interface KnowledgeInterpretation {
  requestId: string;
  relevantSources: KnowledgeSource[];
  context: string;
  useful: boolean;
}
export interface ToolInterpretation {
  toolCallId: string;
  status: 'success' | 'empty' | 'error' | 'invalid';
  summary: string;
  useful: boolean;
  output?: unknown;
}
export interface ResolutionAssessment {
  status: ResolutionStatus;
  satisfiedObjectives: string[];
  remainingObjectives: string[];
  clarificationNeeded: boolean;
  reason: string;
}
export interface ResolutionControl {
  action: ContinuationAction;
  iteration: number;
  maxIterations: number;
  reason: string;
}
export interface KnowledgeRetrievalOutcome {
  requestId: string;
  status: 'success' | 'empty' | 'failed' | 'invalid';
  error?: string;
}
