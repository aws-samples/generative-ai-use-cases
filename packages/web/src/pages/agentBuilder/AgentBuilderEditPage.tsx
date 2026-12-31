import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import Button from '../../components/Button';
import AgentForm, {
  AgentFormData,
} from '../../components/agentBuilder/AgentForm';
import useLeaveGuard from '../../hooks/useLeaveGuard';
import AgentTester from '../../components/agentBuilder/AgentTester';
import { useAgentBuilder } from '../../hooks/agentBuilder/useAgentBuilder';
import useAgentBuilderList from '../../hooks/agentBuilder/useAgentBuilderList';
import {
  PiRobot as RobotIcon,
  PiArrowLeft as BackIcon,
  PiPencilSimple,
  PiColumnsBold,
  PiEye,
  PiUploadSimple as ImportIcon,
} from 'react-icons/pi';
import {
  applyImportedAgent,
  fromPortableAgent,
  ImportedAgentForm,
} from '../../utils/agentDefinitionFile';
import { MODELS } from '../../hooks/useModel';
import { toAgentFormData } from '../../utils/agentFormData';
import {
  agentDraftKey,
  saveAgentDraft,
  takeAgentDraft,
} from '../../utils/agentDraft';
import {
  useSkillApi,
  useSkillList,
} from '../../hooks/agentBuilder/useAgentSkills';

type ViewPanel = 'editor' | 'both' | 'preview';

// Tailwind's lg breakpoint, where both panels fit side by side
const LARGE_SCREEN = '(min-width: 1024px)';
const isLargeViewport = () =>
  window.matchMedia?.(LARGE_SCREEN).matches ?? false;

const AgentBuilderEditPage: React.FC = () => {
  const { t } = useTranslation();
  const { agentId } = useParams<{ agentId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  // Single agent state management (for loading existing agent)
  const { agent, loading, error } = useAgentBuilder(agentId);

  // List operations (for create/update with optimistic updates)
  const { createAgent, updateAgent } = useAgentBuilderList();
  const { mutate: mutateSkills } = useSkillList();
  const { importSkills } = useSkillApi();

  const isEditMode = Boolean(agentId);
  const [currentFormData, setCurrentFormData] = useState<AgentFormData | null>(
    null
  );

  // Which panels show, as on the meeting minutes page: the form, the test
  // chat, or both side by side (large screens only). A new agent has nothing
  // to try yet, so it starts with the form alone at a comfortable width; an
  // agent being edited starts with both, as before.
  const [isLargeScreen, setIsLargeScreen] = useState(isLargeViewport);
  const [activeView, setActiveView] = useState<ViewPanel>(() =>
    isEditMode && isLargeViewport() ? 'both' : 'editor'
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia?.(LARGE_SCREEN);
    if (!mediaQuery) return;
    const handleChange = (e: MediaQueryListEvent | MediaQueryList) => {
      setIsLargeScreen(e.matches);
      // Both panels do not fit side by side on a small screen
      if (!e.matches) {
        setActiveView((view) => (view === 'both' ? 'editor' : view));
      }
    };
    handleChange(mediaQuery);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  // An imported definition stands in for the loaded one, so the form fills
  // itself from the file rather than the user retyping it. Kept in state so
  // it survives until they save or leave.
  //
  // Coming back from a skill page, the form starts from the draft kept when
  // the user left (with a skill they just created added), not the saved agent.
  const [imported, setImported] = useState<ImportedAgentForm | null>(() => {
    const draft = takeAgentDraft<ImportedAgentForm>(agentDraftKey(agentId));
    if (!draft) return null;
    const added = (location.state as { addedSkillId?: string } | null)
      ?.addedSkillId;
    return added && !draft.skillIds.includes(added)
      ? { ...draft, skillIds: [...draft.skillIds, added] }
      : draft;
  });
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const handleImportFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // Cleared straight away, or choosing the same file twice would not fire
      // a change and the second import would go unnoticed.
      event.target.value = '';
      if (!file) return;
      let portable;
      try {
        portable = fromPortableAgent(JSON.parse(await file.text()));
      } catch {
        setImportError(t('agent_builder.import_failed'));
        setImportNotice(null);
        return;
      }
      const { form, unavailableModelId } = applyImportedAgent({
        portable,
        // Sharing settings stay with the agent being edited, not the file.
        current: currentFormData ?? agent,
        availableModels: MODELS.modelIds,
      });
      const notices = unavailableModelId
        ? [
            t('agent_builder.import_model_unavailable', {
              modelId: unavailableModelId,
            }),
          ]
        : [];
      setImportError(null);

      // The skills in the file become the user's own skills, then the agent's
      if (portable.skills) {
        const { skillIds, created, failed } = await importSkills(
          portable.skills
        );
        form.skillIds = skillIds;
        if (failed) setImportError(t('agent_builder.import_skills_failed'));
        if (created.length > 0) {
          notices.push(
            t('agent_builder.import_skills_added', {
              count: created.length,
              names: created.join(', '),
            })
          );
          await mutateSkills();
        }
      }

      setImported(form);
      setImportNotice(notices.length > 0 ? notices.join(' ') : null);
    },
    [t, currentFormData, agent, importSkills, mutateSkills]
  );

  // Unsaved: the form differs from the saved agent (an import or a draft
  // brought back from a skill page counts). Opening a skill keeps the draft,
  // so skill pages are let through.
  const unsaved =
    !!currentFormData &&
    JSON.stringify(currentFormData) !==
      JSON.stringify(toAgentFormData(agent ?? {}, MODELS.modelIds[0] || ''));
  const guard = useLeaveGuard(unsaved, (path) =>
    path.startsWith('/agent-builder/skills')
  );

  const handleSave = useCallback(
    async (formData: AgentFormData) => {
      if (agentId && isEditMode) {
        await updateAgent(agentId, {
          name: formData.name,
          description: formData.description,
          systemPrompt: formData.systemPrompt,
          modelId: formData.modelId,
          mcpServers: formData.mcpServers as string[], // Explicit type assertion
          codeExecutionEnabled: formData.codeExecutionEnabled,
          webSearchEnabled: formData.webSearchEnabled,
          documentSearchEnabled: formData.documentSearchEnabled,
          skillIds: formData.skillIds,
          isPublic: formData.isPublic,
          tags: formData.tags,
          agentId,
        });
        // Navigate back to agent chat page after editing
        guard.leave();
        navigate(`/agent-builder/${agentId}`);
      } else {
        console.log(
          'Creating agent with data:',
          JSON.stringify(formData, null, 2)
        );
        const newAgent = await createAgent({
          name: formData.name,
          description: formData.description,
          systemPrompt: formData.systemPrompt,
          modelId: formData.modelId,
          mcpServers: formData.mcpServers as string[], // Explicit type assertion
          codeExecutionEnabled: formData.codeExecutionEnabled,
          webSearchEnabled: formData.webSearchEnabled,
          documentSearchEnabled: formData.documentSearchEnabled,
          skillIds: formData.skillIds,
          isPublic: formData.isPublic,
          tags: formData.tags,
        });
        if (newAgent) {
          console.log('Created agent:', JSON.stringify(newAgent, null, 2));
          // Navigate to agent list after creating new agent
          guard.leave();
          navigate(`/agent-builder/${newAgent.agentId}`);
        }
      }
    },
    [agentId, isEditMode, updateAgent, navigate, createAgent, guard]
  ); // Remove function dependencies

  const handleCancel = useCallback(() => {
    if (agentId && isEditMode) {
      // Navigate back to agent chat page when canceling edit
      navigate(`/agent-builder/${agentId}`);
    } else {
      // Navigate to agent list when canceling create
      navigate('/agent-builder');
    }
  }, [navigate, agentId, isEditMode]);

  const handleFormDataChange = useCallback((formData: AgentFormData) => {
    setCurrentFormData(formData);
  }, []);

  // Keep what the user typed before a skill page replaces this one
  const handleOpenSkill = useCallback(() => {
    if (currentFormData) {
      saveAgentDraft(agentDraftKey(agentId), currentFormData);
    }
  }, [currentFormData, agentId]);

  const title = isEditMode
    ? t('agent_builder.edit_agent')
    : t('agent_builder.create_agent');

  // Loading state
  if (loading && isEditMode) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="border-aws-sky h-8 w-8 animate-spin rounded-full border-2 border-t-transparent"></div>
          <p className="text-sm font-medium text-gray-600">
            {t('common.loading')}
          </p>
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-100">
            <RobotIcon className="h-8 w-8 text-red-600" />
          </div>
          <h1 className="mb-4 text-xl font-semibold text-gray-900">{error}</h1>
          <Button onClick={handleCancel} outlined>
            <BackIcon className="mr-2 h-4 w-4" />
            {t('common.back')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-8 py-8">
      {guard.dialog}
      {/* Header: actions, the title in the middle and the panel toggle, laid
          out as on the meeting minutes page */}
      <div className="mb-6 flex items-center justify-between gap-4">
        <div className="flex flex-1 items-center gap-4">
          <Button outlined onClick={handleCancel}>
            <BackIcon className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">{t('common.back')}</span>
          </Button>
          <Button outlined onClick={() => fileInput.current?.click()}>
            <ImportIcon className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">
              {t('agent_builder.import')}
            </span>
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>

        <h1 className="text-xl font-semibold">{title}</h1>

        {/* Panel toggle, as on the meeting minutes page */}
        <div className="flex flex-1 justify-end">
          <div className="flex rounded border text-xs font-bold">
            <div
              className={`my-1 ml-1 flex cursor-pointer items-center rounded px-2 py-1 ${
                activeView === 'editor'
                  ? 'bg-gray-600 text-white'
                  : 'text-gray-600'
              }`}
              onClick={() => setActiveView('editor')}>
              <PiPencilSimple className="text-base sm:mr-1" />
              <span className="hidden sm:inline">
                {t('agent_builder.editor')}
              </span>
            </div>
            {isLargeScreen && (
              <div
                className={`my-1 flex cursor-pointer items-center rounded px-2 py-1 ${
                  activeView === 'both'
                    ? 'bg-gray-600 text-white'
                    : 'text-gray-600'
                }`}
                onClick={() => setActiveView('both')}>
                <PiColumnsBold className="text-base sm:mr-1" />
                <span className="hidden sm:inline">
                  {t('agent_builder.both_panel')}
                </span>
              </div>
            )}
            <div
              className={`my-1 mr-1 flex cursor-pointer items-center rounded px-2 py-1 ${
                activeView === 'preview'
                  ? 'bg-gray-600 text-white'
                  : 'text-gray-600'
              }`}
              onClick={() => setActiveView('preview')}>
              <PiEye className="text-base sm:mr-1" />
              <span className="hidden sm:inline">
                {t('agent_builder.preview')}
              </span>
            </div>
          </div>
        </div>
      </div>

      {importError && (
        <div className="mb-4 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {importError}
        </div>
      )}
      {importNotice && (
        <div className="mb-4 rounded border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
          {importNotice}
        </div>
      )}

      {/* Content: the form, the test chat, or both side by side */}
      <div
        className={`grid gap-8 ${activeView === 'both' ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {/* Agent Configuration; alone, it keeps a width that is easy to read */}
        <div
          className={`space-y-6 ${
            activeView === 'preview'
              ? 'hidden'
              : activeView === 'editor'
                ? 'mx-auto w-full max-w-4xl'
                : ''
          }`}>
          <AgentForm
            initialData={imported || agent || undefined}
            onSave={handleSave}
            onCancel={handleCancel}
            onFormDataChange={handleFormDataChange}
            loading={loading}
            error={error || undefined}
            isEditMode={isEditMode}
            skillReturnTo={location.pathname}
            onOpenSkill={handleOpenSkill}
          />
        </div>

        {/* Agent Testing - Always visible on large screens, toggle on small */}
        {(currentFormData || agent) && (
          <div
            className={`space-y-6 ${activeView === 'editor' ? 'hidden' : ''}`}>
            <AgentTester
              agent={{
                // Use current form data if available, otherwise use existing agent data
                ...(currentFormData
                  ? {
                      agentId: agentId || 'temp-id',
                      name: currentFormData.name,
                      description: currentFormData.description,
                      systemPrompt: currentFormData.systemPrompt,
                      modelId: currentFormData.modelId,
                      mcpServers: currentFormData.mcpServers as string[],
                      codeExecutionEnabled:
                        currentFormData.codeExecutionEnabled,
                      webSearchEnabled: currentFormData.webSearchEnabled,
                      documentSearchEnabled:
                        currentFormData.documentSearchEnabled,
                      skillIds: currentFormData.skillIds,
                      isPublic: currentFormData.isPublic,
                      tags: currentFormData.tags,
                      isMyAgent: true,
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                      createdBy: 'current-user',
                      starCount: 0,
                    }
                  : {
                      ...agent!,
                      agentId: agentId || 'temp-id',
                      isPublic: false,
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                      createdBy: 'current-user',
                    }),
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default AgentBuilderEditPage;
