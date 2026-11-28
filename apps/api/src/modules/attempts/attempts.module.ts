import { Module } from "@nestjs/common";
import { LeaderboardsModule } from "../leaderboards/leaderboards.module";
import { AttemptsController } from "./attempts.controller";
import { AttemptsService } from "./attempts.service";
import { AttemptsSweeper } from "./attempts.sweeper";

@Module({ imports: [LeaderboardsModule], controllers: [AttemptsController], providers: [AttemptsService, AttemptsSweeper] })
export class AttemptsModule {}
