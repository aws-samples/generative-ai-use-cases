import React, { useMemo, useRef, useState } from 'react';
import { BaseProps } from '../@types/common';
import { PiMagnifyingGlass, PiStar } from 'react-icons/pi';
import ExpandableMenu from './ExpandableMenu';
import ChatList from './ChatList';
import MyFileTree from './MyFileTree';
import { myFilesEnabled } from '../utils/myFilesEnabled';
import DrawerItem, { DrawerItemProps } from './DrawerItem';
import DrawerBase from './DrawerBase';
import Button from './Button';
import { useTranslation } from 'react-i18next';
import useUserSetting from '../hooks/useUserSetting';
import useSidebar from '../hooks/useSidebar';
import useStoredHeight from '../hooks/useStoredHeight';
import SectionDivider from './SectionDivider';

export type ItemProps = DrawerItemProps & {
  display: 'usecase' | 'tool' | 'none';
};

type Props = BaseProps & {
  items: ItemProps[];
};

// Limits of the dividers above the history or files
const MIN_SECTION_HEIGHT = 48;
const MIN_TOOLS_HEIGHT = 24;
const MIN_BOTTOM_HEIGHT = 240;

const Drawer: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const { settingShowTools } = useUserSetting();
  const { collapsed } = useSidebar();

  const usecases = useMemo(() => {
    return props.items.filter((i) => i.display === 'usecase');
  }, [props.items]);

  const tools = useMemo(() => {
    return props.items.filter((i) => i.display === 'tool');
  }, [props.items]);

  // The bottom of the menu shows the chat history or the user's files
  const [bottomViewState, setBottomView] = useState<'history' | 'files'>(() => {
    try {
      return localStorage.getItem('drawerBottomView') === 'files'
        ? 'files'
        : 'history';
    } catch {
      return 'history';
    }
  });
  const bottomView = myFilesEnabled ? bottomViewState : 'history';
  const switchBottomView = (view: 'history' | 'files') => {
    setBottomView(view);
    try {
      localStorage.setItem('drawerBottomView', view);
    } catch {
      // The choice is only a convenience
    }
  };

  // Height of the use case list, set by dragging the divider under it. Null
  // shares the height with the history and files as before.
  const usecaseListRef = useRef<HTMLDivElement>(null);
  const [usecaseHeight, setUsecaseHeight] = useStoredHeight(
    'drawerUsecaseHeight',
    MIN_SECTION_HEIGHT,
    MIN_BOTTOM_HEIGHT
  );

  // Height of the tool list, set by dragging the divider between the tools
  // and the history or files. Null fits the list to its tools.
  const toolListRef = useRef<HTMLDivElement>(null);
  const [toolsHeight, setToolsHeight] = useStoredHeight(
    'drawerToolsHeight',
    MIN_TOOLS_HEIGHT,
    MIN_BOTTOM_HEIGHT
  );

  const [searchQuery, setSearchQuery] = useState('');
  const searchWords = useMemo(() => {
    return searchQuery
      .split(' ')
      .flatMap((q) => q.split('　'))
      .filter((q) => q !== '');
  }, [searchQuery]);

  // While editing, every use case is listed with a star to keep it in the
  // sidebar or drop it. The icon-only rail has no room for the stars.
  const [editingFavoritesState, setEditingFavorites] = useState(false);
  const editingFavorites = editingFavoritesState && !collapsed;

  return (
    <>
      <DrawerBase>
        {!collapsed && (
          <div className="text-aws-smile mx-3 my-1 flex items-center justify-between text-xs">
            <div>
              {t('drawer.use_cases')}{' '}
              <span className="text-gray-400">{t('drawer.generative_ai')}</span>
            </div>
            <button
              type="button"
              className="focus:ring-aws-sky rounded text-base text-white hover:opacity-50 focus:outline-none focus:ring-1"
              title={t('drawer.edit_favorites')}
              aria-label={t('drawer.edit_favorites')}
              aria-pressed={editingFavorites}
              onClick={() => {
                setEditingFavorites(!editingFavorites);
              }}>
              <PiStar />
            </button>
          </div>
        )}
        <div
          ref={usecaseListRef}
          className={`scrollbar-thin scrollbar-thumb-white ml-2 mr-1 overflow-y-auto ${
            usecaseHeight !== null && !collapsed ? 'flex-none' : 'h-full'
          }`}
          style={
            usecaseHeight !== null && !collapsed
              ? { height: `${usecaseHeight}px` }
              : undefined
          }>
          {usecases.map((item, idx) => (
            <DrawerItem
              key={idx}
              label={item.label}
              icon={item.icon}
              to={item.to}
              sub={item.sub}
              editingFavorite={editingFavorites}
            />
          ))}

          {editingFavorites && (
            <div className="my-2 flex w-full justify-center">
              <Button
                className="w-full"
                onClick={() => {
                  setEditingFavorites(false);
                }}
                outlined>
                {t('drawer.done')}
              </Button>
            </div>
          )}
        </div>
        {collapsed ? (
          <div className="border-b" />
        ) : (
          <SectionDivider
            sectionRef={usecaseListRef}
            height={usecaseHeight}
            onResize={setUsecaseHeight}
            label={t('drawer.resize_sections')}
          />
        )}
        {tools.length > 0 && settingShowTools && collapsed && (
          <>
            <div className="mx-2 my-1 flex-none">
              {tools.map((item, idx) => (
                <DrawerItem
                  key={idx}
                  label={item.label}
                  icon={item.icon}
                  to={item.to}
                  sub={item.sub}
                />
              ))}
            </div>
            <div className="border-b" />
          </>
        )}
        {tools.length > 0 && settingShowTools && !collapsed && (
          <>
            <ExpandableMenu
              title={t('drawer.tools')}
              subTitle={`(${t('drawer.ai_services')})`}
              className="mx-3 my-2 text-xs">
              <div
                ref={toolListRef}
                className={`scrollbar-thin scrollbar-thumb-white mb-2 ml-2 mr-1 ${
                  toolsHeight !== null ? 'flex-none overflow-y-auto' : ''
                }`}
                style={
                  toolsHeight !== null
                    ? { height: `${toolsHeight}px` }
                    : undefined
                }>
                {tools.map((item, idx) => (
                  <DrawerItem
                    key={idx}
                    label={item.label}
                    icon={item.icon}
                    to={item.to}
                    sub={item.sub}
                  />
                ))}
              </div>
            </ExpandableMenu>
            <SectionDivider
              sectionRef={toolListRef}
              height={toolsHeight}
              onResize={setToolsHeight}
              label={t('drawer.resize_sections')}
            />
          </>
        )}
        {!collapsed && (
          <ExpandableMenu
            title={
              bottomView === 'files' ? t('myFiles.title') : t('chat.history')
            }
            className="mx-3 my-2 text-xs">
            {myFilesEnabled && (
              <div
                role="tablist"
                className="mb-2 ml-2 mr-1 flex gap-1 rounded-full border border-white/40 p-0.5">
                {(['history', 'files'] as const).map((view) => (
                  <button
                    key={view}
                    role="tab"
                    aria-selected={bottomView === view}
                    className={`flex-1 rounded-full py-0.5 ${
                      bottomView === view
                        ? 'text-aws-squid-ink bg-white'
                        : 'text-white hover:bg-white/10'
                    }`}
                    onClick={() => switchBottomView(view)}>
                    {view === 'files' ? t('myFiles.title') : t('chat.history')}
                  </button>
                ))}
              </div>
            )}
            {bottomView === 'files' ? (
              <div className="scrollbar-thin scrollbar-thumb-white ml-2 mr-1 h-full overflow-y-auto">
                <MyFileTree />
              </div>
            ) : (
              <>
                <div className="relative mb-2 ml-2 mr-1 w-full pl-1.5 pr-7 pt-1">
                  <input
                    className="bg-aws-squid-ink h-7 w-full rounded-full border border-white pl-8 text-sm text-white focus:border-white focus:ring-0"
                    type="text"
                    value={searchQuery}
                    placeholder={t('chat.search_by_title')}
                    onChange={(event) => {
                      setSearchQuery(event.target.value ?? '');
                    }}
                  />
                  <PiMagnifyingGlass className="bg-aws-squid-ink absolute left-1.5 top-1 size-7 rounded-l-full border border-white p-1.5" />
                </div>
                <div className="scrollbar-thin scrollbar-thumb-white ml-2 mr-1 h-full overflow-y-auto">
                  <ChatList className="mr-1" searchWords={searchWords} />
                </div>
              </>
            )}
          </ExpandableMenu>
        )}
      </DrawerBase>
    </>
  );
};

export default Drawer;
