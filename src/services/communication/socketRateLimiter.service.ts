export class SocketRateLimiterService {
  private readonly records: Map<string, number[]> = new Map();

  /**
   * Checks whether the given action on a socket exceeds the rate limit.
   * Uses a sliding window algorithm.
   *
   * @param socketId The unique socket connection ID
   * @param action The event name/action
   * @param limit Max allowed events in the window
   * @param windowMs Duration of the window in milliseconds
   * @returns true if allowed, false if limit exceeded
   */
  public checkRateLimit(
    socketId: string,
    action: string,
    limit: number,
    windowMs: number
  ): boolean {
    const key = `${socketId}:${action}`;
    const now = Date.now();
    const windowStart = now - windowMs;

    let timestamps = this.records.get(key);
    if (!timestamps) {
      timestamps = [];
      this.records.set(key, timestamps);
    }

    // Filter out timestamps outside current window
    const recent = timestamps.filter((t) => t > windowStart);
    if (recent.length >= limit) {
      this.records.set(key, recent);
      return false; // Rate limit exceeded
    }

    recent.push(now);
    this.records.set(key, recent);
    return true;
  }

  /**
   * Cleans up all tracked entries for a socket when it disconnects.
   */
  public clearSocket(socketId: string): void {
    const prefix = `${socketId}:`;
    for (const key of this.records.keys()) {
      if (key.startsWith(prefix)) {
        this.records.delete(key);
      }
    }
  }

  /**
   * Resets all rate limit records (for testing).
   */
  public reset(): void {
    this.records.clear();
  }
}

export const socketRateLimiter = new SocketRateLimiterService();
