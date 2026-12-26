import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import Button from '../Button';
import ButtonIcon from '../ButtonIcon';
import InputText from '../InputText';
import Textarea from '../Textarea';
import Select from '../Select';
import MCPServerManager from './MCPServerManager';
import ModalDialog from '../ModalDialog';
import { MODELS } from '../../hooks/useModel';
import { AgentConfiguration } from 'generative-ai-use-cases';
import { toAgentFormData } from '../../utils/agentFormData';
import usePromptGeneration from '../../hooks/usePromptGeneration';
import useMCPServers from '../../hooks/useMCPServers';
import { PiArrowsOut, PiSparkle, PiStop } from 'react-icons/pi';

export interface AgentFormData {
  name: string;
  description: string;
  systemPrompt: string;
  modelId: string;
  mcpServers: string[];
  codeExecutionEnabled: boolean;
  webSearchEnabled: boolean;
  documentSearchEnabled: boolean;
  browserEnabled: boolean;
  isPublic: boolean;
  tags: string[];
}

interface AgentFormProps {
  initialData?: Partial<AgentConfiguration>;
  onSave: (data: AgentFormData) => Promise<void>;
  onCancel: () => void;
  onFormDataChange?: (data: AgentFormData) => void;
  loading?: boolean;
  error?: string;
  isEditMode?: boolean;
}

// The system prompt is long text people write by hand: room around the text
// and between the lines (px and py come after the field's own p-1.5)
const PROMPT_FIELD_CLASS = 'px-3 py-2.5 text-base leading-relaxed';

// Lines and characters (code points, so an emoji counts once)
const countPrompt = (text: string) => ({
  lines: text ? text.split('\n').length : 0,
  chars: Array.from(text).length,
});

const AgentForm: React.FC<AgentFormProps> = ({
  initialData,
  onSave,
  onCancel,
  onFormDataChange,
  loading = false,
  error,
  isEditMode = false,
}) => {
  const { t } = useTranslation();
  const { modelIds: availableModels, modelDisplayName } = MODELS;

  // Web search is provisioned at deploy time, so hide the option when it is off
  const webSearchEnabledByDeployment =
    import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_WEB_SEARCH_ENABLED ===
    'true';

  // Document search needs the Knowledge Base of the RAG chat (#1870)
  const documentSearchEnabledByDeployment =
    import.meta.env.VITE_APP_RAG_KNOWLEDGE_BASE_ENABLED === 'true';

  // The browser is opted in at deploy time too, so hide the option when it is off
  const browserEnabledByDeployment =
    import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_BROWSER_ENABLED ===
    'true';

  // Built-in tools offered to the AI so that it can suggest them.
  // Add an entry here when a new built-in tool is introduced.
  const availableBuiltInTools = useMemo(
    () => [
      {
        id: 'codeExecution',
        name: t('agent_builder.code_execution'),
        description: t('agent_builder.code_execution_description'),
      },
      ...(webSearchEnabledByDeployment
        ? [
            {
              id: 'webSearch',
              name: t('agent_builder.web_search'),
              description: t('agent_builder.web_search_description'),
            },
          ]
        : []),
      ...(documentSearchEnabledByDeployment
        ? [
            {
              id: 'documentSearch',
              name: t('agent_builder.document_search'),
              description: t('agent_builder.document_search_description'),
            },
          ]
        : []),
      ...(browserEnabledByDeployment
        ? [
            {
              id: 'browser',
              name: t('agent_builder.browser'),
              description: t('agent_builder.browser_description'),
            },
          ]
        : []),
    ],
    [
      t,
      webSearchEnabledByDeployment,
      documentSearchEnabledByDeployment,
      browserEnabledByDeployment,
    ]
  );

  // Form state
  const [formData, setFormData] = useState<AgentFormData>(() =>
    toAgentFormData(
      {},
      availableModels[0] || 'us.anthropic.claude-3-5-sonnet-20241022-v2:0'
    )
  );

  const [tagsInput, setTagsInput] = useState('');
  const [showOverwriteDialog, setShowOverwriteDialog] = useState(false);
  // The system prompt in a dialog as wide as the screen, for writing a long one
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  // The line the cursor is on while the prompt field has focus
  const [cursorLine, setCursorLine] = useState<number | null>(null);
  const promptLength =
    cursorLine === null
      ? t('agent_builder.prompt_length', countPrompt(formData.systemPrompt))
      : t('agent_builder.prompt_position', {
          line: cursorLine,
          ...countPrompt(formData.systemPrompt),
        });
  // Read the cursor from the events of the textarea inside, which bubble up
  const trackCursor = (e: React.SyntheticEvent) => {
    const field = e.target;
    if (field instanceof HTMLTextAreaElement) {
      setCursorLine(
        field.value.slice(0, field.selectionStart).split('\n').length
      );
    }
  };
  const promptCursorEvents = {
    onSelect: trackCursor,
    onKeyUp: trackCursor,
    onClick: trackCursor,
    onBlur: () => setCursorLine(null),
  };
  // Escape closes the dialog without a blur on the textarea inside, so clear
  // the cursor line here for every way of closing it
  const closePromptEditor = () => {
    setShowPromptEditor(false);
    setCursorLine(null);
  };
  // The dialog's textarea keeps focus while the dialog fades out and gets the
  // keyup of the Escape that closed it, so track the cursor only while open
  const trackDialogCursor = (e: React.SyntheticEvent) => {
    if (showPromptEditor) {
      trackCursor(e);
    }
  };
  const dialogCursorEvents = {
    ...promptCursorEvents,
    onSelect: trackDialogCursor,
    onKeyUp: trackDialogCursor,
    onClick: trackDialogCursor,
  };

  // Load available MCP servers using the shared hook
  const availableMCPServers = useMCPServers();

  // Use the prompt generation hook
  const {
    generatedPrompt,
    suggestedMCPServers,
    suggestedBuiltInTools,
    isGenerating,
    generate: generatePrompt,
    cancel: cancelGeneration,
  } = usePromptGeneration({
    modelId: formData.modelId,
    agentName: formData.name,
    agentDescription: formData.description,
    availableMCPServers,
    availableBuiltInTools,
  });

  // Update systemPrompt when generation produces new content
  useEffect(() => {
    if (generatedPrompt) {
      setFormData((prev) => ({ ...prev, systemPrompt: generatedPrompt }));
    }
  }, [generatedPrompt]);

  // Update MCP servers when AI suggests them
  useEffect(() => {
    if (suggestedMCPServers.length > 0) {
      setFormData((prev) => ({ ...prev, mcpServers: suggestedMCPServers }));
    }
  }, [suggestedMCPServers]);

  // Update built-in tools when AI suggests them
  useEffect(() => {
    if (suggestedBuiltInTools.length > 0) {
      setFormData((prev) => ({
        ...prev,
        codeExecutionEnabled: suggestedBuiltInTools.includes('codeExecution'),
        webSearchEnabled:
          webSearchEnabledByDeployment &&
          suggestedBuiltInTools.includes('webSearch'),
        documentSearchEnabled:
          documentSearchEnabledByDeployment &&
          suggestedBuiltInTools.includes('documentSearch'),
        browserEnabled:
          browserEnabledByDeployment &&
          suggestedBuiltInTools.includes('browser'),
      }));
    }
  }, [
    suggestedBuiltInTools,
    webSearchEnabledByDeployment,
    documentSearchEnabledByDeployment,
    browserEnabledByDeployment,
  ]);

  // Update formData.modelId when availableModels becomes available
  useEffect(() => {
    if (availableModels.length > 0 && !formData.modelId) {
      setFormData((prev) => ({
        ...prev,
        modelId: availableModels[0],
      }));
    }
  }, [availableModels, formData.modelId]);

  // Load initial data when provided
  useEffect(() => {
    if (initialData) {
      setFormData(toAgentFormData(initialData, availableModels[0] || ''));
      setTagsInput((initialData.tags || []).join(', '));
    }
  }, [initialData, availableModels]);

  // Notify parent component when form data changes
  useEffect(() => {
    if (onFormDataChange) {
      const tags = tagsInput
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0);

      const currentFormData: AgentFormData = {
        ...formData,
        tags,
      };

      onFormDataChange(currentFormData);
    }
  }, [formData, tagsInput, onFormDataChange]);

  const handleSave = useCallback(async () => {
    try {
      const tags = tagsInput
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0);

      const agentData: AgentFormData = {
        ...formData,
        tags,
      };

      await onSave(agentData);
    } catch (err) {
      console.error('Error saving agent:', err);
    }
  }, [formData, tagsInput, onSave]);

  const handleGenerateClick = useCallback(() => {
    if (formData.systemPrompt.trim()) {
      setShowOverwriteDialog(true);
    } else {
      setFormData((prev) => ({ ...prev, systemPrompt: '' }));
      generatePrompt();
    }
  }, [formData.systemPrompt, generatePrompt]);

  const handleConfirmOverwrite = useCallback(() => {
    setShowOverwriteDialog(false);
    setFormData((prev) => ({ ...prev, systemPrompt: '' }));
    generatePrompt();
  }, [generatePrompt]);

  const handleCancelGeneration = useCallback(() => {
    cancelGeneration();
  }, [cancelGeneration]);

  // Check if generate button should be disabled
  const isGenerateDisabled =
    !formData.name.trim() || !formData.description.trim() || loading;

  const isFormValid =
    formData.name && formData.systemPrompt && formData.modelId;

  return (
    <div className="space-y-6">
      {/* Error Display */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-red-800">{error}</p>
        </div>
      )}

      {/* Basic Information */}
      <div className="rounded-lg border bg-white p-6">
        <h2 className="mb-4 text-lg font-semibold">
          {t('agent_builder.basic_information')}
        </h2>

        <div className="space-y-4">
          <div>
            {/* eslint-disable-next-line @shopify/jsx-no-hardcoded-content */}
            <label className="mb-2 block text-sm font-medium">
              {t('agent_builder.name')} {'*'}
            </label>
            <InputText
              value={formData.name}
              onChange={(value: string) =>
                setFormData({ ...formData, name: value })
              }
              placeholder={t('agent_builder.enter_agent_name')}
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium">
              {t('agent_builder.description')}
            </label>
            <Textarea
              value={formData.description}
              onChange={(value: string) =>
                setFormData({ ...formData, description: value })
              }
              placeholder={t('agent_builder.describe_agent')}
              rows={3}
            />
          </div>

          <div>
            {/* eslint-disable-next-line @shopify/jsx-no-hardcoded-content */}
            <label className="mb-2 block text-sm font-medium">
              {t('agent_builder.model')} {'*'}
            </label>
            <Select
              value={formData.modelId}
              onChange={(value: string) =>
                setFormData({ ...formData, modelId: value })
              }
              options={availableModels.map((m) => ({
                value: m,
                label: modelDisplayName(m),
              }))}
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium">
              {t('agent_builder.tags')}
            </label>
            <InputText
              value={tagsInput}
              onChange={setTagsInput}
              placeholder={t('agent_builder.enter_tags_comma_separated')}
            />
            <p className="mt-1 text-xs text-gray-500">
              {t('agent_builder.separate_tags_with_commas')}
            </p>
          </div>
        </div>
      </div>

      {/* System Prompt */}
      <div className="rounded-lg border bg-white p-6">
        <div className="mb-4 flex items-center justify-between">
          {/* eslint-disable-next-line @shopify/jsx-no-hardcoded-content */}
          <h2 className="text-lg font-semibold">
            {t('agent_builder.system_prompt')} {'*'}
          </h2>
          <div className="flex items-center gap-2">
            {/* An icon, so the heading keeps its room beside the chat */}
            <ButtonIcon
              onClick={() => setShowPromptEditor(true)}
              disabled={isGenerating}
              title={t('agent_builder.expand_prompt')}>
              <PiArrowsOut />
            </ButtonIcon>
            {isGenerating ? (
              <ButtonIcon onClick={handleCancelGeneration}>
                <PiStop className="text-red-500" />
              </ButtonIcon>
            ) : (
              <Button
                onClick={handleGenerateClick}
                outlined
                disabled={isGenerateDisabled || isGenerating}
                className="flex items-center gap-1 text-sm">
                <PiSparkle />
                <span className="hidden sm:inline">
                  {t('agent_builder.generate_with_ai')}
                </span>
                <span className="sm:hidden">
                  {t('agent_builder.generate_short')}
                </span>
              </Button>
            )}
          </div>
        </div>

        <div {...promptCursorEvents}>
          <Textarea
            value={formData.systemPrompt}
            onChange={(value: string) =>
              setFormData({ ...formData, systemPrompt: value })
            }
            placeholder={t('agent_builder.enter_system_prompt')}
            // While the prompt is empty, say where it can come from: the
            // generate button needs the name and the description, which are
            // further up the form
            hint={
              formData.systemPrompt.trim() || isGenerating
                ? undefined
                : formData.name.trim() && formData.description.trim()
                  ? t('agent_builder.generate_from_name_description')
                  : t('agent_builder.generate_needs_name_description')
            }
            rows={12}
            // Grow with the prompt instead of scrolling inside 300px, so a long
            // prompt can be read and edited as a whole
            maxHeight={-1}
            className={PROMPT_FIELD_CLASS}
            disabled={isGenerating || loading}
          />
        </div>
        <p className="mt-1 text-right text-xs text-gray-500">{promptLength}</p>
        {isGenerating && (
          <p className="mt-2 text-sm text-gray-500">
            {t('agent_builder.generating_prompt')}
          </p>
        )}
      </div>

      {/* The same system prompt with room to write */}
      <ModalDialog
        isOpen={showPromptEditor}
        title={t('agent_builder.system_prompt')}
        onClose={closePromptEditor}
        panelClassName="max-w-6xl">
        <div className="space-y-4">
          <div {...dialogCursorEvents}>
            <Textarea
              value={formData.systemPrompt}
              onChange={(value: string) =>
                setFormData({ ...formData, systemPrompt: value })
              }
              placeholder={t('agent_builder.enter_system_prompt')}
              rows={16}
              // Scroll inside past most of the window, so the close button
              // stays in view
              maxHeight={Math.round(window.innerHeight * 0.65)}
              className={`${PROMPT_FIELD_CLASS} text-gray-900`}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-500">{promptLength}</span>
            <Button onClick={closePromptEditor}>{t('common.close')}</Button>
          </div>
        </div>
      </ModalDialog>

      {/* Overwrite Confirmation Dialog */}
      <ModalDialog
        isOpen={showOverwriteDialog}
        title={t('agent_builder.overwrite_prompt_title')}
        onClose={() => setShowOverwriteDialog(false)}>
        <div className="space-y-4">
          <p className="text-gray-700">
            {t('agent_builder.overwrite_prompt_message')}
          </p>
          <div className="flex justify-end gap-3">
            <Button outlined onClick={() => setShowOverwriteDialog(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleConfirmOverwrite}>
              {t('agent_builder.overwrite_confirm')}
            </Button>
          </div>
        </div>
      </ModalDialog>

      {/* MCP Server Configuration */}
      <div className="rounded-lg border bg-white p-6">
        <MCPServerManager
          servers={formData.mcpServers}
          onChange={(servers) =>
            setFormData({ ...formData, mcpServers: servers })
          }
        />
      </div>

      {/* Tool Settings */}
      <div className="rounded-lg border bg-white p-6">
        <h2 className="mb-4 text-lg font-semibold">
          {t('agent_builder.tool_settings')}
        </h2>

        <div className="space-y-4">
          <div className="flex items-start space-x-3">
            <input
              type="checkbox"
              id="codeExecutionEnabled"
              checked={formData.codeExecutionEnabled}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  codeExecutionEnabled: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <div className="flex-1">
              <label
                htmlFor="codeExecutionEnabled"
                className="block cursor-pointer text-sm font-medium text-gray-700">
                {t('agent_builder.enable_code_execution')}
              </label>
              <p className="mt-1 text-xs text-gray-500">
                {t('agent_builder.code_execution_description')}
              </p>
            </div>
          </div>

          {webSearchEnabledByDeployment && (
            <div className="flex items-start space-x-3">
              <input
                type="checkbox"
                id="webSearchEnabled"
                checked={formData.webSearchEnabled}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    webSearchEnabled: e.target.checked,
                  })
                }
                className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <div className="flex-1">
                <label
                  htmlFor="webSearchEnabled"
                  className="block cursor-pointer text-sm font-medium text-gray-700">
                  {t('agent_builder.enable_web_search')}
                </label>
                <p className="mt-1 text-xs text-gray-500">
                  {t('agent_builder.web_search_description')}
                </p>
              </div>
            </div>
          )}

          {documentSearchEnabledByDeployment && (
            <div className="flex items-start space-x-3">
              <input
                type="checkbox"
                id="documentSearchEnabled"
                checked={formData.documentSearchEnabled}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    documentSearchEnabled: e.target.checked,
                  })
                }
                className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <div className="flex-1">
                <label
                  htmlFor="documentSearchEnabled"
                  className="block cursor-pointer text-sm font-medium text-gray-700">
                  {t('agent_builder.enable_document_search')}
                </label>
                <p className="mt-1 text-xs text-gray-500">
                  {t('agent_builder.document_search_description')}
                </p>
              </div>
            </div>
          )}

          {browserEnabledByDeployment && (
            <div className="flex items-start space-x-3">
              <input
                type="checkbox"
                id="browserEnabled"
                checked={formData.browserEnabled}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    browserEnabled: e.target.checked,
                  })
                }
                className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <div className="flex-1">
                <label
                  htmlFor="browserEnabled"
                  className="block cursor-pointer text-sm font-medium text-gray-700">
                  {t('agent_builder.enable_browser')}
                </label>
                <p className="mt-1 text-xs text-gray-500">
                  {t('agent_builder.browser_description')}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-start space-x-3">
            <input
              type="checkbox"
              id="isPublic"
              checked={formData.isPublic}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  isPublic: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <div className="flex-1">
              <label
                htmlFor="isPublic"
                className="block cursor-pointer text-sm font-medium text-gray-700">
                {t('agent_builder.share_publicly')}
              </label>
              <p className="mt-1 text-xs text-gray-500">
                {t('agent_builder.public_sharing_description')}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Form Actions */}
      <div className="flex justify-end gap-3">
        <Button outlined onClick={onCancel} disabled={isGenerating}>
          {t('common.cancel')}
        </Button>
        <Button
          onClick={handleSave}
          disabled={loading || !isFormValid || isGenerating}>
          {isEditMode ? t('common.update') : t('common.create')}
        </Button>
      </div>
    </div>
  );
};

export default AgentForm;
