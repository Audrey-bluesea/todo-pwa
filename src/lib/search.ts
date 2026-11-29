import type { Category, Todo, TimeEntry } from '../types';

/** 分类 id → 名称 映射，供搜索时匹配清单名 */
export function buildCatNameMap(categories: Category[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of categories) m.set(c.id, c.name);
  return m;
}

/**
 * 单个任务是否命中查询词。
 * 命中范围：标题 + 描述 + 子任务内容 + 所属清单名（大小写不敏感）。
 */
export function todoMatches(todo: Todo, q: string, catNameMap: Map<string, string>): boolean {
  if (!q) return true;
  const hay = [
    todo.title,
    todo.description,
    ...(todo.tags ?? []).map((t) => `#${t}`),
    ...todo.subTasks.map((s) => s.content),
    catNameMap.get(todo.categoryId) ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

/** 全局搜索：跨全部任务（忽略当前筛选/视图），返回命中列表 */
export function searchTodos(todos: Todo[], rawQuery: string, catNameMap: Map<string, string>): Todo[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return todos;
  return todos.filter((t) => todoMatches(t, q, catNameMap));
}

/**
 * 计时记录搜索：匹配 TimeEntry 的标题与备注（大小写不敏感）。
 * 只收「自由计时」（todoId 为空）—— 关联任务的计时，同一个事件在任务卡上已经展示，
 * 搜索里再列一条计时记录就是同一件事重复两遍（用户 11-29 反馈）。
 * ⚠️ 只影响搜索展示：timeEntries 数据一条不删，回顾页「时间都花在哪」/睡眠统计照常读它。
 */
export function searchTimeEntries(entries: TimeEntry[], rawQuery: string): TimeEntry[] {
  const q = rawQuery.trim().toLowerCase();
  const free = entries.filter((e) => !e.todoId);
  if (!q) return free;
  return free.filter((e) =>
    [e.title, e.note ?? ''].join(' ').toLowerCase().includes(q),
  );
}
