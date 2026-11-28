import { Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { RedisService } from "../../infra/redis.service";
import { AttemptsService } from "./attempts.service";

/**
 * Safety net for the server-side timer: every 15 s, auto-submit attempts whose
 * deadline has passed. A Redis lock ensures only one API replica sweeps at a time.
 */
@Injectable()
export class AttemptsSweeper {
  private readonly logger = new Logger(AttemptsSweeper.name);
  constructor(private readonly attempts: AttemptsService, private readonly redis: RedisService) {}

  @Interval(15_000)
  async sweep() {
    const got = await this.redis.set("lock:attempt-sweeper", process.pid.toString(), "EX", 14, "NX");
    if (!got) return;
    const n = await this.attempts.sweepExpired();
    if (n) this.logger.log(`Auto-submitted ${n} expired attempt(s)`);
  }
}
