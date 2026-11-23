import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import InputChatContent from '../InputChatContent';
import ChatMessage from '../ChatMessage';
import ScrollTopBottom from '../ScrollTopBottom';
import useFollow from '../../hooks/useFollow';
import useAgentInvocation from '../../hooks/agentBuilder/useAgentInvocation';
import { agentModelId, agentSystemPrompt } from '../../utils/agentInvocation';
import { MODELS } from '../../hooks/useModel';
import useFiles from '../../hooks/useFiles';
import { AgentConfiguration } from 'generative-ai-use-cases';
import BedrockIcon from '../../assets/bedrock.svg?react';
import {
  PiRobot as RobotIcon,
  PiPencil as EditIcon,
  PiArrowLeft as BackIcon,
  PiBrain as MemoryIcon,
} from 'react-icons/pi';
import AgentMemoryModal from './AgentMemoryModal';
import { agentMemoryAvailable } from '../../hooks/agentBuilder/useAgentMemory';
import ButtonIcon from '../ButtonIcon';
import Select from '../Select';
import useDropOverlay from '../../hooks/useDropOverlay';
import useAcceptedExtensions from '../../hooks/useAcceptedExtensions';
import { agentCoreFileLimit } from '../../utils/fileLimit';
import { fileLimitForModel } from '../../utils/MediaUtils';

interface AgentChatProps {
  agent: AgentConfiguration;
  sessionId?: string;
  className?: string;
  showHeader?: boolean;
  layout?: 'fullscreen' | 'card';
  hideScrollButtons?: boolean;
  showAgentInfo?: boolean;
  showEditButton?: boolean;
  onEdit?: () => void;
  onBack?: () => void;
  actions?: React.ReactNode;
}

// Web search is provisioned at deploy time. An agent saved with it on keeps
// the setting when the deployment turns it off, but the runtime then has no
// web search tool, so the badge must not claim it.
const webSearchEnabledByDeployment =
  import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_WEB_SEARCH_ENABLED ===
  'true';
// Document search needs the Knowledge Base of the RAG chat (#1870)
const documentSearchEnabledByDeployment =
  import.meta.env.VITE_APP_RAG_KNOWLEDGE_BASE_ENABLED === 'true';

const AgentChatUnified: React.FC<AgentChatProps> = ({
  agent,
  sessionId: providedSessionId,
  className = '',
  showHeader = true,
  layout = 'fullscreen',
  hideScrollButtons = false,
  showAgentInfo = true,
  showEditButton = false,
  onEdit,
  onBack,
  actions,
}) => {
  const { t } = useTranslation();

  // Generate session ID if not provided
  const { pathname } = useLocation();
  const [sessionId] = useState(() => providedSessionId || uuidv4());
  const { scrollableContainer, setFollowing } = useFollow();

  // AgentCore for chat functionality
  const {
    messages: chatMessages,
    isEmpty: chatIsEmpty,
    clear: clearChat,
    loading: chatLoading,
    writing: chatWriting,
    stop,
    invokeAgent,
    getAgentBuilderRuntime,
    updateSystemContext,
    getModelId,
    setModelId,
  } = useAgentInvocation(pathname);

  const [chatContent, setChatContent] = useState('');
  const [initialized, setInitialized] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  // Memory needs both the deployment and this agent to allow it
  const memoryOn = agentMemoryAvailable && !!agent?.memoryEnabled;

  // Get models from MODELS
  const { modelIds: availableModels, modelDisplayName } = MODELS;
  const modelId = getModelId();

  // File handling
  const { clear: clearFiles, uploadFiles, uploadedFiles } = useFiles(pathname);

  // Initialize model ID when agent is loaded
  useEffect(() => {
    if (agent && availableModels.length > 0) {
      setModelId(agentModelId(agent, availableModels));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.modelId, availableModels]);

  // Initialize system context when component mounts (only once per agent)
  useEffect(() => {
    if (!initialized && agent) {
      console.log('Initializing agent chat:', agent.name);

      updateSystemContext(agentSystemPrompt(agent));
      setInitialized(true);
      handleResetChat();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.agentId, initialized]);

  // Update system context when agent data changes (for real-time updates)
  useEffect(() => {
    if (initialized && agent) {
      console.log('Updating agent context:', agent.name);

      updateSystemContext(agentSystemPrompt(agent));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.name, agent?.description, agent?.systemPrompt, initialized]);

  const fileLimit = useMemo(
    () =>
      fileLimitForModel(
        agentCoreFileLimit,
        modelId,
        MODELS.getModelMetadata(modelId).flags.maxImageCount
      ),
    [modelId]
  );

  // Accept file types based on model
  const accept = useAcceptedExtensions(fileLimit, modelId);

  // File upload enabled
  const fileUpload = useMemo(() => {
    return accept.length > 0;
  }, [accept]);

  const handleSendMessage = useCallback(async () => {
    if (!chatContent.trim() || chatLoading) return;

    if (layout === 'fullscreen') {
      setFollowing(true);
    }

    try {
      console.log('Sending message with agent:', agent.name);
      console.log('Using sessionId:', sessionId);
      console.log('MCP servers count:', agent.mcpServers?.length || 0);
      console.log('Code execution enabled:', agent.codeExecutionEnabled);

      // Get uploaded files from the useFiles hook
      const uploadedFileObjects = uploadedFiles.filter(
        (file) => !file.errorMessages.length && !file.uploading
      );
      const filesToSend =
        uploadedFileObjects.length > 0
          ? uploadedFileObjects.map((uploadedFile) => uploadedFile.file)
          : undefined;

      invokeAgent({
        agent,
        sessionId,
        prompt: chatContent,
        files: filesToSend,
        modelId,
      });

      setChatContent('');
      clearFiles();
    } catch (error) {
      console.error('Error sending message:', error);
      alert(
        `Error: ${error instanceof Error ? error.message : 'Unknown error occurred'}`
      );
    }
  }, [
    chatContent,
    layout,
    agent,
    modelId,
    chatLoading,
    setFollowing,
    invokeAgent,
    sessionId,
    uploadedFiles,
    clearFiles,
  ]);

  const handleResetChat = useCallback(() => {
    clearChat();
    setChatContent('');
    clearFiles();
  }, [clearChat, clearFiles]);

  // Drop overlay; see useDropOverlay for why it closes on its own.
  const onDropFiles = useCallback(
    (files: File[]) => uploadFiles(files, fileLimit, accept),
    [uploadFiles, fileLimit, accept]
  );
  const { isOver, hideOverlay, handleDragOver, handleDragLeave, handleDrop } =
    useDropOverlay(onDropFiles);

  // Render unified header with all controls
  const renderUnifiedHeader = () => (
    <div className="flex flex-col items-center gap-3">
      {/* Header with title, description and actions */}
      <div className="flex items-start justify-center gap-3">
        {/* Back button positioned absolutely on the left */}
        {onBack && (
          <div className="absolute left-5">
            <ButtonIcon onClick={onBack} title={t('common.back')}>
              <BackIcon />
            </ButtonIcon>
          </div>
        )}

        <div className="min-w-0 flex-1 text-center">
          {/* Agent Title */}
          <div className="truncate text-xl font-semibold">
            {agent?.name || t('agent_builder.agent_chat')}
          </div>
          {/* Agent Description */}
          {agent?.description && (
            <div className="mt-1 break-words text-sm text-gray-600">
              {agent.description}
            </div>
          )}
        </div>

        <div className="right-0 top-0 flex shrink-0 items-center gap-2">
          {showEditButton && onEdit && (
            <ButtonIcon onClick={onEdit} title={t('common.edit')}>
              <EditIcon />
            </ButtonIcon>
          )}
          {memoryOn && (
            <button
              type="button"
              className="flex items-center gap-1 rounded border px-2 py-1 text-sm text-gray-700 hover:bg-gray-100"
              onClick={() => setMemoryOpen(true)}>
              <MemoryIcon />
              {t('agent_builder.memory_button')}
            </button>
          )}
          {actions}
        </div>
      </div>

      {memoryOn && (
        <AgentMemoryModal
          isOpen={memoryOpen}
          onClose={() => setMemoryOpen(false)}
          agentRuntimeArn={getAgentBuilderRuntime()?.arn}
          agentId={agent.agentId}
          agentName={agent.name}
        />
      )}

      {/* Controls - all stacked vertically for consistent layout */}
      {showAgentInfo && (
        <div className="flex w-full flex-col items-center gap-3 print:hidden">
          {/* Model Selection */}
          <div className="w-full max-w-md">
            <Select
              value={modelId}
              onChange={setModelId}
              options={availableModels.map((model) => ({
                value: model,
                label:
                  model === agent.modelId
                    ? `${modelDisplayName(model)} (${t('common.default')})`
                    : modelDisplayName(model),
              }))}
              fullWidth
              showTags
            />
          </div>

          {/* Agent Capabilities */}
          {(agent.codeExecutionEnabled ||
            (webSearchEnabledByDeployment && agent.webSearchEnabled) ||
            (documentSearchEnabledByDeployment &&
              agent.documentSearchEnabled) ||
            memoryOn ||
            (agent.mcpServers && agent.mcpServers.length > 0)) && (
            <div className="flex flex-wrap justify-center gap-2">
              {/* Code Execution - only show when enabled */}
              {agent.codeExecutionEnabled && (
                <span className="inline-block rounded bg-green-100 px-2 py-1 text-xs font-medium text-green-800">
                  {t('agent_builder.code_execution')}
                </span>
              )}

              {/* Web Search - only show when enabled for the agent and the deployment */}
              {webSearchEnabledByDeployment && agent.webSearchEnabled && (
                <span className="inline-block rounded bg-green-100 px-2 py-1 text-xs font-medium text-green-800">
                  {t('agent_builder.web_search')}
                </span>
              )}

              {/* Document Search - only show when enabled for the agent and the deployment */}
              {documentSearchEnabledByDeployment &&
                agent.documentSearchEnabled && (
                  <span className="inline-block rounded bg-green-100 px-2 py-1 text-xs font-medium text-green-800">
                    {t('agent_builder.document_search')}
                  </span>
                )}

              {memoryOn && (
                <span className="inline-block rounded bg-purple-100 px-2 py-1 text-xs font-medium text-purple-800">
                  {t('agent_builder.memory_badge')}
                </span>
              )}

              {/* MCP Server List */}
              {agent.mcpServers &&
                agent.mcpServers.map((serverName) => (
                  <span
                    key={serverName}
                    className="inline-block rounded bg-blue-100 px-2 py-1 text-xs font-medium text-blue-800">
                    {serverName}
                  </span>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // Render empty state
  const renderEmptyState = () => (
    <div
      className={`flex ${layout === 'card' ? 'h-full' : 'h-[calc(100vh-13rem)]'} flex-col items-center justify-center ${layout === 'card' ? 'p-8' : ''}`}>
      {agent ? (
        <>
          <RobotIcon className="h-16 w-16 fill-gray-400 text-gray-400" />
          <p className="mt-4 text-center text-gray-500">
            {t('agent_builder.start_chatting_with', { name: agent.name })}
          </p>
          {agent.description && (
            <p className="mt-2 text-center text-sm text-gray-400">
              {agent.description}
            </p>
          )}
        </>
      ) : (
        <>
          <BedrockIcon className="fill-gray-400" />
          <p className="mt-4 text-gray-500">
            {t('agent_builder.loading_agent')}
          </p>
        </>
      )}
    </div>
  );

  // Render file drop overlay
  const renderFileDropOverlay = () =>
    isOver &&
    fileUpload && (
      <div
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={hideOverlay}
        className={`${layout === 'card' ? 'absolute inset-0' : 'fixed bottom-0 left-0 right-0 top-0'} z-[999] bg-slate-300/75 p-10 text-center`}>
        <div className="flex h-full w-full items-center justify-center outline-dashed">
          <div className="font-bold">{t('chat.drop_files')}</div>
        </div>
      </div>
    );

  // Render chat messages
  const renderChatMessages = () =>
    !chatIsEmpty && (
      <div
        ref={scrollableContainer}
        className={layout === 'card' ? 'h-full overflow-auto p-4' : ''}>
        {chatMessages.map((message, idx) => (
          <div key={idx + 1}>
            {idx === 0 && (
              <div
                className={`w-full border-b border-gray-300 ${layout === 'card' ? 'mb-4' : ''}`}></div>
            )}
            <ChatMessage
              idx={idx}
              chatContent={message}
              loading={chatLoading && idx === chatMessages.length - 1}
            />
            <div
              className={`w-full border-b border-gray-300 ${layout === 'card' ? 'mt-4' : ''}`}></div>
          </div>
        ))}
      </div>
    );

  if (layout === 'card') {
    return (
      <div
        className={`rounded-lg border border-gray-200 bg-white shadow-sm ${className}`}>
        <div
          onDragOver={fileUpload ? handleDragOver : undefined}
          className="relative">
          {/* Agent Header */}
          {showHeader && (
            <div className="border-b border-gray-200 p-4">
              {renderUnifiedHeader()}
            </div>
          )}

          {renderFileDropOverlay()}

          {/* Chat Area */}
          <div className="relative h-[600px]">
            {chatIsEmpty ? renderEmptyState() : renderChatMessages()}

            {/* Scroll Controls */}
            {!hideScrollButtons && (
              <div className="absolute right-4 top-4 z-10">
                <ScrollTopBottom />
              </div>
            )}
          </div>

          {/* Input Area */}
          <div className="border-t border-gray-200 p-4">
            <InputChatContent
              voiceInput
              content={chatContent}
              disabled={chatLoading && !chatWriting}
              onChangeContent={setChatContent}
              resetDisabled={chatIsEmpty}
              isEmpty={chatIsEmpty}
              // Once the answer is being written, the button stops it
              onSend={chatLoading ? stop : handleSendMessage}
              canStop={chatWriting}
              onReset={handleResetChat}
              fileUpload={fileUpload}
              fileLimit={fileLimit}
              accept={accept}
              fullWidth={true}
            />
          </div>
        </div>
      </div>
    );
  }

  // Fullscreen layout - matches AgentCorePage layout
  return (
    <div
      onDragOver={fileUpload ? handleDragOver : undefined}
      className={`${!chatIsEmpty ? 'screen:pb-48' : ''} relative ${className}`}>
      {/* Unified Header */}
      {showHeader && (
        <div className="my-5 print:my-5">{renderUnifiedHeader()}</div>
      )}

      {renderFileDropOverlay()}

      {/* Empty State or Chat Messages */}
      {chatIsEmpty ? renderEmptyState() : renderChatMessages()}

      {/* Scroll Controls */}
      {!hideScrollButtons && (
        <div className="fixed right-4 top-[calc(50vh-2rem)] z-0 lg:right-8">
          <ScrollTopBottom />
        </div>
      )}

      {/* Input Area */}
      <div className="pointer-events-none fixed bottom-0 z-0 flex w-full flex-col items-center justify-center lg:pr-[var(--sidebar-w,16rem)] print:hidden [&>*]:pointer-events-auto">
        <InputChatContent
          voiceInput
          content={chatContent}
          disabled={chatLoading && !chatWriting}
          onChangeContent={setChatContent}
          resetDisabled={chatIsEmpty}
          isEmpty={chatIsEmpty}
          onSend={chatLoading ? stop : handleSendMessage}
          canStop={chatWriting}
          onReset={handleResetChat}
          fileUpload={fileUpload}
          fileLimit={fileLimit}
          accept={accept}
        />
      </div>
    </div>
  );
};

export default AgentChatUnified;
