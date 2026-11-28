import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { QuestionInput } from "@srp/contracts";
import { z } from "zod";
import { CurrentUser, Roles, type AuthUser } from "../../common/auth.decorators";
import { zod } from "../../common/zod.pipe";
import { QuestionsService } from "./questions.service";

@Controller({ path: "coach/questions", version: "1" })
@Roles("COACH")
class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  @Get("search")
  search(@CurrentUser() u: AuthUser, @Query("q", zod(z.string().trim().min(2).max(200))) q: string) {
    return this.questions.search(u.id, q);
  }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body(zod(QuestionInput)) body: QuestionInput) { return this.questions.create(u.id, body); }

  @Patch(":id")
  update(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body(zod(QuestionInput)) body: QuestionInput) {
    return this.questions.update(u.id, id, body);
  }

  @Post(":id/translations/:lang/approve") @HttpCode(204)
  approve(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Param("lang", zod(z.enum(["en", "hi"]))) lang: string) {
    return this.questions.approveTranslation(u.id, id, lang);
  }

  @Delete(":id") @HttpCode(204)
  archive(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) { return this.questions.archive(u.id, id); }
}

@Module({ controllers: [QuestionsController], providers: [QuestionsService], exports: [QuestionsService] })
export class QuestionsModule {}
