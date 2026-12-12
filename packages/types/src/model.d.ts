import { ConverseInferenceParams } from './text';

// Define the type of Feature Flag
export type FeatureFlags = {
  // Model Feature Flags
  text?: boolean;
  doc?: boolean;
  image?: boolean;
  video?: boolean;
  reasoning?: boolean;
  adaptiveThinking?: boolean;
  // Adaptive thinking is always on and cannot be disabled (e.g. Claude Sonnet 5)
  adaptiveThinkingAlwaysOn?: boolean;
  // Supports the 'xhigh' effort level (e.g. Claude Opus 4.7+, Claude Sonnet 5)
  xhighEffort?: boolean;
  noSamplingParams?: boolean;
  // Rejects a system role, so the system prompt goes into the first user turn
  noSystemPrompt?: boolean;

  // Maximum number of images the model accepts in a single request.
  // Defaults to 20 (Converse API default) when not set.
  maxImageCount?: number;

  // Bedrock does not count PDFs toward the 5 documents in a request
  // (measured: Claude 4 and later, Amazon Nova). Other documents still count.
  pdfUncounted?: boolean;

  image_gen?: boolean;
  video_gen?: boolean;

  embedding?: boolean;
  reranking?: boolean;

  speechToSpeech?: boolean;

  // Additional Flags
  light?: boolean;
  legacy?: boolean;
};

export type ModelConfiguration = {
  modelId: string;
  region: string;
};

export type ModelMetadata = {
  flags: FeatureFlags;
  displayName: string;
  // Default Converse inference parameters (text models)
  defaultParams?: ConverseInferenceParams;
  // Input limit (context window) in tokens, from the model card on Amazon
  // Bedrock. Leave it out when unknown; the chat then shows no gauge.
  contextWindow?: number;
};
