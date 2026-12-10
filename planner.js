export const todoGuide = '为没看懂剧情的玩家梳理主线和可选支线。用人名、具体动作和日常中文，每部分最多一句：起因是谁做了什么；现在查到了什么或卡在哪里；这件事已经给谁造成什么影响；玩家下一步可以找谁做什么。只有剧情已给出期限或代价时，才用“如果……可能……”说明暂缓的影响。把已知结果与猜测分开；来由不明就留空，不编因果、不剧透。首次梳理眼前线索，此后只更新有变化的事项。同一件事沿用已有 id；尊重优先和放弃选择。每项 evidence 必须逐字摘录本楼酒馆正文中能独立说明该进展的完整短句。手机传闻、设定、推测或提议不算正文事实，先逐项比对未结待办与本楼正文。达成目标、明确取消、被拒绝或已错过时，沿用原 id 输出 done，依据引用结案原句，下一步留空。新开或重新唤起搁置事项时，pendingEvidence 必须逐字摘录本楼明确留下的请求、约定、未解问题或障碍，并提供具体下一步。新开事项必须是玩家仍能推进的具体目标；回忆、梦境、吃过的饭和已经发生完的动作本身不另开任务。已完成、放弃的事项不得换名重开，本楼无明确进展就返回空列表。';

function detail(...values) {
    for (const value of values) {
        const s = typeof value === 'string' ? value.trim() : '';
        if (s && !/^(?:[-—–]|无|不详|未知|待补充|null|n\/a)$/i.test(s)) return s;
    }
    return '';
}

export function parseTodos(value, time, skipped) {
    if (value == null) return [];
    return (Array.isArray(value) ? value : [value]).flatMap(item => {
        const title = detail(item?.title, item?.标题);
        const track = detail(item?.track, item?.分类).toLowerCase();
        const effect = detail(item?.effect, item?.outcome, item?.已知影响);
        const summary = detail(item?.summary, item?.progress, item?.当前进展, effect);
        const done = item?.done === true || ['done','completed','closed','resolved','cancelled','canceled','已完成','已取消','已结束','已结案','已解决'].includes(detail(item?.status, item?.状态).toLowerCase());
        if (!title || !summary || !['主线','支线','main','side'].includes(track)) {
            skipped.push('待办缺少主支线分类、标题或可确认的进展');
            return [];
        }
        const id = Number.isSafeInteger(item.id) ? String(item.id) : detail(item.id);
        return [{ kind:'todo', id:id || title, track:['main','主线'].includes(track) ? '主线' : '支线', title, summary,
            pendingEvidence:detail(item.pendingEvidence, item.待解依据), evidence:detail(item.evidence, item.原文), cause:detail(item.cause, item.background, item.起因), effect:effect === summary ? '' : effect,
            stakes:done ? '' : detail(item.stakes, item.暂缓影响), next:detail(item.next, item.下一步), done, time }];
    });
}

export function visibleTodos(updates, meta, recentFloors = []) {
    const latest = new Map();
    for (const task of updates) {
        // floorRows supplies visible copies; keep the original receipt association.
        const previous = latest.get(task.id);
        if (previous?.done) continue;
        if (!task.cause && previous?.cause) {
            task.cause = previous.cause;
            task.causeFloor = previous.causeFloor ?? previous.floor;
        }
        latest.set(task.id, task);
    }
    const abandoned = new Set(meta.abandonedTodos);
    for (const task of latest.values()) {
        if (meta.finishedTodos?.includes(task.id)) task.done = true;
        task.dormant = !task.done && recentFloors.length >= 3 && task.floor < recentFloors[0];
        task.decision = !task.done && abandoned.has(task.id) ? '放弃' : !task.done && !task.dormant && meta.priorityTodo === task.id ? '优先' : '';
    }
    return [...latest.values()];
}

export function planPrompt(state) {
    const choices = state.todos?.filter(t => t.decision).map(({title, next, decision}) => ({事项:title, 下一步:next, 玩家选择:decision})) ?? [];
    const destination = state.scene?.destination?.name;
    if (!choices.length && !destination) return '';
    const data = JSON.stringify({目的地:destination, 待办选择:choices}).replaceAll('{{','\\u007b\\u007b').replaceAll('}}','\\u007d\\u007d');
    return '【玩家给下一轮正文的选择】' + data + '\n让正文自然衔接前往所选地点的行动，途中有阻碍可写出阻碍。给优先事项一个具体推进机会；已放弃的线索不再主动催促或换名推回。玩家发送框里更新、更明确的决定优先。不替玩家说话或擅自完成待办。';
}
