import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ProctorEventInput, SaveResponsesInput, StartAttemptInput } from "@srp/contracts";
import type { z } from "zod";
import { CurrentUser, Roles, type AuthUser } from "../../common/auth.decorators";
import { zod } from "../../common/zod.pipe";
import { AttemptsService } from "./attempts.service";

@Controller({ version: "1" })
@Roles("STUDENT")
export class AttemptsController {
  constructor(private readonly attempts: AttemptsService) {}

  @Post("tests/:testId/attempts")
  start(@CurrentUser() u: AuthUser, @Param("testId", ParseUUIDPipe) testId: string, @Body(zod(StartAttemptInput)) body: z.infer<typeof StartAttemptInput>) {
    return this.attempts.start(u.id, u.sessionId, testId, body.languageMode);
  }

  @Get("attempts/:id")
  get(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.attempts.state(u.id, id);
  }

  @Put("attempts/:id/responses")
  save(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(SaveResponsesInput)) body: SaveResponsesInput) {
    return this.attempts.save(u.id, u.sessionId, id, body);
  }

  @Post("attempts/:id/events") @HttpCode(200)
  events(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(ProctorEventInput)) body: z.infer<typeof ProctorEventInput>) {
    return this.attempts.recordProctorEvents(u.id, id, body.events);
  }

  @Post("attempts/:id/submit") @HttpCode(200)
  submit(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.attempts.submit(id, { auto: false, userId: u.id });
  }

  @Get("attempts/:id/result")
  result(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.attempts.result(id, u.id);
  }

  @Get("attempts/:id/solutions")
  solutions(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.attempts.solutions(u.id, id);
  }
}
