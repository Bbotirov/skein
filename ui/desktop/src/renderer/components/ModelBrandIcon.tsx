import React from 'react';

export interface ModelBrandIconProps {
  id: string;
  providerId?: string;
  color?: string;
  size?: number;
}

export const ModelBrandIcon: React.FC<ModelBrandIconProps> = ({
  id,
  providerId = '',
  color = 'var(--accent)',
  size = 15,
}) => {
  const key = `${id} ${providerId}`.toLowerCase();

  if (key.includes('auto') || key.includes('efficient') || key.includes('local-mock')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path
          d="M8 1.5L9.7 6.3L14.5 8L9.7 9.7L8 14.5L6.3 9.7L1.5 8L6.3 6.3L8 1.5Z"
          stroke={color}
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <circle cx="8" cy="8" r="1.4" fill={color} />
      </svg>
    );
  }

  if (key.includes('qwen') || key.includes('alibaba')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <polygon
          points="8,1.5 13.5,4.7 13.5,11.3 8,14.5 2.5,11.3 2.5,4.7"
          stroke="#615CED"
          strokeWidth="1.4"
          fill="rgba(97, 92, 237, 0.16)"
        />
        <circle cx="8" cy="8" r="2.2" stroke="#8E8BFF" strokeWidth="1.3" />
      </svg>
    );
  }

  if (key.includes('minimax')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <rect x="2.2" y="5" width="1.8" height="6" rx="0.9" fill="#F04E6E" />
        <rect x="5.3" y="2.8" width="1.8" height="10.4" rx="0.9" fill="#F04E6E" />
        <rect x="8.4" y="4.2" width="1.8" height="7.6" rx="0.9" fill="#F04E6E" />
        <rect x="11.5" y="6" width="1.8" height="4" rx="0.9" fill="#F04E6E" />
      </svg>
    );
  }

  if (key.includes('glm') || key.includes('zai')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <rect x="2" y="2" width="12" height="12" rx="3" fill="#EAEAEA" />
        <path d="M5 5.3H11L5.2 10.7H11" stroke="#141412" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('deepseek')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path
          d="M2.2 9.4C2.2 6.2 4.8 4 8.2 4C11.2 4 13.6 6 13.8 8.6C13.9 10.4 12.6 12 10.2 12C8.3 12 7.2 11 6.4 10.2C5.2 11.4 3.2 11.4 2.2 9.4Z"
          fill="#4D96FF"
        />
        <circle cx="9.8" cy="7.2" r="1" fill="#10110E" />
      </svg>
    );
  }

  if (key.includes('kimi')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M4 2.8V13.2M11.6 3.2L5.5 8L11.8 13.2" stroke="#D8DEE9" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('mimo') || key.includes('xiaomi')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path
          d="M12.5 3.2C8 3.2 4 6.1 4 10.4C4 11.6 4.5 12.5 5.4 12.8C9.7 12.8 12.8 9.2 12.5 3.2Z"
          stroke="#FF6900"
          strokeWidth="1.4"
          fill="rgba(255, 105, 0, 0.2)"
        />
        <path d="M4.2 12.5L8.8 7.8" stroke="#FF6900" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('nvidia') || key.includes('nemotron')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <rect x="2" y="2" width="12" height="12" rx="3" fill="rgba(118, 185, 0, 0.2)" stroke="#76B900" strokeWidth="1.4" />
        <path d="M5.2 10.6V5.4L10.8 10.6V5.4" stroke="#76B900" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('groq')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="8" cy="8" r="5.4" stroke="#F55036" strokeWidth="1.5" />
        <path d="M8 5.2V8H10.8" stroke="#F55036" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('mistral')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <rect x="2.5" y="3" width="2.6" height="10" rx="0.6" fill="#FA520F" />
        <rect x="6.7" y="5.5" width="2.6" height="7.5" rx="0.6" fill="#FA520F" />
        <rect x="10.9" y="3" width="2.6" height="10" rx="0.6" fill="#FA520F" />
      </svg>
    );
  }

  if (key.includes('xai') || key.includes('grok')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M3.2 3.2L12.8 12.8M12.8 3.2L3.2 12.8" stroke="#E5E7EB" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('ollama')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="8" cy="8.5" r="4.8" stroke="#D4D4D8" strokeWidth="1.4" />
        <circle cx="6.2" cy="4.2" r="1.1" fill="#D4D4D8" />
        <circle cx="9.8" cy="4.2" r="1.1" fill="#D4D4D8" />
      </svg>
    );
  }

  if (key.includes('anthropic') || key.includes('claude')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M8 2.2L12.6 13.5M8 2.2L3.4 13.5M5.1 9.8H10.9" stroke="#D97757" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('openai') || key.includes('gpt')) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="8" cy="8" r="5.3" stroke="#10A37F" strokeWidth="1.4" />
        <path d="M8 4.4V11.6M4.9 6.2L11.1 9.8M11.1 6.2L4.9 9.8" stroke="#10A37F" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="8" cy="8" r="5" stroke={color} strokeWidth="1.5" fill="rgba(115, 205, 148, 0.16)" />
      <circle cx="8" cy="8" r="1.8" fill={color} />
    </svg>
  );
};
