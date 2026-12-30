// In-process primitive only: it is not a distributed lock and cannot fence an
// older running process. Every admission path must use it before cutover.
export class AdmissionFence {
  #paused = false;
  #active = 0;
  #waiters = new Set();

  enter() {
    if (this.#paused) return null;
    this.#active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#active--;
      if (this.#active === 0) for (const notify of [...this.#waiters]) notify();
    };
  }

  pause() { this.#paused = true; }
  resume() {
    if (this.#waiters.size) throw Error('DRAIN_IN_PROGRESS');
    this.#paused = false;
  }
  get paused() { return this.#paused; }
  get active() { return this.#active; }

  async drain(timeoutMs) {
    if (!this.#paused || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw Error('DRAIN_INVALID');
    if (this.#active === 0) return true;
    return new Promise(resolve => {
      let settled = false;
      const finish = result => {
        if (settled) return;
        settled = true; clearTimeout(timer); this.#waiters.delete(done); resolve(result);
      };
      const done = () => finish(true);
      const timer = setTimeout(() => finish(false), timeoutMs);
      this.#waiters.add(done);
      if (this.#active === 0) done();
    });
  }
}
