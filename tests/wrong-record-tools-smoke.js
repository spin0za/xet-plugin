const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const env = {};
for (const name of ['duplicate-favorites', 'wrong-attempt-counts']) {
  vm.runInNewContext(fs.readFileSync(`src/content/${name}.js`, 'utf8'), env);
}
const { duplicateFavorites: dedup, wrongAttemptCounts: stats } = env.__xetPlayerHelperModules;
const wrong = (id, task_id) => ({ id, task_id });
const favorite = (id, task_id, is_collected = true) => ({ id, task_id, is_collected });

async function main() {
  const signal = new AbortController().signal;
  const book = { list: [wrong('qs_match', 'pt_x'), wrong('qs_unclear'), wrong('qs_keep', 'pt_x')] };
  const collection = { source_id: 'wb_a', task_id: 'pt_y',
    practice_list: [favorite('qs_match', 'pt_x'), favorite('qs_match', 'pt_x'), favorite('qs_unclear'),
      favorite('qs_keep', 'pt_x', false), favorite('qs_foreign', 'pt_x')] };
  const expected = [{ resource_type: 34, resource_id: 'wb_a', task_id: 'pt_x', question_id: 'qs_match', is_collect: false }];
  assert.deepEqual(JSON.parse(JSON.stringify(dedup.matched(book, collection, 'wb_a'))), expected);
  assert.throws(() => dedup.matched(book, collection, 'wb_b'), /来源/);

  const requests = [], lists = [
    Array.from({length:10}, (_,i) => ({resource_id:`wb_other_${i}`,resource_type:34,qs_count:1})),
    [{ resource_id: 'wb_a', resource_type: 34, qs_count: 1 }, { resource_id: 'wb_ambiguous', resource_type: 34, qs_count: 2 }],
  ];
  const scan = await dedup.prepare([{ sourceId: 'wb_a', bookId: 12 }, { sourceId: 'wb_ambiguous', bookId: 13 },
    { sourceId: 'wb_ambiguous', bookId: 14 }], signal, async (endpoint, data) => {
    requests.push([endpoint, data]);
    if (endpoint === 'xe.qs.coll.list/1.0.0') return { list: lists[data.page - 1], total: 12 };
    if (endpoint === 'error_question/get_all_question') return book;
    if (endpoint === 'xe.qs.coll.question.list.practice/1.0.0') return collection;
    throw Error('Preview must not write');
  });
  assert.equal(scan.skipped, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(scan.targets)), expected);
  assert.equal(requests.length, 4);
  assert.equal(requests[2][1].classfy_id, 12);
  assert.equal(requests[3][1].resource_id, 'wb_a');

  assert.deepEqual([...stats.wrongIds([
    { id: 'qs_match', is_answer: 1, answer_state: 'false' },
    { id: 'qs_match', is_answer: true, answer_state: false },
    { id: 'qs_blank', is_answer: 0, answer_state: 'false' },
    { id: 'qs_pending', is_answer: 1, answer_state: '' },
    { id: 'qs_right', is_answer: '1', answer_state: 'true' },
  ])], ['qs_match']);
  const values = {};
  const storage = {
    get: async keys => Object.fromEntries([].concat(keys).filter(k=>k in values).map(k=>[k,values[k]])),
    set: async changes => Object.assign(values,changes)
  };
  const origin = 'https://fixture.test', proof = {storage,origin,account:'user'};
  // Same percentages, different denominators and unrelated shop-wide counters.
  const row = (id,total,correct) => ({id,stats:{user_total_count:total,user_correct_count:correct,
    shop_total_count:136,shop_correct_count:83}});

  const full = 'wb_comprehensive', chapter = 'wb_chapter', uncovered = 'wb_unavailable';
  const q = (id, task_id = '') => ({ id, task_id, content: 'same stem, not an identity key', question_library_id: 'shared_library' });
  const rows = {
    [full]: [q('qs_shared'), q('qs_unverified'), q('qs_only_full'), q('qs_bad'), q('qs_zero')],
    [chapter]: [q('qs_shared', 'pt_chapter'), q('qs_only_chapter', 'pt_chapter')],
    [uncovered]: [q('qs_unverified')],
  };
  const books = [{ source_id: full, id: 1 }, { source_id: chapter, id: 2 },
    ...Array.from({ length: 8 }, (_, i) => ({ source_id: `wb_spare_${i}`, id: i + 3 })),
    { source_id: uncovered, id: 11 }, { source_id: chapter, id: 12 }];
  const bookReads = [];
  let temporaryListFailure = true;
  const index = await stats.readBookIndex(async (url, body) => {
    if (url.endsWith('/list_classfy')) {
      assert.equal(body.type, 1); assert.equal(body.page_size, 10);
      const claasfy = books.slice((body.page_index - 1) * 10, body.page_index * 10);
      return { claasfy, original_length: claasfy.length };
    }
    assert.ok(url.endsWith('/get_all_question'));
    if (body.classfy_id === 4 && temporaryListFailure) { temporaryListFailure = false; throw Error('Transient outage'); }
    bookReads.push(body.classfy_id);
    return { list: rows[body.source_id] || [] };
  }, signal);
  assert.equal(index.complete, true);
  assert.equal(bookReads.length, 12, 'Cross-source matching must reach later catalog pages');
  assert.equal(index.byQuestion.get('qs_shared').size, 2, 'Duplicate groups from the same source must not add counts');
  const history = [{ resourceId: full, taskId: 'pt_full', joinId: 'uwb_full', hasAnswers: true },
    { resourceId: chapter, taskId: 'pt_chapter', joinId: 'uwb_chapter', hasAnswers: true }];
  const readShared = async (url, body) => {
    assert.ok(url.endsWith('/get_paper_question'));
    if (body.practice_id === full) return { practice_list: [row('qs_shared', 2, 0), row('qs_unverified', 1, 0),
      {id:'material',child:[row('qs_only_full', 1, 0)]}, row('qs_bad',1,3), row('qs_zero',2,2)] };
    assert.equal(body.practice_id, chapter);
    return { practice_list: [row('qs_shared', 2, 1), row('qs_only_chapter', 1, 0)] };
  };
  const from = (source, records = history) => stats.readSharedCounts([...records, records[0]].filter(Boolean), source,
    rows[source].map(x => ({ id: x.id, taskId: x.task_id })), index, readShared, signal, proof);
  const combined = await from(full), singleChapter = await from(chapter);
  const commonKey = stats.keyOf('qs_shared', null), chapterKey = stats.keyOf('qs_shared', 'pt_chapter');
  assert.equal(combined.counts.get(commonKey), 3);
  assert.equal(singleChapter.counts.get(chapterKey), 3, 'Use the same total regardless of the current source');
  assert.equal(combined.counts.get(stats.keyOf('qs_only_full', null)), 1, 'Do not merge different IDs even with identical text and library');
  const fallbackKey = stats.keyOf('qs_unverified', null);
  assert.equal(combined.counts.get(fallbackKey), 2, 'One original-chapter wrong-book entry plus one official comprehensive error');
  assert.equal(combined.bookOnly.has('qs_unverified'), true);
  assert.equal(combined.bookOnly.has('qs_shared'), false);
  assert.equal((await from(uncovered)).counts.get(fallbackKey), 2, 'The same sum is visible from the chapter without analysis');
  assert.equal((await from(chapter, [])).counts.get(stats.keyOf('qs_only_chapter','pt_chapter')), 1, 'A standalone wrong-book entry counts once');
  const chapterWithoutAnalysis = await from(chapter, [history[0]]);
  assert.equal(chapterWithoutAnalysis.counts.get(chapterKey), 3, 'Repeated groups for one chapter still add only one');
  assert.equal(chapterWithoutAnalysis.bookOnly.has('qs_shared'), true);
  for (const id of ['qs_bad','qs_zero']) {
    assert.equal(combined.counts.has(stats.keyOf(id, null)), false, 'Do not substitute 1 for an existing invalid analysis counter');
  }
  const chapterNotLoading = await stats.readSharedCounts(history, full, [{id:'qs_shared'}], index, async (url, body) => {
    if (body.practice_id === chapter) throw Error('Temporary error fetching known analysis');
    return readShared(url, body);
  }, signal, proof);
  assert.equal(chapterNotLoading.counts.has(commonKey), false);
  const retryCalls = [];
  const newest = {...history[0],joinId:'uwb_newest',submittedAt:50};
  const retried = await stats.readSharedCounts([...history, newest], full, [{id:'qs_shared'}], index, async (url, body) => {
    retryCalls.push(body.join_id);
    if (body.join_id === newest.joinId) throw Error('Latest analysis temporarily unavailable');
    return readShared(url, body);
  }, signal, proof);
  assert.equal(retried.counts.get(commonKey), 3);
  assert.ok(retryCalls.indexOf(newest.joinId) < retryCalls.indexOf(history[0].joinId));
  const noCatalog = await stats.readSharedCounts(history, full, [{id:'qs_shared'}], {...index,complete:false},
    async () => assert.fail('An incomplete catalog cannot establish a total'), signal, proof);
  assert.equal(noCatalog.counts.size, 0);

  const archived = {resourceId:'wb_archived', taskId:'pt_archived', joinId:'uwb_archived'};
  values['xetWrongPrior:'+origin+'|user|wb_archived|pt_archived|uwb_archived:result'] = ['qs_shared'];
  const extra = await stats.readSharedCounts([...history, archived], full, [{id:'qs_shared'}], index,
    async (url, body) => {
      if (body.practice_id === archived.resourceId) return { practice_list: [] };
      return readShared(url, body);
    }, signal, proof);
  assert.equal(extra.counts.has(commonKey), false, 'Cached wrong submissions establish source membership, never an exact count');
  const archivedExact = await stats.readSharedCounts([...history, archived], full, [{id:'qs_shared'}], index,
    async (url, body) => body.practice_id === archived.resourceId ? {practice_list:[row('qs_shared',3,1)]} : readShared(url, body), signal, proof);
  assert.equal(archivedExact.counts.get(commonKey), 5, 'A known archived source counts only after native cumulative statistics confirm it');
  console.log('wrong record tools: exact ID/task intersections, native counter priority, one wrong-book count per source without analysis, retries and deduplication passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
