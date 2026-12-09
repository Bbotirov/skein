import type { ProviderAuthType, ProviderProtocol, ThinkingEffort } from './settings';

export interface ProviderPreset {
  id: string;
  label: string;
  group: 'recommended' | 'more' | 'custom';
  protocol: ProviderProtocol;
  authType: ProviderAuthType;
  allowEmptyKey?: boolean;
  defaultBaseUrl: string;
  docsUrl: string;
  purchaseUrl?: string;
  supportsTokenPlan?: boolean;
  defaultContextWindow?: number;
  suggestedModels: string[];
  color: string;
}

export interface ModelDescriptor {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  providerColor: string;
  isDefault: boolean;
  isNew?: boolean;
  badgeText?: string;
  rateLabel: string;
  maxContextWindow: number;
  defaultContextWindow: number;
  supportsThinking: boolean;
  defaultThinking: boolean;
  defaultEffort: ThinkingEffort;
  capabilities: Array<'tools' | 'vision' | 'streaming' | 'thinking'>;
  inputPricePer1M?: number;
  outputPricePer1M?: number;
}

export interface SafeProviderView {
  id: string;
  presetId?: string;
  label: string;
  type: 'preset' | 'openai-compatible' | 'anthropic-compatible';
  protocol: ProviderProtocol;
  authType: ProviderAuthType;
  baseUrl: string;
  maskedKey: string;
  hasKey: boolean;
  models: string[];
  tokenPlan?: boolean;
}

export interface AddProviderInput {
  id?: string;
  presetId?: string;
  label: string;
  type: 'preset' | 'openai-compatible' | 'anthropic-compatible';
  protocol: ProviderProtocol;
  authType: ProviderAuthType;
  baseUrl: string;
  apiKey: string;
  tokenPlan?: boolean;
  models: string[];
  contextWindow?: number;
}

export interface ValidationRequest {
  baseUrl: string;
  protocol: ProviderProtocol;
  authType: ProviderAuthType;
  apiKey: string;
  probeModel?: string;
}

export interface ValidationResult {
  ok: boolean;
  models: string[];
  message: string;
  statusCode?: number;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'alibaba-cn',
    label: 'Alibaba Cloud Model Studio - China',
    group: 'recommended',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    docsUrl: 'https://bailian.console.aliyun.com/',
    purchaseUrl: 'https://bailian.console.aliyun.com/',
    supportsTokenPlan: true,
    suggestedModels: ['qwen-max', 'qwen-plus', 'qwen-coder-plus', 'qwq-plus'],
    color: '#FF6A00',
  },
  {
    id: 'alibaba-sg',
    label: 'Alibaba Cloud Model Studio - Singapore',
    group: 'recommended',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    docsUrl: 'https://www.alibabacloud.com/help/en/model-studio',
    purchaseUrl: 'https://www.alibabacloud.com/product/model-studio',
    supportsTokenPlan: true,
    suggestedModels: ['qwen-max', 'qwen-plus', 'qwen-coder-plus'],
    color: '#FF6A00',
  },
  {
    id: 'alibaba-us',
    label: 'Alibaba Cloud Model Studio - America',
    group: 'recommended',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1',
    docsUrl: 'https://www.alibabacloud.com/help/en/model-studio',
    supportsTokenPlan: true,
    suggestedModels: ['qwen-max', 'qwen-plus'],
    color: '#FF6A00',
  },
  {
    id: 'qwencloud-cn',
    label: 'QwenCloud - China',
    group: 'recommended',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    docsUrl: 'https://qwen.ai/',
    supportsTokenPlan: true,
    suggestedModels: ['qwen3-coder-plus', 'qwen3-235b-a22b'],
    color: '#615CED',
  },
  {
    id: 'qwencloud-sg',
    label: 'QwenCloud - Singapore',
    group: 'recommended',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    docsUrl: 'https://qwen.ai/',
    supportsTokenPlan: true,
    suggestedModels: ['qwen3-coder-plus', 'qwen3-235b-a22b'],
    color: '#615CED',
  },
  {
    id: 'zai-cn',
    label: 'Z.ai - China',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    docsUrl: 'https://open.bigmodel.cn/',
    supportsTokenPlan: true,
    suggestedModels: ['glm-4.7', 'glm-4.5-air'],
    color: '#EAEAEA',
  },
  {
    id: 'zai-intl',
    label: 'Z.ai - International',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.z.ai/api/paas/v4',
    docsUrl: 'https://z.ai/',
    supportsTokenPlan: true,
    suggestedModels: ['glm-4.7', 'glm-4.5-air'],
    color: '#EAEAEA',
  },
  {
    id: 'kimi',
    label: 'Kimi',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    docsUrl: 'https://platform.moonshot.cn/',
    supportsTokenPlan: true,
    suggestedModels: ['kimi-k2-0711-preview', 'moonshot-v1-128k'],
    color: '#D8DEE9',
  },
  {
    id: 'minimax-cn',
    label: 'MiniMax - China',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.minimaxi.com/v1',
    docsUrl: 'https://platform.minimaxi.com/',
    supportsTokenPlan: true,
    suggestedModels: ['MiniMax-M1', 'MiniMax-Text-01'],
    color: '#F04E6E',
  },
  {
    id: 'minimax-intl',
    label: 'MiniMax - International',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.minimax.io/v1',
    docsUrl: 'https://www.minimax.io/',
    supportsTokenPlan: true,
    suggestedModels: ['MiniMax-M1', 'MiniMax-Text-01'],
    color: '#F04E6E',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    docsUrl: 'https://platform.deepseek.com/',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    color: '#4D96FF',
  },
  {
    id: 'xiaomi-mimo-cn',
    label: 'Xiaomi MIMO - China',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.xiaomimimo.com/v1',
    docsUrl: 'https://platform.xiaomimimo.com/',
    suggestedModels: ['mimo-v2-flash', 'mimo-v2-pro'],
    color: '#FF6900',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.openai.com/v1',
    docsUrl: 'https://platform.openai.com/api-keys',
    suggestedModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'gpt-5'],
    color: '#10A37F',
  },
  {
    id: 'google',
    label: 'Google',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    docsUrl: 'https://aistudio.google.com/apikey',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    color: '#4285F4',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    docsUrl: 'https://openrouter.ai/keys',
    suggestedModels: ['anthropic/claude-sonnet-4', 'openai/gpt-4o', 'deepseek/deepseek-r1'],
    color: '#8E6FF7',
  },
  {
    id: 'nvidia-nim',
    label: 'NVIDIA NIM',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    docsUrl: 'https://build.nvidia.com/',
    defaultContextWindow: 131072,
    suggestedModels: [
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'z-ai/glm-5.3-flash',
      'minimaxai/minimax-m3.1-flash',
      'mistralai/mistral-large-4-1t-a52b',
    ],
    color: '#76B900',
  },
  {
    id: 'groq',
    label: 'Groq',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    docsUrl: 'https://console.groq.com/keys',
    defaultContextWindow: 131072,
    suggestedModels: ['llama-3.3-70b-versatile', 'qwen-qwq-32b', 'llama-3.1-8b-instant'],
    color: '#F55036',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    docsUrl: 'https://console.mistral.ai/api-keys',
    defaultContextWindow: 131072,
    suggestedModels: ['mistral-large-latest', 'codestral-latest', 'mistral-small-latest'],
    color: '#FA520F',
  },
  {
    id: 'xai',
    label: 'xAI',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.x.ai/v1',
    docsUrl: 'https://console.x.ai/',
    defaultContextWindow: 131072,
    suggestedModels: ['grok-3', 'grok-3-mini', 'grok-2-latest'],
    color: '#E5E7EB',
  },
  {
    id: 'together',
    label: 'Together',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    docsUrl: 'https://api.together.xyz/settings/api-keys',
    defaultContextWindow: 131072,
    suggestedModels: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'deepseek-ai/DeepSeek-R1',
    ],
    color: '#0F6FFF',
  },
  {
    id: 'fireworks',
    label: 'Fireworks',
    group: 'more',
    protocol: 'openai',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    docsUrl: 'https://fireworks.ai/account/api-keys',
    defaultContextWindow: 131072,
    suggestedModels: [
      'accounts/fireworks/models/deepseek-r1',
      'accounts/fireworks/models/llama-v3p3-70b-instruct',
    ],
    color: '#9B51E0',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    group: 'more',
    protocol: 'openai',
    authType: 'none',
    allowEmptyKey: true,
    defaultBaseUrl: 'http://localhost:11434/v1',
    docsUrl: 'https://ollama.com/library',
    defaultContextWindow: 128000,
    suggestedModels: ['llama3.2', 'qwen2.5-coder', 'deepseek-r1'],
    color: '#D4D4D8',
  },
  {
    id: 'custom-openai',
    label: 'OpenAI Compatible',
    group: 'custom',
    protocol: 'openai',
    authType: 'bearer',
    allowEmptyKey: true,
    defaultBaseUrl: 'http://localhost:11434/v1',
    docsUrl: 'https://platform.openai.com/docs/api-reference',
    suggestedModels: [],
    color: '#73CD94',
  },
  {
    id: 'custom-anthropic',
    label: 'Anthropic Compatible',
    group: 'custom',
    protocol: 'anthropic',
    authType: 'api-key',
    allowEmptyKey: true,
    defaultBaseUrl: 'https://api.anthropic.com',
    docsUrl: 'https://docs.anthropic.com/en/api/messages',
    suggestedModels: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219'],
    color: '#D97757',
  },
];

export const BUILTIN_DEMO_MODELS: ModelDescriptor[] = [
  {
    id: 'local-auto',
    name: 'Auto (Mock)',
    providerId: 'local-mock',
    providerName: 'Local Demo',
    providerColor: '#E6CE6A',
    isDefault: true,
    rateLabel: 'Local',
    maxContextWindow: 200000,
    defaultContextWindow: 200000,
    supportsThinking: false,
    defaultThinking: false,
    defaultEffort: 'medium',
    capabilities: ['tools', 'streaming'],
  },
  {
    id: 'local-efficient',
    name: 'Efficient (Mock)',
    providerId: 'local-mock',
    providerName: 'Local Demo',
    providerColor: '#E6CE6A',
    isDefault: true,
    rateLabel: 'Local',
    maxContextWindow: 200000,
    defaultContextWindow: 200000,
    supportsThinking: false,
    defaultThinking: false,
    defaultEffort: 'medium',
    capabilities: ['tools', 'streaming'],
  },
  {
    id: 'local-qwen4-max',
    name: 'Qwen4-Max (Demo)',
    providerId: 'qwencloud-sg',
    providerName: 'QwenCloud',
    providerColor: '#615CED',
    isDefault: true,
    rateLabel: 'Demo',
    maxContextWindow: 1000000,
    defaultContextWindow: 400000,
    supportsThinking: true,
    defaultThinking: true,
    defaultEffort: 'extraHigh',
    capabilities: ['tools', 'streaming', 'thinking'],
  },
  {
    id: 'local-minimax-m4',
    name: 'MiniMax-M4 (Demo)',
    providerId: 'minimax-intl',
    providerName: 'MiniMax',
    providerColor: '#F04E6E',
    isDefault: true,
    rateLabel: 'Demo',
    maxContextWindow: 1000000,
    defaultContextWindow: 1000000,
    supportsThinking: true,
    defaultThinking: true,
    defaultEffort: 'high',
    capabilities: ['tools', 'streaming', 'thinking'],
  },
  {
    id: 'local-glm-5.4',
    name: 'GLM-5.4 (Demo)',
    providerId: 'zai-intl',
    providerName: 'Z.ai',
    providerColor: '#EAEAEA',
    isDefault: true,
    isNew: true,
    rateLabel: 'Demo',
    maxContextWindow: 1000000,
    defaultContextWindow: 400000,
    supportsThinking: true,
    defaultThinking: true,
    defaultEffort: 'maximum',
    capabilities: ['tools', 'streaming', 'thinking'],
  },
  {
    id: 'local-deepseek-v4-pro',
    name: 'DeepSeek-V4-Pro (Demo)',
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    providerColor: '#4D96FF',
    isDefault: true,
    rateLabel: 'Demo',
    maxContextWindow: 400000,
    defaultContextWindow: 200000,
    supportsThinking: true,
    defaultThinking: true,
    defaultEffort: 'maximum',
    capabilities: ['tools', 'streaming', 'thinking'],
  },
  {
    id: 'local-deepseek-flash',
    name: 'DeepSeek-Flash (Demo)',
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    providerColor: '#4D96FF',
    isDefault: true,
    rateLabel: 'Demo',
    maxContextWindow: 400000,
    defaultContextWindow: 200000,
    supportsThinking: true,
    defaultThinking: true,
    defaultEffort: 'maximum',
    capabilities: ['tools', 'streaming', 'thinking'],
  },
  {
    id: 'local-kimi-k3',
    name: 'Kimi-K3.1-Pro (Demo)',
    providerId: 'kimi',
    providerName: 'Kimi',
    providerColor: '#D8DEE9',
    isDefault: true,
    rateLabel: 'Demo',
    maxContextWindow: 1000000,
    defaultContextWindow: 400000,
    supportsThinking: true,
    defaultThinking: true,
    defaultEffort: 'high',
    capabilities: ['tools', 'streaming', 'thinking'],
  },
  {
    id: 'local-mimo-v2.6',
    name: 'MiMo-V2.6-Pro (Demo)',
    providerId: 'xiaomi-mimo-cn',
    providerName: 'Xiaomi MIMO',
    providerColor: '#FF6900',
    isDefault: true,
    isNew: true,
    rateLabel: 'Demo',
    maxContextWindow: 400000,
    defaultContextWindow: 200000,
    supportsThinking: true,
    defaultThinking: true,
    defaultEffort: 'maximum',
    capabilities: ['tools', 'streaming', 'thinking'],
  },
];

export const EFFORT_LABELS: Record<ThinkingEffort, string> = {
  medium: 'Medium',
  high: 'High',
  maximum: 'Maximum',
  extraHigh: 'Extra high',
};

export function formatContextMark(tokens: number): string {
  if (tokens >= 1000000) return `${Math.round(tokens / 1000000)}M`;
  return `${Math.round(tokens / 1000)}K`;
}
