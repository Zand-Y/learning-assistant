(() => {
  // 仅接受扩展内部的固定描述和统计数字。导出时不拼接标题、地址、HTML、异常原文。
  LA.logger = (settings) => {
    const lines = [];
    function add(level, module, state, description) {
      if (level === 'DEBUG' && !settings.debug) return;
      const time = new Date().toTimeString().slice(0, 8);
      const line = '[' + time + '] ' + level + ' · ' + module + ' · ' + state + ' · ' + description;
      lines.unshift(line);
      if (lines.length > 60) lines.pop();
      if (settings.debug) console.debug('[Learning Assistant]', line);
    }
    return {add, lines};
  };

  LA.diagnostic = (model, lines) => JSON.stringify({
    version: LA.version,
    stats: model.stats,
    directoryCount: model.header.catalog.length,
    hasCourse: Boolean(model.header.course),
    hasChapter: Boolean(model.header.chapter),
    previous: model.header.previous, next: model.header.next,
    frames: model.frames.map(({path, kind, result, counts}) => ({path, kind, result, counts})),
    items: model.items.map(({kind, status, required, player, reader, threshold}) =>
      ({kind, status, required, player: !!player, reader: !!reader, threshold})),
    logs: lines
  }, null, 2);
})();
