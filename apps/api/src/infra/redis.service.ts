import { Injectable, OnModuleDestroy } from "@nestjs/common";
import Redis from "ioredis";
import { env } from "../config/env";

@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  constructor() {
    super(env().REDIS_URL, { maxRetriesPerRequest: 3, enableAutoPipelining: true });
  }
  async onModuleDestroy() { await this.quit(); }

  /** Fixed-window counter. Returns true if the call is allowed. */
  async allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const k = `rl:${key}`;
    const n = await this.incr(k);
    if (n === 1) await this.expire(k, windowSeconds);
    return n <= limit;
  }
}
