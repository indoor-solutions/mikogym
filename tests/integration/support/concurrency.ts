import type { Sql } from "postgres";

/**
 * Counts the backends waiting in a lock chain rooted at THIS holder. Postgres queues row-lock waiters FIFO, so the
 * second operation is blocked by the first one (not by the holder): the chain is followed transitively. Lock waiters
 * of unrelated holders in the same database never count.
 */
export async function lockWaiters(sql: Sql, holderPid: number): Promise<number> {
  const [row] = await sql<{ n: number }[]>`
    with recursive chain(pid) as (
      select pid from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid() and wait_event_type = 'Lock'
        and ${holderPid} = any(pg_blocking_pids(pid))
      union
      select a.pid from pg_stat_activity a join chain c on c.pid = any(pg_blocking_pids(a.pid))
      where a.datname = current_database() and a.pid <> pg_backend_pid() and a.wait_event_type = 'Lock'
    )
    select count(*)::int as n from chain
  `;
  return row!.n;
}

/**
 * Deterministic race: a second transaction holds the profile row lock while each operation is started in order and
 * observed blocked behind it (Postgres queues row locks FIFO). `beforeRelease` runs once every operation waits.
 */
export async function withProfileLockHeld<T>(
  sql: Sql,
  profileId: string,
  holderWork: (tx: Sql) => Promise<void>,
  operations: Array<() => Promise<T>>,
  beforeRelease?: () => void,
): Promise<T[]> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const lockedPromise = new Promise<void>((resolve) => (locked = resolve));
  let holderPid = 0;
  const holder = sql.begin(async (tx) => {
    const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    holderPid = row!.pid;
    await tx`select id from public.profiles where id = ${profileId} for update`;
    await holderWork(tx as unknown as Sql);
    locked();
    await gate;
  });
  await lockedPromise;
  const started: Array<Promise<T>> = [];
  for (const [index, operation] of operations.entries()) {
    started.push(operation());
    const deadline = Date.now() + 15_000;
    while ((await lockWaiters(sql, holderPid)) < index + 1) {
      if (Date.now() > deadline)
        throw new Error(`operation ${index + 1} never blocked behind the profile lock`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  beforeRelease?.();
  release();
  await holder;
  return Promise.all(started);
}
