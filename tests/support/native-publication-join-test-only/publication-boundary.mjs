// TEST_ONLY. Decorate the byte-pinned H145 visibility meter, never the query or its result.
// IDs are scoped by the caller's run/attempt/arm. No DB connection, query, IPC or timer is added.
export function joinPublicationPhases(base, parseNotice, tick = process.hrtime.bigint) {
  const pending = new WeakMap(), active = new WeakSet(), rows = [];
  let invalid = false;
  const fail = () => { invalid = true; };
  function check(condition) { if (!condition) fail(); }
  function passive(fn) { try { fn(); } catch { fail(); } }
  function attach(r, tx) {
    const c = tx.client, wire = c.connection;
    if (!wire || active.has(c) || c.activeQuery || c.queryQueue?.length !== 0 ||
        c.readyForQuery !== true || !Number.isInteger(r.head) || r.head < 138 || r.head > 145 ||
        rows.length >= 8) return fail();
    const p = {head: r.head, sent: tx.sent, count: 0, listeners: []};
    pending.set(tx, p);
    active.add(c);
    const on = (event, fn) => {
      const listener = msg => passive(() => fn(msg));
      p.listeners.push([event, listener]);
      wire.on(event, listener);
    };
    // These events follow pg.Client's handlers. Query.on('row') would change row accumulation.
    on('notice', m => {
      if (!m.message?.startsWith('WORLD_BUNDLE89_PHASE_TEST_ONLY:')) return;
      if (p.notice || p.complete || m.code !== '01000' || m.message.length > 90 ||
          !/^WORLD_BUNDLE89_PHASE_TEST_ONLY:(?:\d+:){5}\d+$/.test(m.message)) return fail();
      p.noticeAt = tick();
      p.notice = {message: m.message, code: m.code};
    });
    on('dataRow', () => {
      if (p.complete) fail();
      if (++p.count === 1) p.first = tick();
      if (p.count === 48) p.last = tick();
    });
    on('commandComplete', m => {
      check(p.complete === undefined && p.count === 48 && m.text === 'SELECT 48');
      p.complete = tick();
    });
    on('readyForQuery', m => {
      check(p.ready === undefined && m.status === 'T' && p.complete !== undefined &&
            !c.activeQuery && c.queryQueue.length === 0);
      p.ready = tick();
    });
  }
  function begin(...args) {
    const token = base.begin(...args);
    if (token && token[2] === 'bundle') passive(() => attach(token[0], token[1]));
    return token;
  }
  function end(token, result, success) {
    // The original observer owns result and ACK timestamps and all business validation.
    base.end(token, result, success);
    if (!token) return;
    passive(() => {
      const [r, tx, stage] = token, p = pending.get(tx);
      if (!p) return;
      if (stage === 'bundle') {
        for (const [event, fn] of p.listeners) passive(() => tx.client.connection.off(event, fn));
        delete p.listeners;
        active.delete(tx.client);
        p.reply = tx.reply;
        check(success && r.pub === tx && p.head === r.head && p.count === 48 && !!p.notice &&
              result?.command === 'SELECT' && result.rowCount === 48 && result.rows?.length === 48 &&
              result.rows.every(x => x.world_version === String(p.head) &&
                x.event_sequence === String(3*p.head - 2)));
      } else if (stage === 'commit') {
        pending.delete(tx);
        check(success && r.pub === tx && p.head === r.head && result?.command === 'COMMIT');
        rows.push({...p, commit: tx.commit, ack: tx.ack});
      } else fail();
    });
  }
  // Call only AFTER the unmodified visibility proof and independent cutoff observations.
  function report(proof) {
    const unavailable = {scope:'TEST_ONLY_PUBLICATION_BOUNDARY', status:'UNKNOWN', publications:[]};
    if (invalid || proof?.scope !== 'TEST_ONLY_H145_COMMIT_VISIBILITY_NOT_CAPACITY' ||
        !rows.length || proof.rows?.length !== rows.length) return unavailable;
    try {
      const publications = rows.map((p,i) => {
        const original = proof.rows[i];
        const times = [p.sent,p.first,p.last,p.complete,p.ready,p.reply,p.commit,p.ack];
        if (original[0] !== p.head || p.head !== 138+i ||
            !times.every((v,k) => typeof v === 'bigint' && v >= (k ? times[k-1] : p.sent)) ||
            !(p.noticeAt >= p.sent && p.noticeAt <= p.complete)) throw Error();
        const ns = at => Number(at - p.sent);
        if (!Number.isSafeInteger(ns(p.ack)) ||
            [p.reply,p.commit,p.ack].some((t,j) => Math.abs(ns(t)/1000 - (original[j+7]-original[6])) > 1))
          throw Error();
        const server = parseNotice(p.notice);
        if (server?.countries !== 3 || server.familyCalls !== 15) throw Error();
        return {
          publication_id:'B-H'+p.head+'-E'+(3*p.head-2), documents:p.count,
          fromBundleCallNs:{notice:ns(p.noticeAt),firstRow:ns(p.first),lastRow:ns(p.last),
            commandComplete:ns(p.complete),readyForQuery:ns(p.ready),result:ns(p.reply),
            commitCall:ns(p.commit),commitAck:ns(p.ack)},
          commitRoundtripNs:ns(p.ack)-ns(p.commit),
          // Different clocks, overlapping work. This signed difference is NOT receive time.
          unassignedNs:ns(p.reply)-1000*server.serverUs,
          server
        };
      });
      return {...unavailable,status:'CORRELATED',publications};
    } catch { return unavailable; }
  }
  return Object.freeze({meter:Object.freeze({...base,begin,end}), report});
}
