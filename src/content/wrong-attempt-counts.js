(() => {
  const modules = (globalThis.__xetPlayerHelperModules ||= {});
  if (modules.wrongAttemptCounts) return;
  const ID = /^[\w-]{1,160}$/;
  const valid = id => typeof id === "string" && ID.test(id);
  const keyOf = (id, task) => JSON.stringify([id, task]);
  const answered = new Set([true, 1, "1"]);
  const wrong = new Set([false, "false"]);
  function wrongIds(rows) {
    const ids = new Set();
    let budget = 4000;
    function check(list, depth) {
      if (!Array.isArray(list) || depth > 5) return;
      for (const item of list) {
        if (--budget < 0) return;
        if (valid(item?.id) && answered.has(item.is_answer) && wrong.has(item.answer_state)) ids.add(item.id);
        check(item?.child, depth + 1);
      }
    }
    check(rows, 0);
    return ids;
  }
  const prefix = (origin, account, source, task, join) => `xetWrongPrior:${origin}|${account}|${source}|${task}|${join}`;
  // The result page and the book use the same immutable submission identity.
  // Opening either one again cannot increment a counter.
  async function submittedIds(item, read, signal, proof) {
    const key = proof && prefix(proof.origin, proof.account, item.resourceId, item.taskId, item.joinId) + ":result";
    const saved = proof && (await proof.storage.get(key).catch(() => ({})))[key];
    if (Array.isArray(saved)) return saved;
    const result = await read("/evaluation_wechat/practices/commit_record", {
      practice_id: item.resourceId, join_id: item.joinId, task_id: item.taskId, filter_delete: true,
    }, signal);
    if (signal.aborted || !Array.isArray(result?.list)) return null;
    const ids = [...wrongIds(result.list)];
    if (proof && ids.length) await proof.storage.set({ [key]: ids }).catch(() => {});
    return ids;
  }
  // These are the two personal counters behind the native analysis page's
  // percentage. A rounded rate or a shop-wide total is not a denominator.
  async function analysisCounts(attempts, questions, read, signal) {
    const counts = new Map(), missing = new Map(questions.map(q => [keyOf(q.id, q.taskId || null), q.taskId]));
    const triedTasks = new Map();
    for (const item of attempts) {
      if (signal.aborted || !missing.size) break;
      const tried = triedTasks.get(item.taskId) ?? 0;
      if (tried >= 3 || ![...missing.values()].some(task => !task || task === item.taskId)) continue;
      triedTasks.set(item.taskId, tried + 1); // Use the newest paper first; older joins only fill missing native counters.
      try {
        const paper = await read("/evaluation_wechat/practices/get_paper_question", {
          practice_id: item.resourceId, task_id: item.taskId, join_id: item.joinId, start: -1, end: -1, filter_delete: true,
        }, signal);
        function collect(rows, depth) {
          if (!Array.isArray(rows) || depth > 5) return;
          for (const row of rows) {
            const total = row?.stats?.user_total_count, correct = row?.stats?.user_correct_count;
            if (valid(row?.id) && Number.isSafeInteger(total) && total > 0 &&
                Number.isSafeInteger(correct) && correct >= 0 && correct <= total) {
              for (const task of [item.taskId, null]) {
                const key = keyOf(row.id, task);
                if (missing.delete(key)) counts.set(key, total - correct);
              }
            }
            collect(row?.child, depth + 1);
          }
        }
        collect(paper?.practice_list, 0);
      } catch { /* A different submitted join may still provide the cumulative counters. */ }
    }
    return counts;
  }
  async function retryRead(read, path, data, signal) {
    try { return await read(path, data, signal); }
    catch (error) {
      if (signal.aborted) throw error;
      return await read(path, data, signal);
    }
  }

  // The comprehensive paper and its chapter papers reuse the same native
  // question ID, but the site's incorrect counts are scoped to each practice.
  // Never compare the stem, question number, or the ID of the question library.
  async function readBookIndex(read, signal) {
    const byQuestion = new Map(), books = new Map();
    let complete = true, done = false;
    const pageSize = 10;
    function ingest(source, rows) {
      if (!Array.isArray(rows) || rows.length > 2000) { complete = false; return; }
      for (const row of rows) {
        if (!valid(row?.id)) { complete = false; continue; }
        if (!byQuestion.has(row.id)) byQuestion.set(row.id, new Map());
        const sources = byQuestion.get(row.id);
        if (!sources.has(source)) sources.set(source, new Set());
        if (valid(row.task_id)) sources.get(source).add(row.task_id);
      }
    }
    for (let page = 1; page <= 40 && !signal.aborted; page++) {
      try {
        const data = await retryRead(read, "/evaluation_wechat/error_question/list_classfy", { type: 1, page_index: page, page_size: pageSize }, signal);
        const rows = data?.claasfy, size = data?.original_length ?? rows?.length;
        if (!Array.isArray(rows) || !Number.isInteger(size) || size < rows.length || size > pageSize) break;
        let added = 0;
        for (const row of rows) {
          if (!valid(row?.source_id) || !/^\d{1,20}$/.test(String(row.id)) ||
              typeof row.id !== "string" && !Number.isSafeInteger(row.id)) { complete = false; continue; }
          const key = keyOf(row.source_id, String(row.id));
          if (!books.has(key)) { books.set(key, row); added++; }
        }
        if (size < pageSize) { done = true; break; }
        if (rows.length && !added) break; // Repeated page, not a complete catalog.
      } catch { break; }
    }
    const groups = [...books.values()];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, groups.length) }, async () => {
      while (next < groups.length && !signal.aborted) {
        const book = groups[next++];
        try {
          const data = await retryRead(read, "/evaluation_wechat/error_question/get_all_question",
            { type: 1, source_id: book.source_id, classfy_id: book.id }, signal);
          ingest(book.source_id, data?.list);
        } catch { complete = false; }
      }
    }));
    return { byQuestion, complete: complete && done && !signal.aborted };
  }

  async function readSharedCounts(records, source, questions, index, read, signal, proof) {
    const bySource = new Map(), shared = new Set(), bookOnly = new Set(), unresolved = new Set(), counts = new Map();
    // An unread group could contain another copy. Never publish a partial sum.
    if (!index.complete || signal.aborted) return { counts, shared, bookOnly };
    const totals = new Map(questions.map(q => [q.id, 0]));
    // A submission can appear in both the local and synced logs, or in more
    // than one view. Never attribute its facts to two different exercises.
    const joins = new Map();
    for (const record of records) {
      if (!valid(record.resourceId) || !valid(record.joinId) || record.hasAnswers === false ||
          record.taskId !== "" && !valid(record.taskId)) continue;
      const old = joins.get(record.joinId);
      if (old === null || old && (old.resourceId !== record.resourceId || old.taskId && record.taskId && old.taskId !== record.taskId)) {
        joins.set(record.joinId, null);
      } else if (!old || !old.taskId && record.taskId) joins.set(record.joinId, record);
    }
    const historyBySource = new Map();
    const proofByQuestion = new Map(), cachedKeys = new Map();
    for (const record of joins.values()) {
      if (!record) continue;
      if (!historyBySource.has(record.resourceId)) historyBySource.set(record.resourceId, []);
      historyBySource.get(record.resourceId).push(record);
      if (proof && (record.taskId === "" || valid(record.taskId))) {
        cachedKeys.set(prefix(proof.origin, proof.account, record.resourceId, record.taskId, record.joinId) + ":result", record);
      }
    }
    // A removed book row can still have confirmed historical wrong answers.
    // Reuse saved results for that evidence; don't open or re-submit anything.
    if (cachedKeys.size && !signal.aborted) {
      let cached;
      try { cached = await proof.storage.get([...cachedKeys.keys()]); } catch { cached = {}; }
      for (const [cacheKey, record] of cachedKeys) {
        if (!Array.isArray(cached[cacheKey])) continue;
        for (const id of cached[cacheKey]) {
          if (!totals.has(id) || index.byQuestion.get(id)?.has(record.resourceId)) continue;
          if (!proofByQuestion.has(id)) proofByQuestion.set(id, new Map());
          const sources = proofByQuestion.get(id);
          if (!sources.has(record.resourceId)) sources.set(record.resourceId, new Set());
          if (record.taskId) sources.get(record.resourceId).add(record.taskId);
        }
      }
    }
    for (const question of questions) {
      const memberships = new Map([...(proofByQuestion.get(question.id) || []), ...(index.byQuestion.get(question.id) || [])]);
      if (!memberships.has(source)) memberships.set(source, new Set(valid(question.taskId) ? [question.taskId] : []));
      if (memberships.size > 1) shared.add(question.id);
      for (const [resource, tasks] of memberships) {
        if (!bySource.has(resource)) bySource.set(resource, []);
        bySource.get(resource).push({ id: question.id, taskId: tasks.size === 1 ? tasks.values().next().value : "", ambiguous: tasks.size > 1 });
      }
    }
    const work = [...bySource];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(2, work.length) }, async () => {
      while (next < work.length && !signal.aborted) {
        const [resource, items] = work[next++];
        const history = (historyBySource.get(resource) || []).toSorted((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
        // Only add once per exercise. With several tasks, require an exact
        // question-to-task match instead of reusing an arbitrary task's paper.
        const tasks = new Set(history.map(record => record.taskId).filter(Boolean));
        const result = await analysisCounts(history, items.filter(q => !q.ambiguous && (q.taskId || tasks.size <= 1)), read, signal);
        for (const q of items) {
          let count = result.get(keyOf(q.id, q.taskId || null));
          // A native wrong-book entry counts once when we have no analysis for
          // that exercise/task. This replaces missing stats; it is never added
          // on top of a native counter or saved as a new mistake event.
          const inWrongBook = resource === source || index.byQuestion.get(q.id)?.has(resource);
          const hasAnalysis = history.some(r => !q.taskId || !r.taskId || r.taskId === q.taskId);
          if (count === undefined && inWrongBook && !hasAnalysis) {
            count = 1;
            bookOnly.add(q.id);
          }
          if (count > 0 && Number.isSafeInteger(totals.get(q.id) + count)) totals.set(q.id, totals.get(q.id) + count);
          else unresolved.add(q.id);
        }
      }
    }));
    for (const { id, taskId } of questions) {
      if (!signal.aborted && !unresolved.has(id)) counts.set(keyOf(id, taskId || null), totals.get(id));
    }
    return { counts, shared, bookOnly };
  }
  modules.wrongAttemptCounts = Object.freeze({ readBookIndex, readSharedCounts, submittedIds, keyOf, wrongIds });
})();
