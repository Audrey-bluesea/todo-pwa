import { useEffect, useRef, useState } from 'react';
import type { Category, Todo } from '../types';
import { useDataStore } from '../store/dataStore';
import { useUIStore } from '../store/uiStore';
import { useTimerStore } from '../store/timerStore';
import { completedStamp, fmtTime, formatTaskTime, humanDate, isAllDay, isSameDay } from '../lib/date';
import { useAxisLock } from '../lib/useAxisLock';
import { IconChevronDown, IconTimer, IconTrash } from './Icons';
import Highlight from './Highlight';

interface Props {
  todo: Todo;
  category?: Category;
  showDate?: boolean;
  /** 自定义清单内已由页面标题表明分类，卡片不再重复显示 */
  hideCategory?: boolean;
  /** 全局搜索查询词，非空时高亮命中片段 */
  query?: string;
  /** 打卡瞬间回调（父视图用于触发退场动画 / 撤销 toast） */
  onCheck?: (id: string) => void;
  /** 长按卡片：进入「拖动排序」模式（仅列表-按分组模式对无日期任务传入） */
  onLongPress?: (todo: Todo, clientX: number, clientY: number) => void;
}

export default function TodoCard({ todo, category, showDate, hideCategory, query = '', onCheck, onLongPress }: Props) {
  const toggleTodo = useDataStore((s) => s.toggleTodo);
  const toggleSubTask = useDataStore((s) => s.toggleSubTask);
  const updateSubTaskContent = useDataStore((s) => s.updateSubTaskContent);
  const removeTodo = useDataStore((s) => s.removeTodo);
  const openEditor = useUIStore((s) => s.openEditor);
  const showToast = useUIStore((s) => s.showToast);
  const startTimer = useTimerStore((s) => s.startTimer);

  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState(0);
  const moved = useRef(false);
  /** 正在就地编辑的子任务 id + 草稿文字 */
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editingSubText, setEditingSubText] = useState('');

  const commitSubEdit = () => {
    const id = editingSubId;
    setEditingSubId(null);
    if (id) void updateSubTaskContent(todo.id, id, editingSubText);
  };

  // 编辑框内长按拖光标时不能被外层横滑抢走（列表卡片的滑动删除 / 看板 SwipePager）。
  // 原生监听 + stopPropagation：在 input 这层就掐断冒泡，与 React 合成事件顺序无关。
  const subInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = subInputRef.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    const types = ['touchstart', 'touchmove', 'touchend'] as const;
    types.forEach((ty) => el.addEventListener(ty, stop));
    return () => types.forEach((ty) => el.removeEventListener(ty, stop));
  }, [editingSubId]);
  // 横滑锁：判定为横向手势时掐断纵向滚动（原生 passive:false 监听）
  const { ref: swipeRef, axis, startX } = useAxisLock<HTMLDivElement>();

  // 长按 → 拖拽排序：检测长按（移动/滚动则取消），松手若曾长按则吞掉随后的 click
  const cardRef = useRef<HTMLDivElement | null>(null);
  const lp = useRef<{ timer: number | null; startX: number; startY: number; moved: boolean; fired: boolean } | null>(null);
  const suppressClick = useRef(false);
  const setSelectLock = (lock: boolean) => {
    const el = cardRef.current;
    if (!el) return;
    const s = el.style as CSSStyleDeclaration & { webkitUserSelect?: string; WebkitUserSelect?: string; webkitTouchCallout?: string; WebkitTouchCallout?: string };
    if (lock) {
      s.userSelect = 'none';
      s.webkitUserSelect = 'none';
      s.webkitTouchCallout = 'none';
    } else {
      s.userSelect = '';
      s.webkitUserSelect = '';
      s.webkitTouchCallout = '';
    }
  };
  const clearLp = () => {
    if (lp.current?.timer) {
      window.clearTimeout(lp.current.timer);
      lp.current = null;
    }
    setSelectLock(false);
  };
  const onCardPointerDown = (e: React.PointerEvent) => {
    if (!onLongPress) return;
    setSelectLock(true);
    lp.current = { timer: null, startX: e.clientX, startY: e.clientY, moved: false, fired: false };
    const timer = window.setTimeout(() => {
      if (lp.current && !lp.current.moved && !lp.current.fired) {
        lp.current.fired = true;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(15);
        onLongPress(todo, e.clientX, e.clientY);
      }
    }, 380);
    lp.current.timer = timer;
  };
  const onCardPointerMove = (e: React.PointerEvent) => {
    if (!lp.current) return;
    const dx = e.clientX - lp.current.startX;
    const dy = e.clientY - lp.current.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      lp.current.moved = true;
      if (!lp.current.fired) clearLp();
    }
  };
  const onCardPointerUp = () => {
    if (lp.current?.fired) suppressClick.current = true;
    clearLp();
  };

  const barColor = category?.color ?? '#A8D5BA'; // 默认主色-300
  const subDone = (todo.subTasks ?? []).filter((s) => s.isCompleted).length;
  const hasTime = todo.dueDate && !isAllDay(todo.dueDate);

  // 跨天任务标识
  const isCrossDay = !!(todo.dueDate && todo.endDate && !isSameDay(todo.dueDate, todo.endDate));

  // 已完成任务的打卡时间戳（浅淡显示在标题行右上角）；未完成任务不显示
  const completedAtLabel =
    todo.isCompleted && todo.completedAt ? completedStamp(new Date(todo.completedAt)) : '';

  // 时间标签统一底色：非完成用主色浅底，已完成用中性浅灰底；消除 primary-50/100/200 混用导致的“时有时无”观感
  const timeChipCls = todo.isCompleted
    ? 'bg-neutral-100 text-neutral-400'
    : 'bg-primary-100 text-primary-700';

  // 清单名并入「卡片最后一行信息」的右端，不另起一行；
  // 只有任务名时（标题行右上角被计时按钮占着）才允许单独占第二行右下角。
  const hasMeta = !!todo.dueDate || (todo.subTasks ?? []).length > 0;
  const hasTags = !!(todo.tags && todo.tags.length > 0);
  const hasDesc = !!todo.description;
  const catBadge = !hideCategory && category ? (
    <span className="ml-auto flex shrink-0 items-center gap-1 text-[11.5px] text-neutral-400">
      <span className="text-[12px] leading-none">{category.icon}</span>
      {category.name}
    </span>
  ) : null;
  const catInMeta = hasMeta;
  const catInTags = !hasMeta && hasTags;
  const catInDesc = !hasMeta && !hasTags && hasDesc;
  const catAlone = !hasMeta && !hasTags && !hasDesc;

  const onTouchMove = (e: React.TouchEvent) => {
    // 主轴判定与「掐断纵向滚动」由 useAxisLock 的原生监听完成，这里只负责跟手位移
    if (axis.current !== 'x') return;
    const dx = e.touches[0].clientX - startX.current;
    moved.current = true;
    const next = Math.max(-88, Math.min(0, (offset < 0 ? -88 : 0) + dx));
    setOffset(next);
  };

  const onTouchEnd = () => {
    if (axis.current === 'x') setOffset(offset < -44 ? -88 : 0);
  };

  return (
    <div className="todo-card relative overflow-hidden rounded-card">
      {/* 滑动露出的删除区 */}
      <button
        onClick={async () => {
          await removeTodo(todo.id);
          showToast('已删除');
        }}
        className="absolute inset-y-0 right-0 flex w-[88px] items-center justify-center bg-primary-600 text-white"
        aria-label="删除待办"
      >
        <IconTrash size={19} />
      </button>

      <div
        ref={(el) => {
          swipeRef.current = el;
          cardRef.current = el;
        }}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onPointerDown={onCardPointerDown}
        onPointerMove={onCardPointerMove}
        onPointerUp={onCardPointerUp}
        onPointerCancel={onCardPointerUp}
        className="relative rounded-card bg-white shadow-card-soft"
        style={{
          transform: `translate3d(${offset}px,0,0)`,
          transition: axis.current === null ? 'transform 220ms cubic-bezier(0.32,0.72,0,1)' : 'none',
        }}
      >
        <div className="flex items-stretch">
          {/* 左侧分类色条（跨天任务加宽强调） */}
          <span
            className="todo-bar shrink-0 rounded-l-card"
            style={{
              width: isCrossDay ? 5 : 4,
              backgroundColor: barColor,
            }}
          />

          {/* 勾选热区 ≥44px */}
          <button
            onClick={() => {
              toggleTodo(todo.id);
              onCheck?.(todo.id);
            }}
            className="flex w-11 shrink-0 items-center justify-center self-start"
            style={{ minHeight: 44 }}
            aria-label={todo.isCompleted ? '标记未完成' : '标记完成'}
          >
            <span
              data-role="todo-check"
              data-done={todo.isCompleted ? '1' : undefined}
              className={`flex h-[17px] w-[17px] items-center justify-center rounded-[2px] border-[1.5px] transition-colors ${
                todo.isCompleted
                  ? 'border-primary-500 bg-primary-500'
                  : 'border-primary-300 bg-white'
              }`}
            >
              {todo.isCompleted && (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7" />
                </svg>
              )}
            </span>
          </button>

          <div
            className="min-w-0 flex-1 py-3 pr-3"
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              if (moved.current) {
                moved.current = false;
                return;
              }
              if (offset < 0) {
                setOffset(0);
                return;
              }
              openEditor({ todoId: todo.id });
            }}
          >
            {/* 标题 + 右上角：打卡时间戳（已完成）/ 计时图标（未完成）二者互斥，长标题自动让位不重叠 */}
            <div className="flex items-start gap-2">
              <div
                className={`min-w-0 flex-1 text-[15px] leading-snug ${
                  todo.isCompleted ? 'text-neutral-400' : 'text-neutral-600'
                }`}
              >
                <Highlight text={todo.title} query={query} />
              </div>
              {completedAtLabel && (
                <span className="shrink-0 whitespace-nowrap pt-[2px] text-[11px] leading-none text-neutral-400 tabular-nums">
                  {completedAtLabel}
                </span>
              )}
              {!todo.isCompleted && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    startTimer({ todoId: todo.id, title: todo.title, categoryId: category?.id ?? null });
                    showToast(`开始计时：${todo.title}`);
                  }}
                  className="-my-1.5 -mr-1.5 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-primary-600 press active:bg-primary-100"
                  aria-label="开始计时"
                >
                  <IconTimer size={15} />
                </button>
              )}
            </div>

            {todo.description && (
              <div className="mt-1 flex items-end gap-2">
                <div className="min-w-0 flex-1 text-[12.5px] leading-snug text-neutral-400">
                  <Highlight text={todo.description} query={query} />
                </div>
                {catInDesc && catBadge}
              </div>
            )}

            {todo.tags && todo.tags.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {todo.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-primary-50 px-2 py-[1px] text-[11px] font-medium text-primary-600"
                  >
                    #{tag}
                  </span>
                ))}
                {catInTags && catBadge}
              </div>
            )}

            {hasMeta && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              {/* 有 End 的任务：显示起止范围；但同天+全天只显示单日期，不画箭头 */}
              {todo.dueDate && todo.endDate ? (
                isSameDay(todo.dueDate, todo.endDate) && !hasTime && isAllDay(todo.endDate) ? (
                  // 同天全天：只显示日期，不画箭头
                  <span
                    className={`inline-flex items-center rounded-full px-1.5 py-[1px] text-[11.5px] font-medium ${timeChipCls}`}
                  >
                    {humanDate(todo.dueDate)}
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-1.5 py-[1px] text-[11.5px] font-medium ${timeChipCls}`}
                  >
                    <span>{humanDate(todo.dueDate)}{hasTime ? ` ${fmtTime(todo.dueDate)}` : ''}</span>
                    <span className="text-primary-300">→</span>
                    <span>{isCrossDay ? humanDate(todo.endDate) + (!isAllDay(todo.endDate) ? ` ${fmtTime(todo.endDate)}` : '') : (!isAllDay(todo.endDate) ? fmtTime(todo.endDate) : '')}</span>
                  </span>
                )
              ) : (
                /* 无 End 的普通任务：只显示日期/时间 */
                <>
                  {todo.dueDate && (
                    <span
                      className={`flex items-center gap-1 rounded-full px-1.5 py-[1px] text-[11.5px] font-medium ${timeChipCls}`}
                    >
                      {showDate && `${humanDate(todo.dueDate)} `}
                      {hasTime ? fmtTime(todo.dueDate) : '全天'}
                    </span>
                  )}
                </>
              )}
              {(todo.subTasks ?? []).length > 0 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded((v) => !v);
                  }}
                  className="flex items-center gap-0.5 rounded-full px-2 py-1 text-[11.5px] text-primary-600 press"
                  style={{ minHeight: 32 }}
                  aria-label="展开子任务"
                >
                  子任务 {subDone}/{todo.subTasks.length}
                  <IconChevronDown
                    size={13}
                    className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
                  />
                </button>
              )}

              {catInMeta && catBadge}
            </div>
            )}

            {/* 只有任务名：单独占第二行右下角，避开标题行右上角的计时按钮 */}
            {catAlone && catBadge && (
              <div className="mt-1.5 flex justify-end">{catBadge}</div>
            )}

            {expanded && (todo.subTasks ?? []).length > 0 && (
              <div className="mt-2 space-y-1.5 border-t border-primary-100 pt-2 anim-pop">
                {todo.subTasks.map((s) => (
                  // 复选框 = 打卡（勾选完成）；文字 = 单击就地编辑。
                  // 整行 stopPropagation，避免点空白冒泡到卡片把编辑器也打开。
                  <div
                    key={s.id}
                    onClick={(e) => e.stopPropagation()}
                    className="flex w-full items-center gap-2"
                    style={{ minHeight: 36 }}
                  >
                    {/* 复选框：30px 触控区（负 margin 抵消，视觉仍是 15px 小方块） */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleSubTask(todo.id, s.id);
                      }}
                      className="-m-[7.5px] flex h-[30px] w-[30px] shrink-0 items-center justify-center"
                      aria-label={s.isCompleted ? `取消完成子任务 ${s.content}` : `完成子任务 ${s.content}`}
                    >
                      <span
                        data-role="todo-check"
                        data-done={s.isCompleted ? '1' : undefined}
                        className={`flex h-[15px] w-[15px] items-center justify-center rounded-[2px] border-[1.4px] ${
                          s.isCompleted ? 'border-primary-400 bg-primary-400' : 'border-primary-300'
                        }`}
                      >
                        {s.isCompleted && (
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12.5l4.5 4.5L19 7" />
                          </svg>
                        )}
                      </span>
                    </button>
                    {editingSubId === s.id ? (
                      // 无边框编辑态：视觉上就是原文字「变成了可输入」，位置与复选框居中对齐
                      <input
                        ref={subInputRef}
                        autoFocus
                        value={editingSubText}
                        onChange={(e) => setEditingSubText(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onBlur={commitSubEdit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitSubEdit();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingSubId(null);
                          }
                        }}
                        className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] leading-snug text-neutral-700 caret-primary-500 outline-none"
                      />
                    ) : (
                      // 文字可换行完整显示（不再 truncate 截断成长长一条省略号）
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingSubId(s.id);
                          setEditingSubText(s.content);
                        }}
                        className={`min-w-0 flex-1 break-words text-left text-[13px] leading-snug ${
                          s.isCompleted ? 'text-neutral-400' : 'text-neutral-600'
                        }`}
                      >
                        {s.content}
                      </button>
                    )}
                    {/* 设了时间的子任务：同一行行尾标出自然语言时间，不用点进编辑页 */}
                    {s.dueDate && (
                      <span
                        data-role="subtask-time"
                        className="shrink-0 whitespace-nowrap text-[10.5px] leading-none tabular-nums text-neutral-400"
                      >
                        {formatTaskTime(s.dueDate, s.endDate ?? null)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
