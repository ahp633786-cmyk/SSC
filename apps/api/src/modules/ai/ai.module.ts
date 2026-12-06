import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { AiGenerateInput, AiQuestionDraft } from "@srp/contracts";
import { z } from "zod";
import { CoachApprovedGuard } from "../../common/auth.guards";
import { CurrentUser, Roles, type AuthUser } from "../../common/auth.decorators";
import { zod } from "../../common/zod.pipe";
import { QuestionsModule } from "../questions/questions.module";
import { AiService } from "./ai.service";

@Controller({ path: "coach/ai", version: "1" })
@Roles("COACH")
@UseGuards(CoachApprovedGuard)
class AiController {
  constructor(private readonly ai: AiService) {}
  @Post("jobs") create(@CurrentUser() u: AuthUser, @Body(zod(AiGenerateInput)) body: z.infer<typeof AiGenerateInput>) { return this.ai.createJob(u.id, body); }
  @Get("jobs") jobs(@CurrentUser() u: AuthUser) { return this.ai.listJobs(u.id); }
  @Get("review") queue(@CurrentUser() u: AuthUser) { return this.ai.reviewQueue(u.id); }
  @Post("review/:id/accept")
  accept(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(z.object({ edited: AiQuestionDraft.optional() }).strict())) body: { edited?: z.infer<typeof AiQuestionDraft> }) {
    return this.ai.accept(u.id, id, body.edited);
  }
  @Post("review/:id/reject") @HttpCode(204) reject(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) { return this.ai.reject(u.id, id); }
  @Post("questions/:id/translate") translate(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) { return this.ai.translateToHindi(u.id, id); }
}

@Module({ imports: [QuestionsModule], controllers: [AiController], providers: [AiService] })
export class AiModule {}
