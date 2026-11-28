import { Controller, Get, Module, Param, ParseUUIDPipe } from "@nestjs/common";
import { LeaderboardsService } from "./leaderboards.service";

@Controller({ path: "tests", version: "1" })
class LeaderboardsController {
  constructor(private readonly lb: LeaderboardsService) {}
  @Get(":id/leaderboard")
  top(@Param("id", ParseUUIDPipe) id: string) { return this.lb.top(id); }
}

@Module({ controllers: [LeaderboardsController], providers: [LeaderboardsService], exports: [LeaderboardsService] })
export class LeaderboardsModule {}
