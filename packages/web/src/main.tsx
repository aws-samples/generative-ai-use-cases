import './i18n/config';
import React from 'react';
import ReactDOM from 'react-dom/client';
import AuthWithUserpool from './components/AuthWithUserpool';
import AuthWithSAML from './components/AuthWithSAML';
import './index.css';
import {
  RouterProvider,
  createBrowserRouter,
  RouteObject,
} from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import Setting from './pages/Setting';
import StatPage from './pages/StatPage.tsx';
import AdminPage from './pages/AdminPage.tsx';
import ChatPage from './pages/ChatPage';
import SharedChatPage from './pages/SharedChatPage';
import SummarizePage from './pages/SummarizePage';
import GenerateTextPage from './pages/GenerateTextPage';
import TranslatePage from './pages/TranslatePage';
import VideoAnalyzerPage from './pages/VideoAnalyzerPage';
import NotFound from './pages/NotFound';
import RagPage from './pages/RagPage';
import RagKnowledgeBasePage from './pages/RagKnowledgeBasePage';
import WebContent from './pages/WebContent';
import GenerateImagePage from './pages/GenerateImagePage';
import GenerateVideoPage from './pages/GenerateVideoPage';
import OptimizePromptPage from './pages/OptimizePromptPage';
import TranscribePage from './pages/TranscribePage';
import MeetingMinutesPage from './pages/MeetingMinutesPage';
import AgentChatPage from './pages/AgentChatPage';
import FlowChatPage from './pages/FlowChatPage';
import VoiceChatPage from './pages/VoiceChatPage';
import McpChatPage from './pages/McpChatPage';
import AgentCorePage from './pages/AgentCorePage.tsx';
import AgentCoreListPage from './pages/AgentCoreListPage.tsx';
import ResearchAgentPage from './pages/ResearchAgentPage.tsx';
import AgentBuilderListPage from './pages/agentBuilder/AgentBuilderListPage.tsx';
import AgentBuilderEditPage from './pages/agentBuilder/AgentBuilderEditPage';
import AgentBuilderChatPage from './pages/agentBuilder/AgentBuilderChatPage';
import SkillListPage from './pages/agentBuilder/SkillListPage';
import SkillEditPage from './pages/agentBuilder/SkillEditPage';
import { MODELS } from './hooks/useModel';
import { Authenticator } from '@aws-amplify/ui-react';
import UseCaseBuilderEditPage from './pages/useCaseBuilder/UseCaseBuilderEditPage.tsx';
import App from './App.tsx';
import UseCaseBuilderRoot from './UseCaseBuilderRoot.tsx';
import UseCaseBuilderExecutePage from './pages/useCaseBuilder/UseCaseBuilderExecutePage.tsx';
import UseCaseBuilderSamplesPage from './pages/useCaseBuilder/UseCaseBuilderSamplesPage.tsx';
import UseCaseBuilderMyUseCasePage from './pages/useCaseBuilder/UseCaseBuilderMyUseCasePage.tsx';
import UseCaseBuilderPublicUseCasePage from './pages/useCaseBuilder/UseCaseBuilderPublicUseCasePage.tsx';
import { optimizePromptEnabled } from './hooks/useOptimizePrompt';
import GenerateDiagramPage from './pages/GenerateDiagramPage.tsx';
import WriterPage from './pages/WriterPage.tsx';
import useUseCases from './hooks/useUseCases';
import { Toaster } from 'sonner';
import MaintenanceGate from './components/MaintenanceGate';

const ragEnabled: boolean = import.meta.env.VITE_APP_RAG_ENABLED === 'true';
const ragKnowledgeBaseEnabled: boolean =
  import.meta.env.VITE_APP_RAG_KNOWLEDGE_BASE_ENABLED === 'true';
const samlAuthEnabled: boolean =
  import.meta.env.VITE_APP_SAMLAUTH_ENABLED === 'true';
const agentEnabled: boolean = import.meta.env.VITE_APP_AGENT_ENABLED === 'true';
const mcpEnabled: boolean = import.meta.env.VITE_APP_MCP_ENABLED === 'true';
const agentCoreEnabled: boolean =
  import.meta.env.VITE_APP_AGENT_CORE_ENABLED === 'true';
const agentBuilderEnabled: boolean =
  import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_ENABLED === 'true';
const researchAgentEnabled: boolean =
  import.meta.env.VITE_APP_RESEARCH_AGENT_ENABLED === 'true';

const {
  visionEnabled,
  imageGenModelIds,
  videoGenModelIds,
  speechToSpeechModelIds,
  flowChatEnabled,
} = MODELS;
const useCaseBuilderEnabled: boolean =
  import.meta.env.VITE_APP_USE_CASE_BUILDER_ENABLED === 'true';
// eslint-disable-next-line  react-hooks/rules-of-hooks
const { enabled } = useUseCases();

const routes: RouteObject[] = [
  {
    path: '/',
    element: <LandingPage />,
  },
  {
    path: '/setting',
    element: <Setting />,
  },
  {
    path: '/stats',
    element: <StatPage />,
  },
  {
    path: '/admin',
    element: <AdminPage />,
  },
  {
    path: '/chat',
    element: <ChatPage />,
  },
  {
    path: '/chat/:chatId',
    element: <ChatPage />,
  },
  {
    path: '/share/:shareId',
    element: <SharedChatPage />,
  },
  enabled('generate')
    ? {
        path: '/generate',
        element: <GenerateTextPage />,
      }
    : null,
  enabled('summarize')
    ? {
        path: '/summarize',
        element: <SummarizePage />,
      }
    : null,
  enabled('meetingMinutes')
    ? {
        path: '/meeting-minutes',
        element: <MeetingMinutesPage />,
      }
    : null,
  enabled('writer')
    ? {
        path: '/writer',
        element: <WriterPage />,
      }
    : null,
  enabled('translate')
    ? {
        path: '/translate',
        element: <TranslatePage />,
      }
    : null,
  enabled('webContent')
    ? {
        path: '/web-content',
        element: <WebContent />,
      }
    : null,
  imageGenModelIds.length > 0 && enabled('image')
    ? {
        path: '/image',
        element: <GenerateImagePage />,
      }
    : null,
  videoGenModelIds.length > 0 && enabled('video')
    ? {
        path: '/video',
        element: <GenerateVideoPage />,
      }
    : null,
  enabled('diagram')
    ? {
        path: '/diagram',
        element: <GenerateDiagramPage />,
      }
    : null,
  optimizePromptEnabled
    ? {
        path: '/optimize',
        element: <OptimizePromptPage />,
      }
    : null,
  enabled('transcribe')
    ? {
        path: '/transcribe',
        element: <TranscribePage />,
      }
    : null,
  flowChatEnabled
    ? {
        path: '/flow-chat',
        element: <FlowChatPage />,
      }
    : null,
  visionEnabled && enabled('videoAnalyzer')
    ? {
        path: '/video-analyzer',
        element: <VideoAnalyzerPage />,
      }
    : null,
  ragEnabled
    ? {
        path: '/rag',
        element: <RagPage />,
      }
    : null,
  ragKnowledgeBaseEnabled
    ? {
        path: '/rag-knowledge-base',
        element: <RagKnowledgeBasePage />,
      }
    : null,
  agentEnabled
    ? {
        path: '/agent',
        element: <AgentChatPage />,
      }
    : null,
  agentEnabled
    ? {
        path: '/agent/:agentName',
        element: <AgentChatPage />,
      }
    : null,
  speechToSpeechModelIds.length > 0 && enabled('voiceChat')
    ? {
        path: '/voice-chat',
        element: <VoiceChatPage />,
      }
    : null,
  mcpEnabled
    ? {
        path: '/mcp',
        element: <McpChatPage />,
      }
    : null,
  agentCoreEnabled
    ? {
        path: '/agent-core',
        element: <AgentCoreListPage />,
      }
    : null,
  agentCoreEnabled
    ? {
        path: '/agent-core/:agentArn',
        element: <AgentCorePage />,
      }
    : null,
  researchAgentEnabled
    ? {
        path: '/research',
        element: <ResearchAgentPage />,
      }
    : null,
  agentBuilderEnabled
    ? {
        path: '/agent-builder',
        element: <AgentBuilderListPage />,
      }
    : null,
  agentBuilderEnabled
    ? {
        path: '/agent-builder/create',
        element: <AgentBuilderEditPage />,
      }
    : null,
  agentBuilderEnabled
    ? {
        path: '/agent-builder/skills',
        element: <SkillListPage />,
      }
    : null,
  agentBuilderEnabled
    ? {
        path: '/agent-builder/skills/create',
        element: <SkillEditPage />,
      }
    : null,
  agentBuilderEnabled
    ? {
        path: '/agent-builder/skills/:skillId/edit',
        element: <SkillEditPage />,
      }
    : null,
  agentBuilderEnabled
    ? {
        path: '/agent-builder/:agentId/edit',
        element: <AgentBuilderEditPage />,
      }
    : null,
  agentBuilderEnabled
    ? {
        path: '/agent-builder/:agentId',
        element: <AgentBuilderChatPage />,
      }
    : null,
  {
    path: '*',
    element: <NotFound />,
  },
].flatMap((r) => (r !== null ? [r] : []));

const useCaseBuilderRoutes: RouteObject[] = [
  {
    path: '/use-case-builder',
    element: <UseCaseBuilderSamplesPage />,
  },
  {
    path: `/use-case-builder/my-use-case`,
    element: <UseCaseBuilderMyUseCasePage />,
  },
  {
    path: `/use-case-builder/public`,
    element: <UseCaseBuilderPublicUseCasePage />,
  },
  {
    path: `/use-case-builder/new`,
    element: <UseCaseBuilderEditPage />,
  },
  {
    path: `/use-case-builder/edit/:useCaseId`,
    element: <UseCaseBuilderEditPage />,
  },
  {
    path: `/use-case-builder/execute/:useCaseId`,
    element: <UseCaseBuilderExecutePage />,
  },
  {
    path: `/use-case-builder/setting`,
    element: <Setting />,
  },
  {
    path: '*',
    element: <NotFound />,
  },
].flatMap((r) => (r !== null ? [r] : []));

const router = createBrowserRouter([
  {
    path: '/',
    element: samlAuthEnabled ? (
      <AuthWithSAML>
        <App />
      </AuthWithSAML>
    ) : (
      <AuthWithUserpool>
        <App />
      </AuthWithUserpool>
    ),
    children: routes,
  },
  ...(useCaseBuilderEnabled
    ? [
        {
          path: '/use-case-builder',
          element: samlAuthEnabled ? (
            <AuthWithSAML>
              <UseCaseBuilderRoot />
            </AuthWithSAML>
          ) : (
            <AuthWithUserpool>
              <UseCaseBuilderRoot />
            </AuthWithUserpool>
          ),
          children: useCaseBuilderRoutes,
        },
      ]
    : []),
]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* eslint-disable-next-line @shopify/jsx-no-hardcoded-content */}
    <React.Suspense fallback={<div>Loading...</div>}>
      <MaintenanceGate>
        <Authenticator.Provider>
          <RouterProvider router={router} />
          <Toaster />
        </Authenticator.Provider>
      </MaintenanceGate>
    </React.Suspense>
  </React.StrictMode>
);
