import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { TestInput } from "@srp/contracts";
import { CoachApprovedGuard } from "../../common/auth.guards";
import { CurrentUser, Public, Roles, type AuthUser } from "../../common/auth.decorators";
import { zod } from "../../common/zod.pipe";
import { TestsService } from "./tests.service";

@Controller({ path: "coach/tests", version: "1" })
@Roles("COACH")
class CoachTestsController {
  constructor(private readonly tests: TestsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.tests.listMine(u.id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body(zod(TestInput)) body: TestInput) { return this.tests.create(u.id, body); }
  @Post(":id/publish") @HttpCode(200) @UseGuards(CoachApprovedGuard)
  publish(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) { return this.tests.publish(u.id, id); }
  @Post(":id/unpublish") @HttpCode(204)
  unpublish(@CurrentUser() u: AuthUser, @Param("id", ParseUUIDPipe) id: string) { return this.tests.unpublish(u.id, id); }
}

@Controller({ path: "exams", version: "1" })
class CatalogueController {
  constructor(private readonly tests: TestsService) {}
  @Public() @Get(":slug/tests")
  list(@Param("slug") slug: string, @Headers("accept-language") lang?: string) {
    return this.tests.catalogue(slug.slice(0, 40), lang?.startsWith("hi") ? "hi" : "en");
  }
}

@Module({ controllers: [CoachTestsController, CatalogueController], providers: [TestsService] })
export class TestsModule {}
